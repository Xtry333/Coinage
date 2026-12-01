import { Repository } from 'typeorm';

import { Item } from '../entities/Item.entity';
import { ItemDao } from './item.dao';

describe('item picker tag projection', () => {
    it('exposes the last price basis so a variable rate is not mistaken for a package price', async () => {
        const query = jest.fn().mockResolvedValue([{ id: 2, name: 'Apples', last_unit_price: 18, last_quantity_unit: 'kg', tags: [] }]);
        const dao = new ItemDao({ query } as unknown as Repository<Item>);
        expect((await dao.getAllWithLastUsedPrice())[0]).toMatchObject({ lastUnitPrice: 18, lastPackagingQuantityUnit: 'kg' });
        expect(query.mock.calls[0][0]).toContain('p.quantity_unit AS last_quantity_unit');
    });

    it('returns tags with the last-used-price rows, including never-used items', async () => {
        const tags = [{ id: 1, name: 'Food', color: null }];
        const query = jest.fn().mockResolvedValue([
            {
                id: 2,
                name: 'Milk',
                brand: null,
                category_id: 5,
                container_size: 500,
                container_size_unit: 'ml',
                last_used_date: null,
                last_unit_price: null,
                tags,
            },
        ]);
        const dao = new ItemDao({ query } as unknown as Repository<Item>);
        const [item] = await dao.getAllWithLastUsedPrice();
        expect(item.tags).toEqual(tags);
        expect(item.lastUsedDate).toBeNull();
        expect(item.name).toBe('Milk');
        expect(item).not.toHaveProperty('containerSize');
        expect(item).not.toHaveProperty('containerSizeUnit');
        expect(query.mock.calls[0][0]).toContain("'[]'::jsonb");
        expect(query.mock.calls[0][0]).toContain('FROM item_tag it JOIN tag t');
        expect(query.mock.calls[0][0]).toContain('WHERE NOT i.is_archived');
    });
});
