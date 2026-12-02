import { Injectable } from '@angular/core';

import { convertPackagingPurchase, ItemPackagingDTO, TransferWithItemDetailsDTO } from '@app/interfaces';

import { isValidNumber } from '../core/directives/number-input.directive';

export interface PurchasePriceSuggestion {
    price: number;
    source: TransferWithItemDetailsDTO;
}

interface PurchasePriceContext {
    packagingId?: number | null;
    quantityUnit?: string | null;
    currency?: string;
    contractorId?: number | null;
    repeat?: TransferWithItemDetailsDTO;
}

@Injectable({ providedIn: 'root' })
export class PurchaseDefaultsService {
    public purchases(history: readonly TransferWithItemDetailsDTO[]): TransferWithItemDetailsDTO[] {
        return history
            .filter((line) => line.isPurchase === true)
            .sort(
                (a, b) =>
                    b.date.getTime() - a.date.getTime() ||
                    b.transferId - a.transferId ||
                    (b.transferItemId ?? 0) - (a.transferItemId ?? 0),
            );
    }

    public suggestPrice(
        purchases: readonly TransferWithItemDetailsDTO[],
        activeVariants: readonly ItemPackagingDTO[],
        { packagingId, quantityUnit, currency, contractorId, repeat }: PurchasePriceContext,
    ): PurchasePriceSuggestion | undefined {
        if (!currency || packagingId === undefined) return undefined;
        const matchingCurrency = purchases.filter((line) => line.currencySymbol === currency && isValidNumber(line.unitPrice, 6));
        const exact = matchingCurrency.filter(
            (line) => line.packagingId === packagingId && (line.packagingQuantityUnit ?? null) === (quantityUnit ?? null),
        );
        const contractor = contractorId ?? null;
        const source =
            (repeat && exact.includes(repeat) && repeat.transferContractorId === contractor ? repeat : undefined) ??
            exact.find((line) => line.transferContractorId === contractor) ??
            exact[0];
        if (source) return { price: source.unitPrice, source };
        if (!quantityUnit || packagingId === null) return undefined;

        const activeUnits = new Map(activeVariants.map((variant) => [variant.id, variant.quantityUnit]));
        let fallback: PurchasePriceSuggestion | undefined;
        for (const line of matchingCurrency) {
            if (line.packagingId == null || !line.packagingQuantityUnit || activeUnits.get(line.packagingId) !== line.packagingQuantityUnit) continue;
            const converted = convertPackagingPurchase({ quantity: 0, price: line.unitPrice, quantityUnit: line.packagingQuantityUnit }, quantityUnit);
            if (!converted) continue;
            const suggestion = { price: converted.price, source: line };
            if (line.transferContractorId === contractor) return suggestion;
            fallback ??= suggestion;
        }
        return fallback;
    }
}
