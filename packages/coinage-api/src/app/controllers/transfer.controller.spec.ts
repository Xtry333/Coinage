import { createSpyFromClass } from 'jest-auto-spies';

import { AccountDao } from '../daos/account.dao';
import { CategoryDao } from '../daos/category.dao';
import { ContractorDao } from '../daos/contractor.dao';
import { ReceiptDao } from '../daos/receipt.dao';
import { TagDao } from '../daos/tag.dao';
import { TransferDao } from '../daos/transfer.dao';
import { Account } from '../entities/Account.entity';
import { Category } from '../entities/Category.entity';
import { Item } from '../entities/Item.entity';
import { Transfer } from '../entities/Transfer.entity';
import { TransferItem } from '../entities/TransferItem.entity';
import { DateParserService } from '../services/date-parser.service';
import { EtherealTransferService } from '../services/ethereal-transfer.service';
import { ItemsService } from '../services/items.service';
import { TransferItemsService } from '../services/transfer-items.service';
import { TransfersService } from '../services/transfers.service';
import { SaveTransfersService } from '../services/transfers/save-transfers.service';
import { TransferController } from './transfer.controller';

describe('TransferController', () => {
    it.each(['Dairy Brand', null])('includes the item brand %p separately from its name in transfer details', async (brand) => {
        const transferDao = createSpyFromClass(TransferDao);
        const item = Object.assign(new Item(), { id: 10, name: 'Milk', brand, tags: [] });
        const transfer = Object.assign(new Transfer(), {
            id: 1,
            date: new Date('2026-11-01'),
            category: Object.assign(new Category(), { id: 2, name: 'Food' }),
            originAccount: Object.assign(new Account(), { id: 1, userId: 7 }),
            targetAccount: Object.assign(new Account(), { id: 17, userId: null }),
            transferItems: [Object.assign(new TransferItem(), { id: 100, itemId: item.id, item })],
        });
        transferDao.getById.mockResolvedValue(transfer);
        transferDao.getTransfersByDate.mockResolvedValue([]);
        const controller = new TransferController(
            transferDao,
            createSpyFromClass(TransfersService),
            createSpyFromClass(EtherealTransferService),
            createSpyFromClass(CategoryDao),
            createSpyFromClass(ContractorDao),
            createSpyFromClass(AccountDao),
            createSpyFromClass(ReceiptDao),
            createSpyFromClass(DateParserService),
            createSpyFromClass(SaveTransfersService),
            createSpyFromClass(ItemsService),
            createSpyFromClass(TransferItemsService),
            createSpyFromClass(TagDao),
        );

        const details = await controller.getTransferDetails(1);

        expect(details.items).toEqual([expect.objectContaining({ id: 10, itemName: 'Milk', brand })]);
    });
});
