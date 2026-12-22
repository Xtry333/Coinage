import { ConflictException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Between, DeleteResult, EntityManager, Equal, FindOptionsWhere, ILike, In, InsertResult, LessThanOrEqual, Raw, Repository } from 'typeorm';

import { GetFilteredTransfersRequest, PurchaseMergeQuery, Range, roundMoney, TransferType } from '@app/interfaces';

import { Tag } from '../entities/Tag.entity';
import { Transfer, TransferTypeEnum } from '../entities/Transfer.entity';
import { TransferItem } from '../entities/TransferItem.entity';
import { TemplateNameMapperService } from '../services/template-name-mapper.service';
import { assertNonnegativeTransferAmount, prepareTransferForSave } from '../services/transfers/transfer-amount';
import { Writeable } from '../types/Writeable.type';
import { BaseDao } from './base.dao';
import { transferTagExistsCondition } from './tag-search';

type KeysOfType<O, T> = {
    [P in keyof Required<O>]: Required<O>[P] extends T ? P : never;
}[keyof O];

@Injectable()
export class TransferDao extends BaseDao {
    public constructor(
        @InjectRepository(Transfer) private readonly transferRepository: Repository<Transfer>,
        private readonly templateNameMapperService: TemplateNameMapperService,
    ) {
        super();
    }

    public async getById(id: number): Promise<Transfer> {
        let transfer = await this.transferRepository.findOneBy({ id: Equal(id) });
        transfer = this.validateNotNullById(Transfer.name, id, transfer);
        await transfer.category.parent;
        const transferType = this.getTransferType(transfer);
        this.templateNameMapperService.mapTransfersTemplateNames([transfer]);
        transfer.type = transferType.value;
        return transfer;
    }

    public transaction<T>(operation: (manager: EntityManager) => Promise<T>): Promise<T> {
        return this.transferRepository.manager.transaction(operation);
    }

    public async getForUpdate(id: number, manager: EntityManager): Promise<Transfer> {
        const transfer = await manager.getRepository(Transfer).findOne({
            where: { id },
            loadEagerRelations: false,
            lock: { mode: 'pessimistic_write' },
        });
        return this.validateNotNullById(Transfer.name, id, transfer);
    }

    public async getAll() {
        const transfers = await this.transferRepository.find({ order: { date: 'DESC', id: 'DESC' } });
        transfers.forEach((transfer) => (transfer.type = this.getTransferType(transfer).value));
        this.templateNameMapperService.mapTransfersTemplateNames(transfers);
        return transfers;
    }

    public async getAllFilteredPaged(params: GetFilteredTransfersRequest): Promise<Transfer[]> {
        const filter = this.createFilteredFindConditions(params);

        const transfers = await this.transferRepository.find({
            where: filter,
            order: { date: 'DESC', contractor: { name: 'ASC' }, name: 'ASC' },
            take: params.rowsPerPage,
            skip: params.rowsPerPage * (params.page - 1),
        });

        transfers.forEach((transfer) => (transfer.type = this.getTransferType(transfer).value));
        this.templateNameMapperService.mapTransfersTemplateNames(transfers);
        return transfers;
    }

    public getFilteredPeriods(params: GetFilteredTransfersRequest, unit: 'week' | 'month') {
        // Use the same filter as the rows, without eager joins that could multiply counts.
        return this.transferRepository
            .createQueryBuilder('t')
            .setFindOptions({ where: this.createFilteredFindConditions(params), loadEagerRelations: false })
            .select('date_trunc(:unit, CAST(t.date AS timestamp))', 'period')
            .setParameter('unit', unit)
            .addSelect('CAST(MIN(t.date) AS text)', 'first')
            .addSelect('CAST(MAX(t.date) AS text)', 'last')
            .addSelect('COUNT(*)::int', 'size')
            .groupBy('1')
            .orderBy('period', 'DESC')
            .getRawMany<{ first: string; last: string; size: number }>();
    }

    public getAllFilteredCount(params: GetFilteredTransfersRequest): Promise<number> {
        const filter = this.createFilteredFindConditions(params);

        return this.transferRepository.count({ where: filter, order: { date: 'DESC', id: 'DESC' } });
    }

    private createFilteredFindConditions(params: GetFilteredTransfersRequest): FindOptionsWhere<Transfer> | FindOptionsWhere<Transfer>[] {
        const filterArray: FindOptionsWhere<Transfer>[] = [];
        const accountKeys: KeysOfType<Transfer, number | null>[] = ['originAccountId', 'targetAccountId'];
        for (const accountKey of accountKeys) {
            if (filterArray.length > 0 && !params.accountIds?.length) {
                break;
            }
            const filter: FindOptionsWhere<Transfer> = {};

            this.assignInFilterIfExists(filter, 'contractorId', params.contractorIds);
            this.assignInFilterIfExists(filter, accountKey, params.accountIds);
            this.assignInFilterIfExists(filter, 'categoryId', params.categoryIds);
            this.assignInFilterIfExists(filter, 'id', params.transferIds);
            if (params.tagIds?.length || params.excludedTagIds?.length) {
                filter.id = Raw(
                    (alias) => {
                        const conditions: string[] = [];
                        if (params.tagIds?.length) {
                            conditions.push(transferTagExistsCondition(alias, 'search_tag.id IN (:...tagIds)'));
                        }
                        if (params.excludedTagIds?.length) {
                            conditions.push(`NOT ${transferTagExistsCondition(alias, 'search_tag.id IN (:...excludedTagIds)')}`);
                        }
                        if (params.transferIds?.length) {
                            conditions.push(`${alias} IN (:...transferIds)`);
                        }
                        return conditions.join(' AND ');
                    },
                    {
                        tagIds: [...new Set(params.tagIds ?? [])],
                        excludedTagIds: [...new Set(params.excludedTagIds ?? [])],
                        transferIds: params.transferIds,
                    },
                );
            }
            this.assignBetweenFilterIfExists(filter, 'date', params.date);
            this.assignBetweenFilterIfExists(filter, 'amount', params.amount);

            if (params.name) {
                filter.name = ILike(`%${params.name}%`);
            }

            if (!params.showPlanned && !params.date) {
                filter.date = LessThanOrEqual(new Date());
            }

            if (params.showFlagged) {
                filter.isFlagged = true;
            }
            filterArray.push(filter);
        }
        const userId = params.userId;
        if (userId !== undefined) {
            // Match the visibility of recently edited transfers on both sides of each transfer.
            return filterArray.flatMap((condition) => [
                { ...condition, originAccount: { userId: Equal(userId) } },
                { ...condition, targetAccount: { userId: Equal(userId) } },
            ]);
        }
        return filterArray.length === 1 ? filterArray[0] : filterArray;
    }

    private assignInFilterIfExists(filter: FindOptionsWhere<Transfer>, key: KeysOfType<Transfer, number | null>, values?: number[]) {
        if (values && values.length > 0) {
            filter[key] = In(values);
        }
    }

    private assignBetweenFilterIfExists(
        filter: FindOptionsWhere<Transfer>,
        key: KeysOfType<Transfer, string | number | null | Date>,
        range?: Range<string | number | null | Date>,
    ) {
        if (range !== undefined && range.from !== undefined && range.to !== undefined) {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            (filter as any)[key] = Between(range.from, range.to);
        }
    }

    public async getRecentlyEditedTransfersForUser(userId: number, count?: number): Promise<Transfer[]> {
        const transfers = await this.transferRepository
            .createQueryBuilder('transfer')
            .select()
            .leftJoinAndSelect('transfer.originAccount', 'originAccount')
            .leftJoinAndSelect('transfer.targetAccount', 'targetAccount')
            .leftJoinAndSelect('transfer.category', 'category')
            .leftJoinAndSelect('transfer.contractor', 'contractor')
            .leftJoinAndSelect('originAccount.user', 'originUser')
            .leftJoinAndSelect('targetAccount.user', 'targetUser')
            .leftJoinAndSelect('transfer.currency', 'currency')
            .leftJoinAndSelect('transfer.tags', 'tags')
            .leftJoinAndSelect('transfer.transferItems', 'transferItems')
            .leftJoinAndSelect('transferItems.item', 'item')
            .leftJoinAndSelect('item.tags', 'itemTags')
            .orderBy('transfer.editedDate', 'DESC')
            .addOrderBy('transfer.id', 'DESC')
            .where('originUser.id = :userId', { userId })
            .orWhere('targetUser.id = :userId', { userId })
            .take(count)
            .getMany();

        transfers.forEach((transfer) => (transfer.type = this.getTransferType(transfer).value));
        this.templateNameMapperService.mapTransfersTemplateNames(transfers);
        return transfers;
    }

    public async getTransfersByDate(date: Date): Promise<Transfer[]> {
        const whereOptions: FindOptionsWhere<Transfer> = { date: Equal(date) };
        // if (contractorId) {
        //     whereOptions.contractorId = Equal(contractorId);
        // } else {
        //     whereOptions.contractorId = IsNull();
        // }
        const transfers = await this.transferRepository.find({ where: whereOptions, order: { createdDate: 'DESC', name: 'ASC' } });
        transfers.forEach((transfer) => (transfer.type = this.getTransferType(transfer).value));
        this.templateNameMapperService.mapTransfersTemplateNames(transfers);
        return transfers;
    }

    public async getPurchaseMergeTargets(userId: number, query: PurchaseMergeQuery): Promise<Transfer[]> {
        return this.purchaseMergeTargetsQuery(this.transferRepository, userId, query).orderBy('transfer.id', 'DESC').getMany();
    }

    public async mergePurchase(
        userId: number,
        transferId: number,
        context: PurchaseMergeQuery & { currencySymbol: string },
        line: TransferItem,
        tagIds: number[],
        companions: TransferItem[] = [],
        transaction?: EntityManager,
    ): Promise<void> {
        const lines = [line, ...companions];
        const net = roundMoney(lines.reduce((sum, item) => sum + item.totalSetPrice - item.totalSetDiscount, 0));
        assertNonnegativeTransferAmount(net);
        const save = async (manager: EntityManager) => {
            const transfers = manager.getRepository(Transfer);
            const target = await this.purchaseMergeTargetsQuery(transfers, userId, context)
                .andWhere('transfer.id = :transferId', { transferId })
                .andWhere('currency.symbol = :currencySymbol', { currencySymbol: context.currencySymbol })
                .setLock('pessimistic_write', undefined, ['transfer'])
                .getOne();
            if (!target) throw new ConflictException('This transfer is no longer available to merge. Choose another transfer or save a new one.');

            await transfers.update(target.id, { amount: roundMoney(target.amount + net), editedDate: new Date() });
            await this.insertLines(manager, target.id, lines);

            if (tagIds.length > 0) {
                const tags = transfers.createQueryBuilder().relation(Transfer, 'tags').of(target.id);
                const assignedIds = new Set((await tags.loadMany<Tag>()).map((tag) => tag.id));
                const missingIds = tagIds.filter((id) => !assignedIds.has(id));
                if (missingIds.length > 0) await tags.add(missingIds);
            }
        };
        if (transaction) await save(transaction);
        else await this.transaction(save);
    }

    private purchaseMergeTargetsQuery(transfers: Repository<Transfer>, userId: number, { date, originAccountId }: PurchaseMergeQuery) {
        return transfers
            .createQueryBuilder('transfer')
            .innerJoinAndSelect('transfer.currency', 'currency')
            .leftJoinAndSelect('transfer.contractor', 'contractor')
            .select(['transfer.id', 'transfer.name', 'transfer.amount', 'transfer.contractorId', 'currency.symbol', 'contractor.id', 'contractor.name'])
            .innerJoin('transfer.originAccount', 'payment')
            .innerJoin('payment.currency', 'paymentCurrency', 'paymentCurrency.symbol = currency.symbol')
            .innerJoin('transfer.targetAccount', 'destination')
            .where('transfer.date = :date', { date })
            .andWhere('transfer.originAccountId = :originAccountId', { originAccountId })
            .andWhere('payment.userId = :userId', { userId })
            .andWhere('payment.isActive AND NOT payment.isArchived AND NOT payment.isContractorAccount')
            .andWhere('destination.userId IS DISTINCT FROM :userId')
            .andWhere('transfer.type = :type AND NOT transfer.isEthereal', { type: TransferTypeEnum.OUTCOME })
            .andWhere(`NOT (transfer.metadata ?| ARRAY['refundTargetId', 'refundedBy'])`);
    }

    public async getByCategory(categoryId: number) {
        const transfers = await this.transferRepository.find({
            where: { categoryId: Equal(categoryId) },
        });

        this.templateNameMapperService.mapTransfersTemplateNames(transfers);
        return transfers;
    }

    public async insert(transfer: Transfer): Promise<InsertResult> {
        return await this.transferRepository.insert(prepareTransferForSave(transfer));
    }

    public async save(transfer: Writeable<Transfer>, transaction?: EntityManager): Promise<Transfer> {
        prepareTransferForSave(transfer);
        transfer.editedDate = new Date();
        if (transfer.id !== undefined || !transfer.transferItems?.length) {
            return (transaction?.getRepository(Transfer) ?? this.transferRepository).save(transfer);
        }

        // The cascade does not populate the required foreign key for items on a new transfer.
        const { transferItems, ...fields } = transfer;
        const save = async (manager: EntityManager) => {
            const parent = await manager.getRepository(Transfer).save(fields);
            const items = await this.insertLines(manager, parent.id, transferItems);
            return Object.assign(parent, { transferItems: items });
        };
        const saved = transaction ? await save(transaction) : await this.transaction(save);
        return Object.assign(transfer, saved);
    }

    public async insertLines(manager: EntityManager, transferId: number, lines: TransferItem[]): Promise<TransferItem[]> {
        if (!lines.length) return [];
        const repository = manager.getRepository(TransferItem);
        const roots = lines.filter((line) => !line.parentLine);
        const toInsert = (line: TransferItem, parentTransferItemId: number | null) => ({
            transferId,
            itemId: line.itemId,
            packagingId: line.packagingId ?? null,
            quantity: line.quantity,
            unitPrice: line.unitPrice,
            totalSetPrice: line.totalSetPrice,
            totalSetDiscount: line.totalSetDiscount,
            parentTransferItemId,
            linkedQuantityFactor: parentTransferItemId === null ? null : (line.linkedQuantityFactor ?? null),
        });
        const rootResult = await repository.insert(roots.map((line) => toInsert(line, null)));
        // TypeORM populates insert inputs with returned decimal strings. Keep the prepared numeric values.
        const saved = new Map(roots.map((line, index) => [line, { ...toInsert(line, null), id: rootResult.identifiers[index].id as number }]));
        const children = lines.flatMap((line) => {
            if (!line.parentLine) return [];
            const parentId = saved.get(line.parentLine)?.id;
            if (!parentId) throw new Error('A companion must have a parent in the same transfer.');
            return [{ line, parentId }];
        });
        if (children.length) {
            const childResult = await repository.insert(children.map(({ line, parentId }) => toInsert(line, parentId)));
            children.forEach(({ line, parentId }, index) =>
                saved.set(line, {
                    ...toInsert(line, parentId),
                    id: childResult.identifiers[index].id as number,
                }),
            );
        }
        return lines.map((line) => Object.assign(new TransferItem(), saved.get(line)));
    }

    public async setTags(id: number, tags: Tag[]): Promise<void> {
        // Do not re-save computed transfer types, template names, or item lines.
        await this.transferRepository.save({ id, tags, editedDate: new Date() });
    }

    public async deleteById(id: number): Promise<DeleteResult> {
        return await this.transferRepository.delete({ id: Equal(id) });
    }

    public async deleteEthereals(): Promise<number> {
        return (await this.transferRepository.delete({ isEthereal: true })).affected ?? 0;
    }

    private getTransferType(transfer: Transfer): TransferType {
        if (transfer.originAccount.userId === transfer.targetAccount?.userId) {
            return TransferType.INTERNAL;
        }
        if (transfer.originAccount.userId === transfer.ownerUserId) {
            return TransferType.OUTCOME;
        }
        return TransferType.INCOME;
    }

    public async searchByName(query: string, userAccountIds: number[], limit: number): Promise<Transfer[]> {
        if (userAccountIds.length === 0) return [];
        const tagMatch = Raw((alias) => transferTagExistsCondition(alias, 'search_tag.name ILIKE :tagQuery'), { tagQuery: `%${query}%` });
        const matches: FindOptionsWhere<Transfer>[] = [{ name: ILike(`%${query}%`) }, { id: tagMatch }];
        const amount = query.trim().replace(',', '.');
        if (/^\d{1,18}(?:\.\d{1,2})?$/.test(amount)) {
            // Bind the decimal as text to preserve every cent of a decimal(20, 2).
            matches.push({ amount: Raw((alias) => `${alias} = :exactAmount`, { exactAmount: amount }) });
        }
        return this.transferRepository.find({
            where: matches.flatMap((match) => [
                { ...match, originAccountId: In(userAccountIds) },
                { ...match, targetAccountId: In(userAccountIds) },
            ]),
            order: { date: 'DESC' },
            take: limit,
        });
    }

    public async findByIds(ids: number[]): Promise<Transfer[]> {
        return this.transferRepository.findBy({ id: In(ids) });
    }

    public async bulkUpdate(ids: number[], updateData: Partial<Transfer>): Promise<void> {
        await this.transferRepository.update({ id: In(ids) }, updateData);
    }

    public async bulkDelete(ids: number[]): Promise<void> {
        await this.transferRepository.delete({ id: In(ids) });
    }
}
