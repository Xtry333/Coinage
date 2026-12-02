import { BadRequestException, Body, Controller, Delete, Get, NotFoundException, Param, ParseIntPipe, Post, Query, UseGuards } from '@nestjs/common';

import {
    BaseResponseDTO,
    CreateEditTransferModelDTO,
    CreateMultipleTransfersDTO,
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
import { assertNonnegativeTransferAmount } from '../services/transfers/transfer-amount';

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
        const line = await this.transferItemsService.prepareNewLine({
            ...item,
            id: item.id,
            totalPrice: roundMoney(item.amount * item.price),
        });
        const tags = await this.tagDao.getByIds(request.tagIds ?? []);
        await this.transferDao.mergePurchase(userId, transferId, request, line, tags.map((tag) => tag.id));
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
            originAccount: { id: transfer.originAccount?.id ?? 0, name: transfer.originAccount?.name ?? '' },
            targetAccount: { id: transfer.targetAccount?.id ?? 0, name: transfer.targetAccount?.name ?? '' },
            otherTransfers: otherTransfers,
            receipt: receiptDto,
            categoryPath: categoryPath.reverse().map((cat) => {
                return { id: cat.id, name: cat.name };
            }),
            items: transfer.transferItems.map((item) => {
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
        const transferEntities: Transfer[] = [];
        const items = await this.itemsService.getByIds(requestBody.items.map((item) => item.itemId));
        const contractor = requestBody.contractorId !== null ? await this.contractorDao.getById(requestBody.contractorId) : null;
        const account = await this.accountDao.getById(requestBody.originAccountId);

        // Create transfers from items
        const itemCategoriesIds = [...new Set(items.filter((v) => v !== null).map((i) => i.categoryId) as number[])];
        const groups = itemCategoriesIds.map((categoryId) => {
            const itemsForCategory = items.filter((item) => item.categoryId === categoryId);
            const categoryItemIds = new Set(itemsForCategory.map((item) => item.id));
            const requestedItemsForCategory = requestBody.items.filter((item) => categoryItemIds.has(item.itemId));
            const amount = roundMoney(requestedItemsForCategory.reduce((sum, item) => sum + item.calculatedPrice, 0));
            assertNonnegativeTransferAmount(amount);
            return { categoryId, requestedItemsForCategory, amount };
        });

        for (const { categoryId, requestedItemsForCategory, amount } of groups) {
            const category = await this.categoryDao.getById(categoryId);

            const entity = new Transfer();
            entity.amount = amount;
            entity.currency = account.currency;
            entity.date = requestBody.date;
            entity.categoryId = category.id;
            entity.type = category.type;
            entity.tags = directTags;
            entity.contractorId = contractor?.id ?? null;

            entity.ownerUserId = user.id;
            entity.originAccountId = account.id;
            entity.targetAccountId = 17; // TODO: Fix this

            entity.receiptId = requestBody.receiptId ?? null;

            entity.isEthereal = true;

            await this.transfersService.saveTransfer(entity);

            entity.transferItems = [];
            for (const item of requestedItemsForCategory) {
                const transferItem = new TransferItem();
                transferItem.transferId = entity.id;
                transferItem.itemId = item.itemId;
                transferItem.quantity = item.quantity;
                transferItem.unitPrice = item.unitPrice;
                transferItem.totalSetPrice = item.totalSetPrice;
                transferItem.totalSetDiscount = item.totalSetDiscount;
                entity.transferItems.push(transferItem);
            }

            transferEntities.push(entity);
        }

        const newTransferIds: number[] = [];
        for (const entity of transferEntities) {
            const inserted = await this.transfersService.saveTransfer(entity);
            newTransferIds.push(inserted.id);
        }

        return { insertedIds: newTransferIds };
    }

    @Post('save')
    public async saveTransferObject(@RequestingUser() user: User, @Body() transfer: CreateEditTransferModelDTO): Promise<BaseResponseDTO> {
        assertNonnegativeTransferAmount(transfer.amount);
        const directTags = transfer.tagIds !== undefined ? await this.tagDao.getByIds(transfer.tagIds) : undefined;
        let entity: Transfer;
        const category = await this.categoryDao.getById(transfer.categoryId);
        const account = await this.accountDao.getById(transfer.originAccountId);
        const targetAccount = await this.accountDao.getById(transfer.targetAccountId ?? 17);
        const contractor = transfer.contractorId !== null ? await this.contractorDao.getById(transfer.contractorId) : null;
        const receipt = transfer.receiptId !== null ? await this.receiptDao.getById(transfer.receiptId) : null;

        if (transfer.id !== undefined) {
            entity = await this.transferDao.getById(transfer.id);
        } else {
            entity = new Transfer();
        }

        entity.name = transfer.name === undefined ? category?.name : transfer.name.trim();
        if (transfer.description !== undefined) {
            entity.description = transfer.description?.trim() ? transfer.description : null;
        }
        entity.amount = transfer.amount;
        entity.currency = account.currency;
        entity.date = transfer.date;
        entity.category = category;
        entity.categoryId = category.id;
        entity.type = category.type;
        if (directTags !== undefined) entity.tags = directTags;

        if (entity.ownerUserId === undefined) {
            entity.ownerUser = user;
            entity.ownerUserId = user.id;
        }

        entity.originAccount = account;
        entity.originAccountId = account.id;

        entity.targetAccount = targetAccount;
        entity.targetAccountId = targetAccount.id;

        entity.contractor = contractor;
        entity.contractorId = contractor?.id ?? null;

        // entity.receipt = Promise.resolve(receipt);
        entity.receiptId = receipt?.id ?? null;

        if (entity.category.name === 'Paliwo') {
            try {
                entity.metadata = {
                    ...entity.metadata,
                    unitPrice: parseFloat(entity.name.split(' ')[1].replace(',', '.')),
                    location: entity.name.split(' ')[3],
                };
            } catch (e) {
                console.error('Could not set metadata for transfer on', entity.date);
                console.error(e);
            }
        }

        if (transfer.id === undefined) {
            const lines = transfer.items.filter((item): item is ShoppingListItem & { id: number } => item.id !== undefined);
            if (lines.length > 0) {
                const items = await this.itemsService.getByIds([...new Set(lines.map((line) => line.id))]);
                const activeIds = new Set(items.filter((item) => !item.isArchived).map((item) => item.id));
                if (lines.some((line) => !activeIds.has(line.id))) throw new BadRequestException('New transfers require active catalog items.');
                entity.transferItems = await Promise.all(lines.map((line) => this.transferItemsService.prepareNewLine(line)));
            }
            const inserted = await this.transfersService.saveTransfer(entity);
            return { insertedId: inserted.id };
        }

        const inserted = await this.transfersService.saveTransfer(entity);

        // Get existing transfer items for comparison
        const existingItems = await this.transferItemsService.getTransferItems(inserted.id);
        const existingItemsMap = new Map(existingItems.map((item) => [item.id, item]));

        // Track which items are being updated/preserved
        const incomingTransferItemIds: number[] = [];

        // Process incoming items
        for (const item of transfer.items) {
            if (item.id !== undefined) {
                // Only process items with valid catalog item IDs
                if (item.transferItemId && existingItemsMap.has(item.transferItemId)) {
                    // Update existing transfer item
                    const existingItem = existingItemsMap.get(item.transferItemId)!;
                    existingItem.itemId = item.id;
                    existingItem.quantity = item.amount;
                    existingItem.unitPrice = item.price;
                    existingItem.packagingId = item.packagingId;
                    existingItem.totalSetPrice = item.totalPrice ?? item.amount * item.price;
                    existingItem.totalSetDiscount = item.setDiscount ?? 0;

                    await this.transferItemsService.save(existingItem);
                    incomingTransferItemIds.push(item.transferItemId);
                } else {
                    // Create new transfer item
                    const transferItem = new TransferItem();
                    transferItem.itemId = item.id;
                    transferItem.quantity = item.amount;
                    transferItem.transferId = inserted.id;
                    transferItem.unitPrice = item.price;
                    transferItem.packagingId = item.packagingId;
                    transferItem.totalSetPrice = item.totalPrice ?? item.amount * item.price;
                    transferItem.totalSetDiscount = item.setDiscount ?? 0;

                    await this.transferItemsService.save(transferItem);
                }
            }
        }

        // Delete items that are no longer present
        const itemsToDelete = existingItems.filter((item) => !incomingTransferItemIds.includes(item.id)).map((item) => item.id);

        if (itemsToDelete.length > 0) {
            await this.transferItemsService.deleteTransferItems(itemsToDelete);
        }

        return { insertedId: inserted.id };
    }

    @Post('save-granular')
    public async saveTransferObjectGranular(@RequestingUser() user: User, @Body() transfer: GranularCreateEditTransferModelDTO): Promise<BaseResponseDTO> {
        if (!transfer.id) {
            throw new BadRequestException('Transfer ID is required for granular save');
        }
        assertNonnegativeTransferAmount(transfer.amount);
        const directTags = transfer.tagIds !== undefined ? await this.tagDao.getByIds(transfer.tagIds) : undefined;

        let entity: Transfer;
        const category = await this.categoryDao.getById(transfer.categoryId);
        const account = await this.accountDao.getById(transfer.originAccountId);
        const targetAccount = await this.accountDao.getById(transfer.targetAccountId ?? 17);
        const contractor = transfer.contractorId !== null ? await this.contractorDao.getById(transfer.contractorId) : null;
        const receipt = transfer.receiptId !== null ? await this.receiptDao.getById(transfer.receiptId) : null;

        entity = await this.transferDao.getById(transfer.id);

        // Update transfer basic properties
        entity.name = transfer.name === undefined ? category?.name : transfer.name.trim();
        if (transfer.description !== undefined) {
            entity.description = transfer.description?.trim() ? transfer.description : null;
        }
        entity.amount = transfer.amount;
        entity.currency = account.currency;
        entity.date = transfer.date;
        entity.category = category;
        entity.categoryId = category.id;
        entity.type = category.type;
        if (directTags !== undefined) entity.tags = directTags;

        entity.originAccount = account;
        entity.originAccountId = account.id;

        entity.targetAccount = targetAccount;
        entity.targetAccountId = targetAccount.id;

        entity.contractor = contractor;
        entity.contractorId = contractor?.id ?? null;

        entity.receiptId = receipt?.id ?? null;

        if (entity.category.name === 'Paliwo') {
            try {
                entity.metadata = {
                    ...entity.metadata,
                    unitPrice: parseFloat(entity.name.split(' ')[1].replace(',', '.')),
                    location: entity.name.split(' ')[3],
                };
            } catch (e) {
                console.error('Could not set metadata for transfer on', entity.date);
                console.error(e);
            }
        }

        const inserted = await this.transfersService.saveTransfer(entity);

        // Process granular item changes
        const { addedItems, editedItems, removedItemIds } = transfer.itemChanges;

        // Remove items first
        if (removedItemIds.length > 0) {
            await this.transferItemsService.deleteTransferItems(removedItemIds);
        }

        // Update existing items
        for (const item of editedItems) {
            if (item.transferItemId && item.id !== undefined) {
                const existingItem = await this.transferItemsService
                    .getTransferItems(inserted.id)
                    .then((items) => items.find((ti) => ti.id === item.transferItemId));

                if (existingItem) {
                    existingItem.itemId = item.id;
                    existingItem.quantity = item.amount;
                    existingItem.unitPrice = item.price;
                    existingItem.packagingId = item.packagingId;
                    existingItem.totalSetPrice = item.totalPrice ?? item.amount * item.price;
                    existingItem.totalSetDiscount = item.setDiscount ?? 0;

                    await this.transferItemsService.save(existingItem);
                }
            }
        }

        // Add new items
        for (const item of addedItems) {
            if (item.id !== undefined) {
                const transferItem = new TransferItem();
                transferItem.itemId = item.id;
                transferItem.quantity = item.amount;
                transferItem.transferId = inserted.id;
                transferItem.unitPrice = item.price;
                transferItem.packagingId = item.packagingId;
                transferItem.totalSetPrice = item.totalPrice ?? item.amount * item.price;
                transferItem.totalSetDiscount = item.setDiscount ?? 0;

                await this.transferItemsService.save(transferItem);
            }
        }

        return { insertedId: inserted.id };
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
    public async duplicateTransfer(@Param('transferId') transferId: number): Promise<BaseResponseDTO> {
        if (!transferId || transferId < 1) {
            throw new BadRequestException(TransferController.INVALID_ID_MESSAGE);
        }

        const transfer = await this.transferDao.getById(transferId);

        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (transfer as any).id = undefined;
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (transfer as any).createdDate = undefined;
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (transfer as any).editedDate = undefined;
        transfer.metadata.refundedBy = undefined;
        transfer.accountingDate = null;

        const transferItems = transfer.transferItems;
        transfer.transferItems = [];

        const inserted = await this.transferDao.save(transfer);

        transferItems.forEach(async (transferItem) => {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            (transferItem as any).id = undefined;
            transferItem.transferId = inserted.id;
            await this.transferItemsService.save(transferItem);
        });

        return { insertedId: inserted.id };
    }

    @Delete(':id')
    public async removeTransferObject(@Param('id') id: number) {
        // TODO: On remove delete refundedBy metadata from target
        //const refundTransfer = transfer.metadata.refundedBy ? await this.transferDao.getById(Number(transfer.metadata.refundedBy)) : undefined;
        return (await this.transferDao.deleteById(id)).affected == 1;
    }
}
