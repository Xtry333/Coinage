import { createSpyFromClass } from 'jest-auto-spies';
import { EntityManager } from 'typeorm';

import { CreateEditItemDTO, CreateEditTransferModelDTO, GranularCreateEditTransferModelDTO, GranularTransferItemChanges } from '@app/interfaces';

import { AccountDao } from '../daos/account.dao';
import { CategoryDao } from '../daos/category.dao';
import { ContractorDao } from '../daos/contractor.dao';
import { ItemDao } from '../daos/item.dao';
import { ReceiptDao } from '../daos/receipt.dao';
import { TagDao } from '../daos/tag.dao';
import { TransferDao } from '../daos/transfer.dao';
import { TransferItemDao } from '../daos/transferItem.dao';
import { Account } from '../entities/Account.entity';
import { Category } from '../entities/Category.entity';
import { Item } from '../entities/Item.entity';
import { Transfer } from '../entities/Transfer.entity';
import { User } from '../entities/User.entity';
import { DateParserService } from '../services/date-parser.service';
import { EtherealTransferService } from '../services/ethereal-transfer.service';
import { ItemsService } from '../services/items.service';
import { TransferItemsService } from '../services/transfer-items.service';
import { TransfersService } from '../services/transfers.service';
import { SaveTransfersService } from '../services/transfers/save-transfers.service';
import { ItemsController } from './items.controller';
import { TransferController } from './transfer.controller';

describe('transfer names and optional descriptions', () => {
    const manager = {} as EntityManager;

    function setup() {
        const dao = createSpyFromClass(TransferDao);
        const transfers = createSpyFromClass(TransfersService);
        const categories = createSpyFromClass(CategoryDao);
        const accounts = createSpyFromClass(AccountDao);
        const transferItems = createSpyFromClass(TransferItemsService);
        const category = Object.assign(new Category(), { id: 2, name: 'Food' });
        const account = Object.assign(new Account(), { id: 1, userId: 7, name: 'Cash' });
        const transfer = Object.assign(new Transfer(), {
            id: 3,
            name: 'Shopping',
            description: 'Existing notes',
            category,
            originAccount: account,
            targetAccount: account,
            transferItems: [],
            tags: [],
        });
        dao.getById.mockResolvedValue(transfer);
        dao.getForUpdate.mockResolvedValue(transfer);
        dao.transaction.mockImplementation((operation) => operation(manager));
        dao.getTransfersByDate.mockResolvedValue([]);
        categories.getById.mockResolvedValue(category);
        accounts.getById.mockResolvedValue(account);
        transferItems.getTransferItems.mockResolvedValue([]);
        transfers.saveTransfer.mockImplementation(async (entity) => Object.assign(entity, { id: 3 }));
        const controller = new TransferController(
            dao,
            transfers,
            createSpyFromClass(EtherealTransferService),
            categories,
            createSpyFromClass(ContractorDao),
            accounts,
            createSpyFromClass(ReceiptDao),
            createSpyFromClass(DateParserService),
            createSpyFromClass(SaveTransfersService),
            createSpyFromClass(ItemsService),
            transferItems,
            createSpyFromClass(TagDao),
        );
        return { controller, transfer, transfers };
    }

    it('returns the name and description separately in details', async () => {
        const { controller, transfer } = setup();
        transfer.description = 'First line.\nSecond line.';
        expect(await controller.getTransferDetails(3)).toMatchObject({ name: 'Shopping', description: 'First line.\nSecond line.' });
    });

    describe.each(['regular', 'granular'] as const)('%s save', (mode) => {
        async function save(description: string | null | undefined) {
            const context = setup();
            const user = Object.assign(new User(), { id: 7 });
            if (mode === 'regular') {
                await context.controller.saveTransferObject(
                    user,
                    new CreateEditTransferModelDTO(3, '  Updated name  ', 10, 2, null, 1, new Date(), null, [], null, undefined, description),
                );
            } else {
                await context.controller.saveTransferObjectGranular(
                    user,
                    new GranularCreateEditTransferModelDTO(
                        3,
                        '  Updated name  ',
                        10,
                        2,
                        null,
                        1,
                        new Date(),
                        null,
                        new GranularTransferItemChanges([], [], []),
                        null,
                        undefined,
                        description,
                    ),
                );
            }
            return context;
        }

        it('persists multiline text without changing its formatting', async () => {
            const description = '  First line.\nSecond line.  ';
            const { transfer, transfers } = await save(description);
            expect(transfer).toMatchObject({ name: 'Updated name', description });
            expect(transfers.saveTransfer).toHaveBeenCalledWith(transfer, manager);
        });

        it.each([null, '', ' \n '])('clears the description to null for %p', async (description) => {
            expect((await save(description)).transfer.description).toBeNull();
        });

        it('preserves the description when it is omitted', async () => {
            expect((await save(undefined)).transfer.description).toBe('Existing notes');
        });
    });

    it.each([
        [undefined, null],
        ['   ', null],
        ['  First line.\nSecond line.  ', '  First line.\nSecond line.  '],
    ])('accepts an optional description when creating a transfer: %p', async (description, expected) => {
        const { controller, transfers } = setup();
        await controller.saveTransferObject(
            new User(),
            new CreateEditTransferModelDTO(undefined, 'Shopping', 10, 2, null, 1, new Date(), null, [], null, undefined, description),
        );
        expect(transfers.saveTransfer).toHaveBeenCalledWith(expect.objectContaining({ name: 'Shopping', description: expected }), manager);
    });
});

describe('optional item descriptions', () => {
    function setup() {
        const items = createSpyFromClass(ItemDao);
        const lines = createSpyFromClass(TransferItemDao);
        const item = Object.assign(new Item(), { id: 2, name: 'Milk', description: 'Existing notes' });
        items.getById.mockResolvedValue(item);
        items.save.mockImplementation(async (entity) => entity);
        lines.findByItemId.mockResolvedValue([]);
        return { controller: new ItemsController(items, lines, createSpyFromClass(TagDao)), items, item };
    }

    it('returns the description in item details', async () => {
        const { controller } = setup();
        expect(await controller.getItemById(2)).toMatchObject({ itemName: 'Milk', description: 'Existing notes' });
    });

    it('saves multiline text independently of the name', async () => {
        const { controller, item } = setup();
        const description = '  Keep refrigerated.\nUse within three days.  ';
        await controller.saveItem(new CreateEditItemDTO(2, null, 'Milk', null, undefined, undefined, undefined, description));
        expect(item).toMatchObject({ name: 'Milk', description });
    });

    it.each([null, '', ' \n '])('clears the description to null for %p', async (description) => {
        const { controller, item } = setup();
        await controller.saveItem(new CreateEditItemDTO(2, null, 'Milk', null, undefined, undefined, undefined, description));
        expect(item.description).toBeNull();
    });

    it('preserves the description when it is omitted', async () => {
        const { controller, item } = setup();
        await controller.saveItem(new CreateEditItemDTO(2, null, 'Milk', null));
        expect(item.description).toBe('Existing notes');
    });

    it('defaults new items to no description', async () => {
        const { controller, items } = setup();
        await controller.saveItem(new CreateEditItemDTO(null, null, 'Milk', null, undefined, undefined, undefined, 'Not editable during creation'));
        expect(items.save).toHaveBeenCalledWith(expect.objectContaining({ name: 'Milk', description: null }));
    });
});
