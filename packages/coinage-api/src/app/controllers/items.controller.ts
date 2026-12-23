import { BadRequestException, Body, Controller, Get, Param, ParseIntPipe, Post, UseGuards } from '@nestjs/common';

import {
    BaseResponseDTO,
    CreateEditItemDTO,
    DEFAULT_ITEM_KIND,
    getPackagingMeasurements,
    ItemDetailsDTO,
    ItemKindDTO,
    ItemWithLastUsedPriceDTO,
    ItemWithPackagingDTO,
    PackagingMeasurement,
    TransferWithItemDetailsDTO,
    uniqueTags,
    UsedItemPackaging,
} from '@app/interfaces';

import { ItemDao } from '../daos/item.dao';
import { TagDao } from '../daos/tag.dao';
import { TransferItemDao } from '../daos/transferItem.dao';
import { Item } from '../entities/Item.entity';
import { TransferTypeEnum } from '../entities/Transfer.entity';
import { TransferItem } from '../entities/TransferItem.entity';
import { AuthGuard } from '../services/auth.guard';
import { getTransferTags } from '../services/tag-mapper';

@UseGuards(AuthGuard)
@Controller(['item', 'items'])
export class ItemsController {
    public constructor(
        private readonly itemDao: ItemDao,
        private readonly transferItemDao: TransferItemDao,
        private readonly tagDao: TagDao,
    ) {}

    @Get('/all')
    public async getAllItems(): Promise<ItemWithLastUsedPriceDTO[]> {
        return this.itemDao.getAllWithLastUsedPrice();
    }

    @Get('/kinds')
    public getItemKinds(): Promise<ItemKindDTO[]> {
        return this.itemDao.getKinds();
    }

    @Get('/all/detailed')
    public async getAllItemsWithDetails(): Promise<ItemDetailsDTO[]> {
        const items = await this.itemDao.getAll();
        const detailedItems = await Promise.all(items.map(async (item) => this.getItemById(item.id)));
        return detailedItems;
    }

    @Get('/all/with-packaging')
    public async getAllItemsWithPackaging(): Promise<ItemWithPackagingDTO[]> {
        const transferItems = await this.transferItemDao.findAllWithItemAndPackaging();
        const itemPackagingMap = new Map<string, ItemWithPackagingDTO>();

        for (const transferItem of transferItems) {
            const item = await transferItem.item;
            const category = item ? await item.category : null;
            const measurements = this.packagingMeasurements(transferItem);
            const transfer = await transferItem.transfer;

            const key = `${item?.id || 0}-${transferItem.packagingId ?? 'no-packaging'}`;

            const existing = itemPackagingMap.get(key);
            const itemData: ItemWithPackagingDTO = existing || {
                id: item?.id || 0,
                name: item?.name || '',
                kindCode: item?.kindCode ?? DEFAULT_ITEM_KIND,
                isArchived: item?.isArchived ?? false,
                brand: item?.brand || null,
                categoryId: category?.id || 0,
                categoryName: category?.name || null,
                tags: uniqueTags(item?.tags),
                packagingId: transferItem.packagingId ?? null,
                packagingMeasurements: measurements,
                packagingName: transferItem.packaging?.name ?? null,
                packagingQuantityUnit: transferItem.packaging?.quantityUnit ?? null,
                // Initialize with this transfer item's data
                lastUsedDate: transfer.createdDate,
                lastUnitPrice: transferItem.unitPrice,
                lastUnitPriceCurrency: transfer.currency.symbol,
                transferItemId: transferItem.id,
            };

            // Update with most recent data if this transfer item is newer
            if (!existing || (transfer.createdDate && itemData.lastUsedDate && transfer.createdDate > itemData.lastUsedDate)) {
                itemData.lastUsedDate = transfer.createdDate;
                itemData.lastUnitPrice = transferItem.unitPrice;
                itemData.lastUnitPriceCurrency = transfer.currency.symbol;
                itemData.transferItemId = transferItem.id;
            }

            itemPackagingMap.set(key, itemData);
        }

        // Include unused catalog items too, so their tags can be found and edited.
        const usedItemIds = new Set([...itemPackagingMap.values()].map((item) => item.id));
        for (const item of await this.itemDao.getAll()) {
            if (usedItemIds.has(item.id)) continue;
            const category = await item.category;
            itemPackagingMap.set(`${item.id}-no-packaging`, {
                id: item.id,
                name: item.name,
                kindCode: item.kindCode ?? DEFAULT_ITEM_KIND,
                isArchived: item.isArchived ?? false,
                brand: item.brand,
                categoryId: item.categoryId ?? 0,
                categoryName: category?.name ?? null,
                tags: uniqueTags(item.tags),
                packagingId: null,
                packagingMeasurements: [],
                lastUsedDate: null,
                lastUnitPrice: null,
            });
        }

        return Array.from(itemPackagingMap.values()).sort((a, b) => {
            // Primary sort: by last used date (newest first), null dates go to end
            if (a.lastUsedDate && b.lastUsedDate) {
                return b.lastUsedDate.getTime() - a.lastUsedDate.getTime();
            }
            if (a.lastUsedDate && !b.lastUsedDate) return -1;
            if (!a.lastUsedDate && b.lastUsedDate) return 1;

            // Secondary sort: by item name for items with same or no dates
            return a.name.localeCompare(b.name);
        });
    }

    @Get('/:itemId')
    public async getItemById(@Param('itemId', ParseIntPipe) itemId: number): Promise<ItemDetailsDTO> {
        const item = await this.itemDao.getById(itemId);
        const category = await item.category;

        const transferItems = await this.transferItemDao.findByItemId(itemId);
        const transfersWithItems = await Promise.all(transferItems.map(async (transferItem) => this.toTransfersWithItemsDTO(transferItem)));
        const usedPackaging = new Map<number, UsedItemPackaging>();
        for (const line of transferItems) {
            if (line.itemId !== itemId || line.packagingId == null || usedPackaging.has(line.packagingId)) continue;
            usedPackaging.set(line.packagingId, {
                id: line.packagingId,
                name: line.packaging?.name ?? null,
                quantityUnit: line.packaging?.quantityUnit ?? null,
                measurements: this.packagingMeasurements(line),
            });
        }

        return {
            id: item.id,
            brand: item.brand,
            itemName: item.name,
            description: item.description,
            kindCode: item.kindCode ?? DEFAULT_ITEM_KIND,
            categoryId: category?.id ?? null,
            categoryName: category?.name ?? null,
            tags: uniqueTags(item.tags),
            isArchived: item.isArchived,
            createdDate: item.createdDate,
            editedDate: item.editedDate,
            transfersWithItems: transfersWithItems,
            usedPackaging: [...usedPackaging.values()],
        };
    }

    @Post('/save')
    public async saveItem(@Body() item: CreateEditItemDTO): Promise<BaseResponseDTO> {
        const entity: Item = item.id !== null ? await this.itemDao.getById(item.id) : new Item();

        entity.brand = item.brand;
        entity.name = item.name;
        if (item.id !== null && item.description !== undefined) {
            entity.description = item.description?.trim() ? item.description : null;
        }
        const kindCode = item.kindCode ?? entity.kindCode ?? DEFAULT_ITEM_KIND;
        if (item.kindCode !== undefined && !(await this.itemDao.kindExists(kindCode))) {
            throw new BadRequestException('Unknown item kind.');
        }
        entity.kindCode = kindCode;
        entity.categoryId = item.categoryId;
        if (typeof item.isArchived === 'boolean') {
            entity.isArchived = item.isArchived;
        }
        if (item.tagIds !== undefined) {
            entity.tags = await this.tagDao.getByIds(item.tagIds, item.id ? { itemId: item.id } : undefined);
        }

        const inserted = await this.itemDao.save(entity);

        return { insertedId: inserted.id };
    }

    private packagingMeasurements(transferItem: TransferItem): PackagingMeasurement[] {
        const contents = transferItem.packaging?.contents ?? transferItem.packaging;
        // Unknown package contents stay unknown.
        return getPackagingMeasurements({ measurements: contents?.measurements ?? [] });
    }

    private async toTransfersWithItemsDTO(transferItem: TransferItem): Promise<TransferWithItemDetailsDTO> {
        const transfer = await transferItem.transfer;
        const measurements = this.packagingMeasurements(transferItem);
        return {
            transferId: transfer.id,
            transferItemId: transferItem.id,
            packagingId: transferItem.packagingId ?? null,
            packagingMeasurements: measurements,
            transferName: transfer.name,
            tags: getTransferTags(transfer),
            transferContractorId: transfer.contractor?.id ?? null,
            transferContractorName: transfer.contractor?.name ?? null,
            originAccountId: transfer.originAccountId,
            originAccountName: transfer.originAccount.name,
            currencySymbol: transfer.currency?.symbol,
            isPurchase:
                transfer.type === TransferTypeEnum.OUTCOME &&
                transfer.originAccount.userId !== transfer.targetAccount?.userId &&
                !transfer.metadata?.refundTargetId &&
                !transfer.isEthereal,
            date: transfer.date,
            receiptId: transfer.receiptId ?? null,
            quantity: transferItem.quantity,
            unitPrice: transferItem.unitPrice,
            totalPrice: transferItem.totalSetPrice,
            setDiscount: transferItem.totalSetDiscount,
            packagingName: transferItem.packaging?.name ?? null,
            packagingQuantityUnit: transferItem.packaging?.quantityUnit ?? null,
        };
    }
}
