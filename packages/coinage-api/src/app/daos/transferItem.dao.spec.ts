import { Repository } from 'typeorm';

import { Item } from '../entities/Item.entity';
import { ItemPackaging } from '../entities/ItemPackaging.entity';
import { TransferItem } from '../entities/TransferItem.entity';
import { TransferItemDao } from './transferItem.dao';

describe('TransferItemDao', () => {
    let dao: TransferItemDao;
    let repository: Repository<TransferItem>;
    let save: jest.Mock;
    let findOneBy: jest.Mock;

    beforeEach(() => {
        save = jest.fn().mockImplementation(async (entity) => entity);
        findOneBy = jest.fn().mockResolvedValue(null);
        repository = { save, findOneBy } as unknown as Repository<TransferItem>;
        dao = new TransferItemDao(repository);
    });

    describe('save', () => {
        it.each([1, null])('persists packagingId %s without the stale loaded relations', async (packagingId) => {
            const transferItem = Object.assign(new TransferItem(), {
                id: 2058,
                transferId: 3793,
                itemId: 380,
                packagingId,
                quantity: 3,
                unitPrice: 23.1,
                totalSetPrice: 69.3,
                totalSetDiscount: 0,
                item: Object.assign(new Item(), { id: 380 }),
                packaging: Object.assign(new ItemPackaging(), { id: 5 }),
            });

            await dao.save(transferItem);

            expect(save).toHaveBeenCalledWith({
                id: 2058,
                transferId: 3793,
                itemId: 380,
                packagingId,
                quantity: 3,
                unitPrice: 23.1,
                totalSetPrice: 69.3,
                totalSetDiscount: 0,
            });
            expect(save.mock.calls[0][0]).not.toHaveProperty('packaging');
            expect(save.mock.calls[0][0]).not.toHaveProperty('containerId');
            expect(save.mock.calls[0][0]).not.toHaveProperty('item');
        });
    });
});
