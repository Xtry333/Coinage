import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { EntityManager, In } from 'typeorm';

import { GranularTransferItemChanges, linkedItemQuantity, roundMoney, ShoppingListItem, TransferAmountMode } from '@app/interfaces';

import { TransferDao } from '../../daos/transfer.dao';
import { Transfer } from '../../entities/Transfer.entity';
import { TransferItem } from '../../entities/TransferItem.entity';
import { attachCompanions, LinkedItemsService } from '../linked-items.service';
import { TransferItemsService } from '../transfer-items.service';
import { assertNonnegativeTransferAmount, transferLinesTotal } from './transfer-amount';

@Injectable()
export class SaveTransfersService {
    public constructor(
        private readonly transferDao: TransferDao,
        private readonly transferItems: TransferItemsService,
        private readonly linkedItems: LinkedItemsService,
    ) {}

    public async prepareLines(items: ShoppingListItem[], currency: string | undefined, manager: EntityManager): Promise<TransferItem[]> {
        const inputs = items.filter((item): item is ShoppingListItem & { id: number } => item.id != null);
        const lines = await Promise.all(inputs.map((item) => this.transferItems.prepareNewLine(item, manager)));
        return [...lines, ...(await this.resolveCompanions(lines, inputs, currency, manager))];
    }

    public async resolveCompanions(
        lines: TransferItem[],
        inputs: ShoppingListItem[],
        currency: string | undefined,
        manager: EntityManager,
    ): Promise<TransferItem[]> {
        const companions = await this.linkedItems.resolve(
            lines.map(({ itemId, packagingId, quantity, unitPrice }, index) => ({
                itemId,
                packagingId,
                quantity,
                unitPrice,
                quantityUnit: inputs[index].packagingQuantityUnit,
                quantityIsMeasured: inputs[index].quantityIsMeasured,
                linkedItems: inputs[index].linkedItems,
            })),
            currency,
            manager,
        );
        return attachCompanions(lines, companions);
    }

    public async editLines(
        transfer: Transfer,
        changes: ShoppingListItem[] | GranularTransferItemChanges,
        manager: EntityManager,
        amountMode?: TransferAmountMode,
    ): Promise<void> {
        const repository = manager.getRepository(TransferItem);
        const saved = await repository.find({ where: { transferId: transfer.id }, loadEagerRelations: false });
        const { edits, removedIds, newLines } = await this.prepareLineChanges(transfer, saved, changes, manager, amountMode);
        if (edits.size) await repository.save([...edits.values()]);
        if (removedIds.length > 0) await repository.delete({ transferId: transfer.id, id: In(removedIds) });
        await this.transferDao.insertLines(manager, transfer.id, newLines);
    }

    public async copyLines(
        transfer: Transfer,
        changes: ShoppingListItem[] | GranularTransferItemChanges,
        manager: EntityManager,
        amountMode?: TransferAmountMode,
    ): Promise<void> {
        const { rows, newLines } = await this.prepareLineChanges(transfer, transfer.transferItems, changes, manager, amountMode);
        const copies = new Map(Array.from(rows, ([id, line]) => [id, Object.assign(new TransferItem(), line)]));
        for (const line of copies.values()) {
            if (line.parentTransferItemId != null) line.parentLine = copies.get(line.parentTransferItemId);
        }
        transfer.transferItems = [...copies.values(), ...newLines];
    }

    private async prepareLineChanges(
        transfer: Transfer,
        saved: TransferItem[],
        changes: ShoppingListItem[] | GranularTransferItemChanges,
        manager: EntityManager,
        amountMode?: TransferAmountMode,
    ) {
        const original = new Map(saved.map((line) => [line.id, line]));
        const rows = new Map(original);
        const edits = new Map<number, TransferItem>();
        const input = Array.isArray(changes) ? changes : changes.editedItems;
        const additions = Array.isArray(changes) ? changes.filter((item) => item.transferItemId == null) : changes.addedItems;
        const retainedIds = new Set(input.filter((item) => item.id != null).map((item) => item.transferItemId));
        const removals = Array.isArray(changes) ? saved.filter((line) => !retainedIds.has(line.id)).map((line) => line.id) : changes.removedItemIds;
        removals.forEach((id) => rows.delete(id));

        for (const item of input) {
            if (item.transferItemId == null || item.id == null) continue;
            const previous = rows.get(item.transferItemId);
            if (!previous || edits.has(previous.id)) throw new ConflictException('Purchase lines changed. Reload the transfer and try again.');
            const line = await this.transferItems.prepareNewLine({ ...item, id: item.id }, manager, previous);
            Object.assign(line, {
                id: previous.id,
                transferId: previous.transferId,
                parentTransferItemId: item.parentTransferItemId === null ? null : previous.parentTransferItemId,
                linkedQuantityFactor: item.parentTransferItemId === null || item.linkedQuantityFactor === null ? null : previous.linkedQuantityFactor,
            });
            rows.set(line.id, line);
            edits.set(line.id, line);
        }

        let adjustment = 0;
        for (const line of saved) {
            if (line.parentTransferItemId == null) continue;
            const current = rows.get(line.id);
            if (!current || current.parentTransferItemId == null) continue;
            const parent = rows.get(line.parentTransferItemId);
            const previousParent = original.get(line.parentTransferItemId);
            if (
                !parent ||
                !previousParent ||
                parent.unitPrice < 0 ||
                current.unitPrice < 0 ||
                parent.itemId !== previousParent.itemId ||
                parent.packagingId !== previousParent.packagingId ||
                current.itemId !== line.itemId ||
                current.packagingId !== line.packagingId
            ) {
                edits.set(line.id, { ...current, parentTransferItemId: null, linkedQuantityFactor: null });
                continue;
            }
            if (current.linkedQuantityFactor == null) continue;
            const quantity = linkedItemQuantity(parent.quantity, current.linkedQuantityFactor);
            if (current.quantity !== line.quantity && current.quantity !== quantity) {
                // Older clients may edit the quantity without sending the explicit override flag.
                edits.set(line.id, { ...current, linkedQuantityFactor: null });
            } else if (parent.quantity !== previousParent.quantity && current.quantity !== quantity) {
                const totalSetPrice = roundMoney(quantity * current.unitPrice);
                if (!Number.isFinite(quantity) || totalSetPrice >= 1e10) throw new BadRequestException('The linked item quantity or total is out of range.');
                adjustment += totalSetPrice - current.totalSetPrice;
                edits.set(line.id, { ...current, quantity, totalSetPrice });
            }
        }

        const newLines = await this.prepareLines(additions, transfer.currency?.symbol, manager);
        for (const [id, line] of edits) rows.set(id, line);
        if (amountMode === 'items') {
            transfer.amount = transferLinesTotal([...rows.values(), ...newLines]);
        } else if (amountMode == null) {
            transfer.amount = roundMoney(transfer.amount + adjustment + transferLinesTotal(newLines.filter((line) => line.parentLine)));
        }
        assertNonnegativeTransferAmount(transfer.amount);
        return { rows, edits, removedIds: removals.filter((id) => original.has(id)), newLines };
    }
}
