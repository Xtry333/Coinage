import { BadRequestException, Body, Controller, Get, Param, ParseIntPipe, Post, UseGuards } from '@nestjs/common';

import { parseUnit } from '@app/common-units';
import {
    AdvancedItemContainer,
    BaseResponseDTO,
    CreateEditItemDTO,
    DEFAULT_ITEM_KIND,
    getPackagingMeasurements,
    ItemDetailsDTO,
    ItemKindDTO,
    ItemWithContainerDTO,
    ItemWithLastUsedPriceDTO,
    legacyPackagingContents,
    PackagingMeasurement,
    TransferWithItemDetailsDTO,
    uniqueTags,
} from '@app/interfaces';

import { ItemDao } from '../daos/item.dao';
import { TagDao } from '../daos/tag.dao';
import { TransferItemDao } from '../daos/transferItem.dao';
import { Item } from '../entities/Item.entity';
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

    @Get('/all/with-containers')
    public async getAllItemsWithContainers(): Promise<ItemWithContainerDTO[]> {
        // Get all transfer items with their containers and item details
        const transferItems = await this.transferItemDao.findAllWithItemAndContainer();
        const itemContainerMap = new Map<string, ItemWithContainerDTO>();

        for (const transferItem of transferItems) {
            const item = await transferItem.item;
            const category = item ? await item.category : null;
            const container = transferItem.containerId ? await transferItem.container : null;
            const measurements = this.packagingMeasurements(transferItem);
            const legacy = legacyPackagingContents(measurements);
            const transfer = await transferItem.transfer;

            // Create unique key for item + container combination
            const key = `${item?.id || 0}-${transferItem.packagingId ? 'packaging-' + transferItem.packagingId : transferItem.containerId || 'no-container'}`;

            const existing = itemContainerMap.get(key);
            const itemData: ItemWithContainerDTO = existing || {
                id: item?.id || 0,
                name: item?.name || '',
                kindCode: item?.kindCode ?? DEFAULT_ITEM_KIND,
                isArchived: item?.isArchived ?? false,
                brand: item?.brand || null,
                categoryId: category?.id || 0,
                categoryName: category?.name || null,
                tags: uniqueTags(item?.tags),
                // Deprecated fields marked
                containerSize: null,
                containerSizeUnit: null,
                // Container entity information
                containerId: container?.id || null,
                packagingId: transferItem.packagingId ?? null,
                packagingMeasurements: measurements,
                containerName: transferItem.packaging?.name ?? container?.name ?? null,
                containerWeight: legacy.weight,
                containerWeightUnit: parseUnit(legacy.weightUnit) ?? null,
                containerVolume: legacy.volume,
                containerVolumeUnit: parseUnit(legacy.volumeUnit) ?? null,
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

            itemContainerMap.set(key, itemData);
        }

        // Include unused catalog items too, so their tags can be found and edited.
        const usedItemIds = new Set([...itemContainerMap.values()].map((item) => item.id));
        for (const item of await this.itemDao.getAll()) {
            if (usedItemIds.has(item.id)) continue;
            const category = await item.category;
            itemContainerMap.set(`${item.id}-no-container`, {
                id: item.id,
                name: item.name,
                kindCode: item.kindCode ?? DEFAULT_ITEM_KIND,
                isArchived: item.isArchived ?? false,
                brand: item.brand,
                categoryId: item.categoryId ?? 0,
                categoryName: category?.name ?? null,
                tags: uniqueTags(item.tags),
                containerSize: null,
                containerSizeUnit: null,
                packagingId: null,
                packagingMeasurements: [],
                lastUsedDate: null,
                lastUnitPrice: null,
            });
        }

        return Array.from(itemContainerMap.values()).sort((a, b) => {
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
        // filter only the unique containers
        // collect transfer-level containers (unique by id)
        const containers = await Promise.all(
            transferItems
                .filter((transferItem) => transferItem.itemId === itemId && (transferItem.containerId != null || transferItem.packagingId != null))
                .map(async (transferItem) => ({
                    id: transferItem.packagingId ?? transferItem.containerId,
                    container: await transferItem.container,
                    name: transferItem.packaging?.name,
                    measurements: this.packagingMeasurements(transferItem),
                    itemCount: transferItem.packaging?.contents?.itemCount,
                })),
        );

        const seen = new Set<number>();
        const itemContainers: AdvancedItemContainer[] = [];
        for (const entry of containers) {
            if (!entry || entry.id == null) continue;
            if (seen.has(entry.id)) continue;
            seen.add(entry.id);
            const container = entry.container;
            const advancedContainer = new AdvancedItemContainer();
            const legacy = legacyPackagingContents(entry.measurements);
            advancedContainer.id = entry.id;
            advancedContainer.name = entry.name ?? container?.name ?? null;
            advancedContainer.weight = legacy.weight ?? undefined;
            advancedContainer.weightUnit = parseUnit(legacy.weightUnit) ?? undefined;
            advancedContainer.volume = legacy.volume ?? undefined;
            advancedContainer.volumeUnit = parseUnit(legacy.volumeUnit) ?? undefined;
            advancedContainer.itemCount = entry.itemCount ?? legacy.itemCount;
            advancedContainer.measurements = entry.measurements;
            itemContainers.push(advancedContainer);
        }

        return {
            id: item.id,
            brand: item.brand,
            itemName: item.name,
            kindCode: item.kindCode ?? DEFAULT_ITEM_KIND,
            categoryId: category?.id ?? null,
            categoryName: category?.name ?? null,
            tags: uniqueTags(item.tags),
            isArchived: item.isArchived,
            container: null,
            createdDate: item.createdDate,
            editedDate: item.editedDate,
            transfersWithItems: transfersWithItems,
            itemContainers: itemContainers,
        };
    }

    @Post('/save')
    public async saveItem(@Body() item: CreateEditItemDTO): Promise<BaseResponseDTO> {
        if (item.containerSize != null || item.containerSizeUnit != null) {
            throw new BadRequestException('Item-level sizes are retired. Edit the product packaging measurements instead.');
        }
        const entity: Item = item.id !== null ? await this.itemDao.getById(item.id) : new Item();

        entity.brand = item.brand;
        entity.name = item.name;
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
            entity.tags = await this.tagDao.getByIds(item.tagIds);
        }

        const inserted = await this.itemDao.save(entity);

        return { insertedId: inserted.id };
    }

    private packagingMeasurements(transferItem: TransferItem): PackagingMeasurement[] {
        const contents = transferItem.packaging?.contents ?? transferItem.packaging;
        // Never fall back to mutable shared formats or deprecated item-level sizes.
        return getPackagingMeasurements({ measurements: contents?.measurements ?? [] });
    }

    private async toTransfersWithItemsDTO(transferItem: TransferItem): Promise<TransferWithItemDetailsDTO> {
        const transfer = await transferItem.transfer;
        const container = transferItem.containerId != null ? await transferItem.container : null;
        const measurements = this.packagingMeasurements(transferItem);
        const legacy = legacyPackagingContents(measurements);
        return {
            transferId: transfer.id,
            transferItemId: transferItem.id,
            packagingId: transferItem.packagingId ?? null,
            packagingMeasurements: measurements,
            transferName: transfer.description,
            tags: getTransferTags(transfer),
            transferContractorId: transfer.contractor?.id ?? null,
            transferContractorName: transfer.contractor?.name ?? null,
            originAccountId: transfer.originAccountId,
            originAccountName: transfer.originAccount.name,
            date: transfer.date,
            receiptId: transfer.receiptId ?? null,
            quantity: transferItem.quantity,
            unitPrice: transferItem.unitPrice,
            totalPrice: transferItem.totalSetPrice,
            setDiscount: transferItem.totalSetDiscount,
            containerName: transferItem.packaging?.name ?? container?.name ?? null,
            containerWeight: legacy.weight,
            containerWeightUnit: parseUnit(legacy.weightUnit) ?? null,
            containerVolume: legacy.volume,
            containerVolumeUnit: parseUnit(legacy.volumeUnit) ?? null,
            containerItemCount: transferItem.packaging?.contents?.itemCount ?? legacy.itemCount,
        };
    }
}
