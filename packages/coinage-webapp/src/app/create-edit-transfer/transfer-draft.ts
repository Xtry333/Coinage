import { roundMoney, ShoppingListItem } from '@app/interfaces';

import { isValidNumber } from '../core/directives/number-input.directive';

export type ShoppingItemDraft = Omit<ShoppingListItem, 'amount' | 'price' | 'totalPrice' | 'setDiscount'> & {
    amount: number | null;
    price: number | null;
    totalPrice: number | null;
    setDiscount: number | null | undefined;
    confirmedLoose?: boolean;
};

export interface NewTransferObject {
    name: string;
    description?: string | null;
    amount: number | null;
    date: string;
    categoryId?: number;
    contractorId?: number | null;
    originAccountId?: number;
    targetAccountId?: number | null;
    items?: ShoppingItemDraft[];
    tagIds?: number[];
}

export function localDateInputValue(date = new Date()): string {
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${date.getFullYear()}-${month}-${day}`;
}

export function isCompleteTransferItem(item: ShoppingItemDraft): item is ShoppingListItem {
    return (
        isValidNumber(item.amount, 6, 0) &&
        isValidNumber(item.price, 6) &&
        isValidNumber(item.totalPrice, 2) &&
        isValidNumber(item.setDiscount ?? 0, 2, 0)
    );
}

export function transferItemsTotal(items: readonly ShoppingItemDraft[]): number {
    return roundMoney(items.reduce((sum, item) => sum + roundMoney((item.totalPrice ?? 0) - (item.setDiscount ?? 0)), 0));
}
