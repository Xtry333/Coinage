import { HttpErrorResponse } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { map, Observable, tap } from 'rxjs';

import { BaseResponseDTO, CreateEditTransferModelDTO, MergePurchaseDTO, PurchaseMergeTarget, ShoppingListItem, TransferAmountMode } from '@app/interfaces';

import { CoinageRoutes } from '../app-routing/app-routes';
import { CoinageStorageService } from '../core/services/storage-service/coinage-storage.service';
import { CoinageDataService } from '../services/coinage.data-service';
import { NotificationService } from '../services/notification.service';
import { NewTransferObject } from './transfer-draft';

@Injectable({ providedIn: 'root' })
export class TransferCreationService {
    public constructor(
        private readonly data: CoinageDataService,
        private readonly storage: CoinageStorageService,
        private readonly notifications: NotificationService,
    ) {}

    public create(draft: NewTransferObject, amount: number, items: ShoppingListItem[], amountMode?: TransferAmountMode): Observable<number> {
        const request = new CreateEditTransferModelDTO(
            undefined,
            draft.name.trim(),
            amount,
            draft.categoryId ?? 0,
            draft.contractorId ?? null,
            draft.originAccountId ?? 0,
            new Date(draft.date),
            null,
            items.map((item) => this.newLine(item)),
            draft.targetAccountId ?? null,
            [...new Set(draft.tagIds ?? [])],
            draft.description,
        );
        request.amountMode = amountMode;
        return this.handleSave(this.data.postCreateSaveTransfer(request), request.originAccountId, 'Transfer Added', request.name ?? 'Saved Transfer');
    }

    public merge(target: PurchaseMergeTarget, originAccountId: number, date: string, item: ShoppingListItem, tagIds: number[]): Observable<number> {
        const request: MergePurchaseDTO = { date, originAccountId, currencySymbol: target.currencySymbol, item: this.newLine(item), tagIds };
        return this.handleSave(this.data.postMergePurchase(target.id, request), originAccountId, 'Purchase Merged', target.name);
    }

    private newLine(item: ShoppingListItem): ShoppingListItem {
        return Object.assign(
            new ShoppingListItem(
                item.id,
                item.name,
                item.amount,
                item.price,
                item.totalPrice,
                item.setDiscount ?? 0,
                item.categoryId,
                undefined,
                item.tags,
                item.packagingId,
            ),
            {
                packagingQuantityUnit: item.packagingId == null ? undefined : item.packagingQuantityUnit,
                quantityIsMeasured: item.packagingId == null && !!item.packagingQuantityUnit,
                linkedItems: item.linkedItems,
            },
        );
    }

    private handleSave(response: Observable<BaseResponseDTO>, accountId: number, title: string, message: string): Observable<number> {
        return response.pipe(
            map((result) => {
                if (result.error || !result.insertedId) throw new Error(result.error || 'The server did not return a transfer ID.');
                return result.insertedId;
            }),
            tap((id) => {
                // A browser storage failure must not turn a committed purchase into a retryable save error.
                try {
                    this.storage.setNumber('lastUsedAccountId', accountId);
                    this.notifications.push({
                        title,
                        message,
                        linkTo: CoinageRoutes.TransferDetailsPage.getUrl({ id }),
                    });
                } catch (error) {
                    console.error(error);
                }
            }),
        );
    }
}

export function transferSaveError(error: unknown): string {
    const message = error instanceof HttpErrorResponse ? error.error?.message : error instanceof Error ? error.message : undefined;
    return message ? `Could not save transfer: ${message}` : 'Could not save transfer.';
}
