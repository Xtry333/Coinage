import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { EntityManager } from 'typeorm';

import { roundMoney, ShoppingListItem } from '@app/interfaces';

import { TransferItemDao } from '../daos/transferItem.dao';
import { TransferItem } from '../entities/TransferItem.entity';
import { ItemPackagingService } from './item-packaging.service';

@Injectable()
export class TransferItemsService {
    public constructor(
        private readonly transferItemDao: TransferItemDao,
        private readonly packagingService: ItemPackagingService,
    ) {}

    public async prepareNewLine(item: ShoppingListItem & { id: number }, manager?: EntityManager, previous?: TransferItem): Promise<TransferItem> {
        this.validateRate(item.price);
        const packaging = await this.packagingService.resolve(item.id, item.packagingId, previous, manager);
        if (packaging?.isArchived && packaging.id !== previous?.packagingId) {
            throw new BadRequestException('Select active packaging or explicitly choose no packaging.');
        }
        if (packaging && item.packagingQuantityUnit !== undefined && (packaging.quantityUnit ?? null) !== item.packagingQuantityUnit) {
            throw new BadRequestException('The price basis does not match the selected packaging.');
        }

        const line = new TransferItem();
        line.itemId = item.id;
        line.quantity = item.amount;
        line.unitPrice = item.price;
        line.packagingId = packaging?.id ?? null;
        line.totalSetPrice = roundMoney(item.totalPrice ?? item.amount * item.price);
        line.totalSetDiscount = roundMoney(item.setDiscount ?? 0);
        return line;
    }

    public async save(item: TransferItem): Promise<TransferItem> {
        this.validateRate(item.unitPrice);
        try {
            Logger.log(`Saving transfer item ${item.id}`, 'TransferItemsService');
            let entity: TransferItem;
            const previous = item.id !== undefined ? await this.transferItemDao.getById(item.id) : undefined;
            const packaging = await this.packagingService.resolve(item.itemId, item.packagingId, previous);

            // Only a line ID identifies an edit. Repeated purchases of the same
            // product/package/price are separate lines, with their own quantities and discounts.
            entity = previous ?? new TransferItem();

            entity.transferId = item.transferId;
            entity.itemId = item.itemId;
            entity.quantity = item.quantity;
            entity.unitPrice = item.unitPrice;
            entity.totalSetPrice = item.totalSetPrice;
            entity.totalSetDiscount = item.totalSetDiscount;
            entity.packagingId = packaging?.id ?? null;

            entity = await this.transferItemDao.save(entity);

            return entity;
        } catch (e) {
            Logger.error(e, 'TransferItemsService');
            throw e;
        }
    }

    private validateRate(price: number): void {
        if (!Number.isFinite(price) || Number(price.toFixed(6)) !== price) {
            throw new BadRequestException('Unit price must have at most six decimal places.');
        }
    }

    public removeTransferItemsForTransferId(transferId: number) {
        return this.transferItemDao.removeTransferItemsForTransferId(transferId);
    }

    public async getTransferItems(transferId: number): Promise<TransferItem[]> {
        return await this.transferItemDao.findByTransferId(transferId);
    }

    public async deleteTransferItems(ids: number[]): Promise<number> {
        return await this.transferItemDao.deleteByIds(ids);
    }
}
