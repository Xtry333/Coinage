import {
    BadRequestException,
    Body,
    ConflictException,
    Controller,
    Delete,
    Get,
    NotFoundException,
    Param,
    ParseIntPipe,
    Post,
    Query,
    UseGuards,
} from '@nestjs/common';

import {
    BaseResponseDTO,
    CreateEditTransferModelDTO,
    CreateMultipleTransfersDTO,
    DuplicateTransferDTO,
    GranularCreateEditTransferModelDTO,
    MergePurchaseDTO,
    PurchaseMergeQuery,
    PurchaseMergeTarget,
    ReceiptDTO,
    RefundTransferDTO,
    roundMoney,
    ShoppingListItem,
    SplitTransferDTO,
    TransferDetailsDTO,
    TransferDTO,
    TransferType,
    uniqueTags,
} from '@app/interfaces';

import { AccountDao } from '../daos/account.dao';
import { CategoryDao } from '../daos/category.dao';
import { ContractorDao } from '../daos/contractor.dao';
import { ReceiptDao } from '../daos/receipt.dao';
import { TagDao } from '../daos/tag.dao';
import { TransferDao } from '../daos/transfer.dao';
import { Category } from '../entities/Category.entity';
import { Transfer } from '../entities/Transfer.entity';
import { TransferItem } from '../entities/TransferItem.entity';
import { User } from '../entities/User.entity';
import { AuthGuard, RequestingUser } from '../services/auth.guard';
import { DateParserService } from '../services/date-parser.service';
import { EtherealTransferService } from '../services/ethereal-transfer.service';
import { toPackagingDTO } from '../services/item-packaging.service';
import { ItemsService } from '../services/items.service';
import { getReceiptTags, getTransferTags } from '../services/tag-mapper';
import { TransferItemsService } from '../services/transfer-items.service';
import { TransfersService } from '../services/transfers.service';
import { SaveTransfersService } from '../services/transfers/save-transfers.service';
import { assertNonnegativeTransferAmount, transferLinesTotal } from '../services/transfers/transfer-amount';

@UseGuards(AuthGuard)
@Controller('transfer')
export class TransferController {
    private static INVALID_ID_MESSAGE = 'Invalid ID provided.';

    public constructor(
        private readonly transferDao: TransferDao,
        private readonly transfersService: TransfersService,
        private readonly etherealTransferService: EtherealTransferService,
        private readonly categoryDao: CategoryDao,
        private readonly contractorDao: ContractorDao,
        private readonly accountDao: AccountDao,
        private readonly receiptDao: ReceiptDao,
        private readonly dateParserService: DateParserService,
        private readonly saveTransfersService: SaveTransfersService,
        private readonly itemsService: ItemsService,
        private readonly transferItemsService: TransferItemsService,
        private readonly tagDao: TagDao,
    ) {}

    @Get('merge-targets')
    public async getPurchaseMergeTargets(@RequestingUser('id') userId: number, @Query() query: PurchaseMergeQuery): Promise<PurchaseMergeTarget[]> {
        const transfers = await this.transferDao.getPurchaseMergeTargets(userId, query);
        return transfers.map((transfer) => ({
            id: transfer.id,
            name: transfer.name,
            amount: transfer.amount,
            currencySymbol: transfer.currency.symbol,
            contractorId: transfer.contractorId,
            contractorName: transfer.contractor?.name ?? null,
        }));
    }

    @Post(':transferId/merge-purchase')
    public async mergePurchase(
        @RequestingUser('id') userId: number,
        @Param('transferId', ParseIntPipe) transferId: number,
        @Body() request: MergePurchaseDTO,
    ): Promise<BaseResponseDTO> {
        const { item } = request;
        if (item.id == null || item.amount <= 0) throw new BadRequestException('Select a catalog item and enter a positive quantity.');
        const catalogItem = await this.itemsService.getById(item.id);
        if (catalogItem.isArchived) throw new BadRequestException('New purchases require an active catalog item.');
        const tags = await this.tagDao.getByIds(request.tagIds ?? []);
        await this.transferDao.transaction(async (manager) => {
            const line = await this.transferItemsService.prepareNewLine(
                {
                    ...item,
                    id: catalogItem.id,
                    totalPrice: roundMoney(item.amount * item.price),
                },
                manager,
            );
            const companions = await this.saveTransfersService.resolveCompanions([line], [item], request.currencySymbol, manager);
            await this.transferDao.mergePurchase(
                userId,
                transferId,
                request,
                line,
                tags.map((tag) => tag.id),
                companions,
                manager,
            );
        });
        return { insertedId: transferId };
    }

    @Get(':transferId/details')
    public async getTransferDetails(@Param('transferId') transferId: number): Promise<TransferDetailsDTO> {
        if (!transferId || transferId < 1) {
            throw new BadRequestException(TransferController.INVALID_ID_MESSAGE);
        }

        const transfer = await this.transferDao.getById(transferId);

        // transfer.transferItems.forEach((item) => {
        //     console.log(`${item.quantity}x ${item.item.name} (${item.unitPrice * item.quantity} PLN)`);
        // });

        const categoryPath: Category[] = [];
        categoryPath.push(transfer.category);
        let parentCat = (await transfer.category.parent) ?? null;
        while (parentCat !== null) {
            if (!categoryPath.find((cat) => cat.id === parentCat?.id)) {
                categoryPath.push(parentCat);
                parentCat = (await categoryPath[categoryPath.length - 1]?.parent) ?? null;
            } else {
                break;
            }
        }

        let refundTransfer: Transfer | undefined;
        try {
            refundTransfer = transfer.metadata.refundedBy ? await this.transferDao.getById(Number(transfer.metadata.refundedBy)) : undefined;
        } catch (e) {
            console.error(e);
            delete transfer.metadata.refundedBy;
            this.transferDao.save(transfer);
        }

        const otherTransfers: TransferDTO[] = (await this.transferDao.getTransfersByDate(transfer.date))
            // .filter((t) => t.id !== transfer.id)
            .map((t) => this.toTransferDTO(t));

        const receipt = await transfer.receipt;

        const receiptDto: ReceiptDTO | null = receipt
            ? {
                  id: receipt.id,
                  description: receipt.description,
                  amount: receipt.amount,
                  date: receipt.date,
                  contractor: receipt.contractor?.name ?? '',
                  transferIds: receipt.transfers.map((t) => t.id) ?? [],
                  tags: getReceiptTags(receipt.transfers),
              }
            : null;

        if (transfer.targetAccountId == 17 && transfer.targetAccount && transfer.contractor) {
            transfer.targetAccount.name = `${transfer.contractor.name} [Contractor]`;
        }
        if (transfer.originAccountId == 17 && transfer.originAccount && transfer.contractor) {
            transfer.originAccount.name = `${transfer.contractor.name} [Contractor]`;
        }

        const transferType = transfer.originAccount.userId === transfer.targetAccount?.userId ? TransferType.INTERNAL.value : transfer.type;
        return {
            id: transfer.id,
            name: transfer.name,
            description: transfer.description,
            amount: transfer.amount,
            type: transferType,
            date: transfer.date,
            accountingDate: transfer.accountingDate,
            createdDate: transfer.createdDate,
            editedDate: transfer.editedDate,
            contractor: transfer.contractor?.name,
            contractorId: transfer.contractor?.id,
            categoryId: transfer.category.id,
            tags: getTransferTags(transfer),
            originAccount: {
                id: transfer.originAccount?.id ?? 0,
                name: transfer.originAccount?.name ?? '',
                currency: transfer.originAccount?.currency ? { symbol: transfer.originAccount.currency.symbol } : undefined,
            },
            targetAccount: { id: transfer.targetAccount?.id ?? 0, name: transfer.targetAccount?.name ?? '' },
            otherTransfers: otherTransfers,
            receipt: receiptDto,
            categoryPath: categoryPath.reverse().map((cat) => {
                return { id: cat.id, name: cat.name };
            }),
            items: this.orderPurchaseLines(transfer.transferItems).map((item) => {
                return {
                    id: item.itemId,
                    itemName: item.item.name,
                    brand: item.item.brand,
                    unit: 'Units',
                    amount: item.quantity,
                    unitPrice: item.unitPrice,
                    totalPrice: item.totalSetPrice,
                    setDiscount: item.totalSetDiscount,
                    packagingId: item.packagingId ?? null,
                    packaging: item.packaging ? toPackagingDTO(item.packaging) : null,
                    transferItemId: item.id,
                    parentTransferItemId: item.parentTransferItemId ?? null,
                    linkedQuantityFactor: item.linkedQuantityFactor ?? null,
                    tags: uniqueTags(item.item.tags),
                };
            }),
            isPlanned: transfer.date > new Date(),
            refundedBy: refundTransfer?.id,
            refundedOn: refundTransfer?.date.toJSON(),
            isRefundable: !transfer.metadata.refundedBy && !transfer.metadata.refundTargetId,
            isEthereal: transfer.isEthereal,
            isInternal: transfer.originAccount.userId === transfer.targetAccount?.userId,
        };
    }

    private orderPurchaseLines(lines: TransferItem[]): TransferItem[] {
        const children = new Map<number, TransferItem[]>();
        const ordered = [...lines].sort((a, b) => a.id - b.id);
        for (const line of ordered) {
            if (line.parentTransferItemId == null) continue;
            const group = children.get(line.parentTransferItemId) ?? [];
            group.push(line);
            children.set(line.parentTransferItemId, group);
        }
        return ordered.filter((line) => line.parentTransferItemId == null).flatMap((line) => [line, ...(children.get(line.id) ?? [])]);
    }

    private toTransferDTO(transfer: Transfer): TransferDTO {
        const transferType = transfer.originAccount.userId === transfer.targetAccount?.userId ? TransferType.INTERNAL.value : transfer.type;
        return {
            id: transfer.id,
            name: transfer.name,
            amount: transfer.amount,
            currency: transfer.currency.symbol,
            type: transferType,
            categoryId: transfer.category?.id,
            categoryName: transfer.category?.name,
            contractorId: transfer.contractor?.id ?? null,
            contractorName: transfer.contractor?.name ?? null,
            originAccountId: transfer.originAccountId,
            originAccountName: transfer.originAccount.name,
            date: transfer.date,
            receiptId: transfer.receiptId ?? null,
            isFlagged: transfer.isFlagged,
            tags: getTransferTags(transfer),
        };
    }

    @Post(':transferId/commit')
    public async commitTransfer(@Param('transferId') transferId: number): Promise<BaseResponseDTO> {
        if (!transferId || transferId < 1) {
            throw new BadRequestException(TransferController.INVALID_ID_MESSAGE);
        }

        const transfer = await this.etherealTransferService.commit(transferId);
        if (!transfer) {
            throw new Error('Transfer not found');
        }
        return {
            message: 'Transfer committed.',
        };
    }

    @Post(':transferId/stage')
    public async stageTransfer(@Param('transferId') transferId: number): Promise<BaseResponseDTO> {
        if (!transferId || transferId < 1) {
            throw new BadRequestException(TransferController.INVALID_ID_MESSAGE);
        }

        const transfer = await this.etherealTransferService.stage(transferId);
        if (!transfer) {
            throw new Error('Transfer not found');
        }
        return {
            message: 'Transfer committed.',
        };
    }

    @Post('createAdvanced')
    public async createTransfersFromAdvancedObject(@RequestingUser() user: User, @Body() requestBody: CreateMultipleTransfersDTO): Promise<BaseResponseDTO> {
        assertNonnegativeTransferAmount(requestBody.amount);
        const directTags = requestBody.tagIds !== undefined ? await this.tagDao.getByIds(requestBody.tagIds) : [];
        const items = await this.itemsService.getByIds([...new Set(requestBody.items.map((item) => item.itemId))]);
        const contractor = requestBody.contractorId !== null ? await this.contractorDao.getById(requestBody.contractorId) : null;
        if (contractor?.isArchived) throw new BadRequestException('Select a contractor that is not archived.');
        const account = await this.accountDao.getById(requestBody.originAccountId);
        const byItemId = new Map(items.map((item) => [item.id, item.categoryId]));

        return this.transferDao.transaction(async (manager) => {
            const lines = await this.saveTransfersService.prepareLines(
                requestBody.items.map((item) =>
                    Object.assign(
                        new ShoppingListItem(
                            item.itemId,
                            '',
                            item.quantity,
                            item.unitPrice,
                            item.totalSetPrice,
                            item.totalSetDiscount,
                            null,
                            null,
                            [],
                            item.packagingId,
                        ),
                        { linkedItems: item.linkedItems, quantityIsMeasured: item.quantityIsMeasured },
                    ),
                ),
                account.currency?.symbol,
                manager,
            );
            const groups = new Map<number, TransferItem[]>();
            for (const line of lines) {
                const categoryId = byItemId.get((line.parentLine ?? line).itemId) ?? requestBody.mainCategoryId;
                const group = groups.get(categoryId) ?? [];
                group.push(line);
                groups.set(categoryId, group);
            }

            const purchases = [...groups].map(([categoryId, transferItems]) => {
                const amount = transferLinesTotal(transferItems);
                assertNonnegativeTransferAmount(amount);
                return { categoryId, transferItems, amount };
            });
            const insertedIds: number[] = [];
            for (const { categoryId, transferItems, amount } of purchases) {
                const category = await this.categoryDao.getById(categoryId, manager);
                const entity = Object.assign(new Transfer(), {
                    amount,
                    currency: account.currency,
                    date: requestBody.date,
                    categoryId: category.id,
                    type: category.type,
                    tags: directTags,
                    contractorId: contractor?.id ?? null,
                    ownerUserId: user.id,
                    originAccountId: account.id,
                    targetAccountId: 17,
                    receiptId: requestBody.receiptId ?? null,
                    isEthereal: true,
                    transferItems,
                });
                insertedIds.push((await this.transfersService.saveTransfer(entity, manager)).id);
            }
            return { insertedIds };
        });
    }

    @Post('save')
    public saveTransferObject(@RequestingUser() user: User, @Body() transfer: CreateEditTransferModelDTO): Promise<BaseResponseDTO> {
        return this.saveTransfer(user, transfer);
    }

    @Post('save-granular')
    public async saveTransferObjectGranular(@RequestingUser() user: User, @Body() transfer: GranularCreateEditTransferModelDTO): Promise<BaseResponseDTO> {
        if (!transfer.id) {
            throw new BadRequestException('Transfer ID is required for granular save');
        }
        return this.saveTransfer(user, transfer);
    }

    private async saveTransfer(
        user: User,
        transfer: CreateEditTransferModelDTO | GranularCreateEditTransferModelDTO,
        duplicate?: Transfer,
    ): Promise<BaseResponseDTO> {
        assertNonnegativeTransferAmount(transfer.amount);
        const existing = !duplicate && transfer.id ? { transferId: transfer.id } : undefined;
        const directTags = transfer.tagIds !== undefined ? await this.tagDao.getByIds(transfer.tagIds, existing) : undefined;
        const category = await this.categoryDao.getById(transfer.categoryId);
        const account = await this.accountDao.getById(transfer.originAccountId);
        const targetAccount = await this.accountDao.getById(transfer.targetAccountId ?? 17);
        const contractor = transfer.contractorId !== null ? await this.contractorDao.getById(transfer.contractorId) : null;
        if (contractor?.isArchived && (duplicate || transfer.id === undefined)) {
            throw new BadRequestException('Select a contractor that is not archived.');
        }
        const receipt = !duplicate && transfer.receiptId !== null ? await this.receiptDao.getById(transfer.receiptId) : null;

        return this.transferDao.transaction(async (manager) => {
            const entity = duplicate ?? (transfer.id === undefined ? new Transfer() : await this.transferDao.getForUpdate(transfer.id, manager));
            Object.assign(entity, {
                name: transfer.name === undefined ? category.name : transfer.name.trim(),
                amount: transfer.amount,
                currency: account.currency,
                date: transfer.date,
                category,
                categoryId: category.id,
                type: category.type,
                originAccount: account,
                originAccountId: account.id,
                targetAccount,
                targetAccountId: targetAccount.id,
                contractor,
                contractorId: contractor?.id ?? null,
                receiptId: duplicate?.receiptId ?? receipt?.id ?? null,
            });
            if (transfer.description !== undefined) entity.description = transfer.description?.trim() ? transfer.description : null;
            if (directTags !== undefined) entity.tags = directTags;
            if (!duplicate && transfer.id === undefined) {
                entity.ownerUser = user;
                entity.ownerUserId = user.id;
            }
            if (category.name === 'Paliwo') {
                try {
                    entity.metadata = {
                        ...entity.metadata,
                        unitPrice: parseFloat(entity.name.split(' ')[1].replace(',', '.')),
                        location: entity.name.split(' ')[3],
                    };
                } catch (e) {
                    console.error('Could not set metadata for transfer on', entity.date, e);
                }
            }
            const changes = 'itemChanges' in transfer ? transfer.itemChanges : transfer.items;
            if (duplicate) {
                await this.saveTransfersService.copyLines(duplicate, changes, manager, transfer.amountMode);
            } else if (transfer.id === undefined && Array.isArray(changes)) {
                const ids = [...new Set(changes.map((line) => line.id).filter((id): id is number => id != null))];
                if (ids.length > 0) {
                    const items = await this.itemsService.getByIds(ids, manager);
                    if (items.length !== ids.length || items.some((item) => item.isArchived)) {
                        throw new BadRequestException('New transfers require active catalog items.');
                    }
                    entity.transferItems = await this.saveTransfersService.prepareLines(changes, entity.currency?.symbol, manager);
                }
                if (transfer.amountMode === 'items') {
                    entity.amount = transferLinesTotal(entity.transferItems ?? []);
                } else if (transfer.amountMode == null && entity.transferItems) {
                    entity.amount = roundMoney(entity.amount + transferLinesTotal(entity.transferItems.filter((line) => line.parentLine)));
                }
            } else {
                await this.saveTransfersService.editLines(entity, changes, manager, transfer.amountMode);
            }

            const inserted = await this.transfersService.saveTransfer(entity, manager);
            return { insertedId: inserted.id };
        });
    }

    @Post(':transferId/split')
    public async splitTransferObject(@Param('transferId') transferId: number, @Body() transfer: SplitTransferDTO): Promise<BaseResponseDTO> {
        if (!transferId || transferId < 1) {
            throw new BadRequestException(TransferController.INVALID_ID_MESSAGE);
        }

        const entity = new Transfer();
        const target = await this.transferDao.getById(transferId);
        const category = await this.categoryDao.getById(parseInt(transfer.categoryId?.toString()));

        if (category) {
            entity.category = category;
            entity.type = category.type;
        } else {
            throw new NotFoundException(`Cannot find category ${transfer.categoryId}`);
        }

        target.amount = target.amount - transfer.amount;
        entity.name = transfer.name.length > 0 ? transfer.name : category.name;
        entity.amount = transfer.amount;
        if (target.amount <= 0) {
            throw new BadRequestException('Amount too high! Create new transfer instead.');
        }
        entity.date = target.date;
        entity.accountingDate = target.accountingDate;
        entity.originAccountId = target.originAccountId;
        entity.targetAccountId = target.targetAccountId;
        entity.currency = target.currency;
        entity.ownerUserId = target.ownerUserId;

        entity.contractor = target.contractor;
        entity.receiptId = target.receiptId;
        const inserted = await this.transferDao.insert(entity);
        await this.transferDao.save(target);
        return { insertedId: inserted.identifiers[0].id };
    }

    @Post(':transferId/refund')
    public async refundTransfer(@Param('transferId') transferId: number, @Body() refundDTO: RefundTransferDTO): Promise<BaseResponseDTO> {
        if (!transferId || transferId < 1) {
            throw new BadRequestException(TransferController.INVALID_ID_MESSAGE);
        }

        const refundTargetId = Math.floor(Number(refundDTO.refundTargetId));
        const refundDate = new Date(refundDTO.refundDate);
        if (refundTargetId !== Number(transferId) || Number.isNaN(refundDate.getTime())) {
            throw new BadRequestException('Invalid refund target or date.');
        }

        const transfer = await this.transferDao.getById(transferId);

        const refundCategory = await this.categoryDao.getBySystemTag('system-refund');
        if (!transfer.targetAccountId || !transfer.targetAccount) {
            throw new BadRequestException('Both accounts are required for a refund.');
        }

        if (transfer.metadata.refundedBy || transfer.metadata.refundTargetId) {
            throw new BadRequestException('Cannot refund a refund or a refund target.');
        }

        const refundTransferEntity = new Transfer();
        refundTransferEntity.name = `Refund: ${transfer.name}`;
        refundTransferEntity.amount = transfer.amount;
        refundTransferEntity.currency = transfer.currency;
        refundTransferEntity.type = refundCategory.type;
        refundTransferEntity.categoryId = refundCategory.id;
        refundTransferEntity.date = refundDate;
        refundTransferEntity.accountingDate = refundDate;
        refundTransferEntity.originAccountId = transfer.targetAccountId ?? 0;
        refundTransferEntity.targetAccountId = transfer.originAccountId;
        refundTransferEntity.originAccount = transfer.targetAccount;
        refundTransferEntity.targetAccount = transfer.originAccount;
        refundTransferEntity.metadata.refundTargetId = refundTargetId;
        refundTransferEntity.contractor = transfer.contractor;
        refundTransferEntity.receiptId = transfer.receiptId;
        refundTransferEntity.ownerUserId = transfer.ownerUserId;

        const inserted = await this.transferDao.save(refundTransferEntity);

        transfer.metadata.refundedBy = inserted.id;

        await this.transferDao.save(transfer);
        return { insertedId: inserted.id, message: `Succesfully saved refund of ${transfer.name} #${transfer.id}.` };
    }

    @Post(':transferId/duplicate')
    public async duplicateTransfer(
        @RequestingUser() user: User,
        @Param('transferId', ParseIntPipe) transferId: number,
        @Body() request: DuplicateTransferDTO,
    ): Promise<BaseResponseDTO> {
        if (transferId < 1) {
            throw new BadRequestException(TransferController.INVALID_ID_MESSAGE);
        }

        const transfer = await this.transferDao.getById(transferId);
        if (transfer.editedDate.getTime() !== request.sourceEditedDate.getTime()) {
            throw new ConflictException('The original transfer changed. Reload its details before duplicating.');
        }

        const duplicate = Object.assign(new Transfer(), transfer, {
            id: undefined,
            tags: (transfer.tags ?? []).filter((tag) => !tag.isArchived),
            createdDate: undefined,
            editedDate: undefined,
            accountingDate: null,
            metadata: { ...transfer.metadata, refundedBy: undefined },
        });
        return this.saveTransfer(user, request, duplicate);
    }

    @Delete(':id')
    public async removeTransferObject(@Param('id') id: number) {
        // TODO: On remove delete refundedBy metadata from target
        //const refundTransfer = transfer.metadata.refundedBy ? await this.transferDao.getById(Number(transfer.metadata.refundedBy)) : undefined;
        return (await this.transferDao.deleteById(id)).affected == 1;
    }
}
