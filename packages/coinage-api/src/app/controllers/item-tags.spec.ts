import { createSpyFromClass, Spy } from 'jest-auto-spies';

import { CreateEditItemDTO } from '@app/interfaces';

import { ItemDao } from '../daos/item.dao';
import { TagDao } from '../daos/tag.dao';
import { TransferItemDao } from '../daos/transferItem.dao';
import { Item } from '../entities/Item.entity';
import { ItemPackaging } from '../entities/ItemPackaging.entity';
import { Tag } from '../entities/Tag.entity';
import { Transfer } from '../entities/Transfer.entity';
import { TransferItem } from '../entities/TransferItem.entity';
import { ItemPackagingContents } from '../entities/views/ItemPackagingContents.view';
import { ItemsController } from './items.controller';

describe('item tag save and listing contracts', () => {
    let controller: ItemsController;
    let items: Spy<ItemDao>;
    let tags: Spy<TagDao>;
    let transferItems: Spy<TransferItemDao>;
    const tag = Object.assign(new Tag(), { id: 1, name: 'Food', color: null });
    let item: Item;

    beforeEach(() => {
        items = createSpyFromClass(ItemDao);
        tags = createSpyFromClass(TagDao);
        transferItems = createSpyFromClass(TransferItemDao);
        controller = new ItemsController(items, transferItems, tags);
        item = Object.assign(new Item(), { id: 2, name: 'Milk', tags: [tag], category: Promise.resolve(null), isArchived: false });
        items.getById.mockResolvedValue(item);
        items.save.mockImplementation(async (entity) => entity);
    });

    it('preserves existing tags when an older item client omits tagIds', async () => {
        item.isArchived = true;
        await controller.saveItem(new CreateEditItemDTO(2, null, 'Milk', 5));
        expect(item.tags).toEqual([tag]);
        expect(item.isArchived).toBe(true);
        expect(tags.getByIds).not.toHaveBeenCalled();
        expect(items.save).toHaveBeenCalledWith(item);
    });

    it.each([false, true])('saves an explicit archive status of %s', async (isArchived) => {
        item.isArchived = !isArchived;
        await controller.saveItem(new CreateEditItemDTO(2, null, 'Milk', 5, undefined, isArchived));

        expect(item.isArchived).toBe(isArchived);
        expect(items.save).toHaveBeenCalledWith(item);
    });

    it('supports explicit assignment removal on item saves', async () => {
        tags.getByIds.mockResolvedValue([]);
        await controller.saveItem(new CreateEditItemDTO(2, null, 'Milk', 5, []));
        expect(item.tags).toEqual([]);
        expect(tags.getByIds).toHaveBeenCalledWith([], { itemId: 2 });
    });

    it('edits the existing catalog item and supports clearing its brand and category', async () => {
        item.brand = 'Old brand';
        item.categoryId = 5;
        tags.getByIds.mockResolvedValue([]);
        const result = await controller.saveItem(new CreateEditItemDTO(2, null, 'Oat milk', null, []));

        expect(items.getById).toHaveBeenCalledWith(2);
        expect(items.save).toHaveBeenCalledWith(item);
        expect(item).toMatchObject({ id: 2, brand: null, name: 'Oat milk', categoryId: null, tags: [] });
        expect(item).not.toHaveProperty('containerSize');
        expect(result).toEqual({ insertedId: 2 });
        expect(transferItems.save).not.toHaveBeenCalled();
    });

    it('includes archive status in item details', async () => {
        item.isArchived = true;
        transferItems.findByItemId.mockResolvedValue([]);

        const result = await controller.getItemById(2);

        expect(result.isArchived).toBe(true);
    });

    it('defaults new catalog items to PRODUCT', async () => {
        await controller.saveItem(new CreateEditItemDTO(null, null, 'Kaucja', 5));
        expect(items.save).toHaveBeenCalledWith(expect.objectContaining({ kindCode: 'PRODUCT' }));
    });

    it('saves a known item kind and includes it in details', async () => {
        items.kindExists.mockResolvedValue(true);
        transferItems.findByItemId.mockResolvedValue([]);
        await controller.saveItem(new CreateEditItemDTO(2, null, 'Kaucja', 5, undefined, undefined, 'DEPOSIT'));
        expect(items.kindExists).toHaveBeenCalledWith('DEPOSIT');
        expect((await controller.getItemById(2)).kindCode).toBe('DEPOSIT');
    });

    it('rejects an unknown kind before writing an item', async () => {
        items.kindExists.mockResolvedValue(false);
        await expect(controller.saveItem(new CreateEditItemDTO(2, null, 'Milk', 5, undefined, undefined, 'UNKNOWN'))).rejects.toThrow('Unknown item kind');
        expect(items.save).not.toHaveBeenCalled();
    });

    it('rejects unknown tag IDs before writing an item', async () => {
        tags.getByIds.mockRejectedValue(new Error('Unknown tag'));
        await expect(controller.saveItem(new CreateEditItemDTO(2, null, 'Milk', 5, [99]))).rejects.toThrow('Unknown tag');
        expect(items.save).not.toHaveBeenCalled();
        expect(item.tags).toEqual([tag]);
    });

    it('includes tagged unused catalog items alongside deduplicated used-item rows', async () => {
        const unused = Object.assign(new Item(), {
            id: 3,
            name: 'Unused',
            tags: [tag, { ...tag }],
            category: Promise.resolve(null),
        });
        const transfer = Object.assign(new Transfer(), { createdDate: new Date('2026-11-01'), currency: { symbol: 'PLN' } });
        const line = Object.assign(new TransferItem(), {
            id: 4,
            item,
            transfer: Promise.resolve(transfer),
            unitPrice: 3,
        });
        transferItems.findAllWithItemAndPackaging.mockResolvedValue([line, line]);
        items.getAll.mockResolvedValue([item, unused]);

        const result = await controller.getAllItemsWithPackaging();
        expect(result.map((row) => row.id)).toEqual([2, 3]);
        expect(result.every((row) => row.tags.length === 1 && row.tags[0].id === 1)).toBe(true);
        expect(result[1].lastUsedDate).toBeNull();
    });

    it('lists distinct packaging sizes with their historical measurements', async () => {
        const transfer = Object.assign(new Transfer(), { createdDate: new Date('2026-11-01'), currency: { symbol: 'PLN' } });
        const lines = [330, 500].map((volume, index) =>
            Object.assign(new TransferItem(), {
                id: index + 1,
                item,
                transfer: Promise.resolve(transfer),
                unitPrice: 3,
                packagingId: index + 10,
                packaging: Object.assign(new ItemPackaging(), {
                    id: index + 10,
                    itemId: 2,
                    measurements: [{ kind: 'volume', value: volume, unit: 'ml' }],
                }),
            }),
        );
        transferItems.findAllWithItemAndPackaging.mockResolvedValue(lines);
        items.getAll.mockResolvedValue([item]);
        const result = await controller.getAllItemsWithPackaging();
        expect(result).toHaveLength(2);
        expect(result.map((row) => row.packagingMeasurements)).toEqual([
            [{ kind: 'volume', value: 330, unit: 'ml' }],
            [{ kind: 'volume', value: 500, unit: 'ml' }],
        ]);
        expect(result.map((row) => row.packagingId)).toEqual([10, 11]);
    });

    it.each([false, true])('includes archive status (%s) for all used-item packaging rows and unused items', async (isArchived) => {
        item.isArchived = isArchived;
        const unused = Object.assign(new Item(), {
            id: 3,
            name: 'Unused',
            isArchived,
            tags: [],
            category: Promise.resolve(null),
        });
        const transfer = Object.assign(new Transfer(), { createdDate: new Date('2026-11-01'), currency: { symbol: 'PLN' } });
        transferItems.findAllWithItemAndPackaging.mockResolvedValue(
            [10, 11].map((packagingId) =>
                Object.assign(new TransferItem(), {
                    id: packagingId,
                    item,
                    packagingId,
                    transfer: Promise.resolve(transfer),
                    unitPrice: 3,
                }),
            ),
        );
        items.getAll.mockResolvedValue([item, unused]);

        const result = await controller.getAllItemsWithPackaging();
        expect(result.map((row) => row.id)).toEqual([2, 2, 3]);
        expect(result.map((row) => row.isArchived)).toEqual([isArchived, isArchived, isArchived]);
    });

    it('uses a composite package’s own name and derived totals in purchase-price listings', async () => {
        const transfer = Object.assign(new Transfer(), { createdDate: new Date('2026-11-01'), currency: { symbol: 'PLN' } });
        const line = Object.assign(new TransferItem(), {
            id: 99,
            item,
            transfer: Promise.resolve(transfer),
            unitPrice: 48,
            packagingId: 25,
            packaging: Object.assign(new ItemPackaging(), {
                id: 25,
                itemId: 2,
                name: 'Box',
                volume: null,
                volumeUnit: null,
                containedPackagingId: 24,
                containedCount: 24,
                contents: Object.assign(new ItemPackagingContents(), {
                    measurements: [
                        { kind: 'volume', value: 6, unit: 'l' },
                        { kind: 'count', value: 24, unit: 'pcs' },
                    ],
                    itemCount: 24,
                }),
            }),
        });
        transferItems.findAllWithItemAndPackaging.mockResolvedValue([line]);
        items.getAll.mockResolvedValue([item]);
        expect(await controller.getAllItemsWithPackaging()).toEqual([
            expect.objectContaining({
                packagingId: 25,
                packagingName: 'Box',
                packagingMeasurements: [
                    { kind: 'volume', value: 6, unit: 'l' },
                    { kind: 'count', value: 24, unit: 'pcs' },
                ],
                lastUnitPrice: 48,
            }),
        ]);
    });

    it.each([false, true])('does not infer unknown product contents from stale sizes (has package: %s)', async (hasPackage) => {
        const line = Object.assign(new TransferItem(), {
            id: 99,
            item,
            transfer: Promise.resolve(Object.assign(new Transfer(), { createdDate: new Date('2026-11-01'), currency: { symbol: 'PLN' } })),
            packagingId: hasPackage ? 25 : null,
            packaging: hasPackage ? Object.assign(new ItemPackaging(), { id: 25, name: 'Unmeasured', measurements: [], volume: 800, volumeUnit: 'ml' }) : null,
        });
        transferItems.findAllWithItemAndPackaging.mockResolvedValue([line]);
        transferItems.findByItemId.mockResolvedValue([]);
        items.getAll.mockResolvedValue([item]);
        const [row] = await controller.getAllItemsWithPackaging();
        expect(row).toMatchObject({ packagingMeasurements: [] });
        expect(row).not.toHaveProperty('containerId');
        expect(await controller.getItemById(2)).not.toHaveProperty('container');
    });
});
