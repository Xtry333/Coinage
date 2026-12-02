import { ChangeDetectionStrategy, Component, EventEmitter, Input, OnChanges, OnInit, Output, QueryList, ViewChildren } from '@angular/core';
import { NgModel } from '@angular/forms';
import { faTrash } from '@fortawesome/free-solid-svg-icons';
import { NgSelectComponent } from '@ng-select/ng-select';

import {
    convertPackagingPurchase,
    CreateEditItemDTO,
    ItemPackagingDTO,
    ItemWithLastUsedPriceDTO,
    measurementUnitLabel,
    packagingQuantityConversion,
    roundMoney,
    ShoppingListItem,
} from '@app/interfaces';

import { isValidNumber, NumberInputDirective } from '../../core/directives/number-input.directive';
import { CoinageDataService } from '../../services/coinage.data-service';
import { NotificationService } from '../../services/notification.service';

export type ShoppingItemDraft = Omit<ShoppingListItem, 'amount' | 'price' | 'totalPrice' | 'setDiscount'> & {
    amount: number | null;
    price: number | null;
    totalPrice: number | null;
    setDiscount: number | null | undefined;
};

@Component({
    selector: 'app-item-shopping-list',
    templateUrl: './item-shopping-list.component.html',
    styleUrls: ['./item-shopping-list.component.scss'],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false,
})
export class ItemShoppingListComponent implements OnInit, OnChanges {
    public removeIcon = faTrash;
    public readonly unitLabel = measurementUnitLabel;
    public allItems: ItemWithLastUsedPriceDTO[] = [];
    public searchableItems: ItemWithLastUsedPriceDTO[] = this.allItems;
    public itemsLoading = true;

    @ViewChildren('itemSelect') private itemSelect?: QueryList<NgSelectComponent>;
    @ViewChildren('newItemNumber', { read: NumberInputDirective }) private newItemNumbers?: QueryList<NumberInputDirective>;
    private readonly controlsByItem = new WeakMap<ShoppingItemDraft, Set<NgModel>>();

    @Input() public selectedCategoryId: number | null = null;
    @Input() public preselectedItems: ShoppingListItem[] = [];
    @Input() public shouldOverrideTotalCostOnChange: boolean = true;

    @Output() public itemListChanged = new EventEmitter<ShoppingListItem[]>();
    @Output() public totalCostChanged = new EventEmitter<number>();

    public selectedItem: ShoppingItemDraft = new ShoppingListItem(undefined, '', 1, 0, 0, 0, 0, null);
    public itemList: ShoppingItemDraft[] = [];

    public constructor(
        private readonly coinageDataService: CoinageDataService,
        private readonly notificationService: NotificationService,
    ) {}

    public ngOnInit(): void {
        this.loadItems();
    }

    public ngOnChanges(): void {
        this.itemList = this.preselectedItems ?? [];
        this.filterItems();
    }

    public loadItems(): void {
        this.coinageDataService
            .getAllItems()
            .then((items) => {
                console.log(items);
                this.allItems = items;
                this.filterItems();
            })
            .finally(() => {
                this.itemsLoading = false;
            });
    }

    public get itemsLoaded(): boolean {
        return !this.itemsLoading;
    }

    private filterItems(): void {
        this.searchableItems = this.allItems; //.filter((item) => this.selectedCategoryId === null || item.categoryId === this.selectedCategoryId);
    }

    public async onAddNewItem(name: string): Promise<ItemWithLastUsedPriceDTO> {
        if (this.selectedCategoryId === null) {
            throw new Error();
        }
        const item = new CreateEditItemDTO(null, null, name, this.selectedCategoryId);
        const response = await this.coinageDataService.postCreateItem(item);
        if (response.insertedId) {
            this.notificationService.push({ title: `Item Created`, message: name });
        }
        const addedItem: ItemWithLastUsedPriceDTO = {
            id: response.insertedId ?? 0,
            name,
            categoryId: 0,
            lastUnitPrice: 0,
            kindCode: 'PRODUCT',
            lastUsedDate: null,
            tags: [],
        };
        this.allItems.push(addedItem);
        return addedItem;
    }

    public onClickAddNewItemToList(): void {
        if (!this.canAddItem) return;
        const { amount, price } = this.selectedItem;
        if (!isValidNumber(amount, 6, 0) || !isValidNumber(price, 6)) return;
        console.log(this.selectedItem);
        const item = this.allItems.find((item) => item.id === this.selectedItem.id);
        const shoppingItem = new ShoppingListItem(
            item?.id,
            item?.name ?? this.selectedItem.name,
            amount,
            price,
            roundMoney(price * amount),
            this.selectedItem.setDiscount ?? 0,
            item?.categoryId ?? 0,
            null,
            item?.tags ?? [],
            this.selectedItem.packagingId,
        );
        shoppingItem.packagingQuantityUnit = this.selectedItem.packagingQuantityUnit;
        this.itemList.push(shoppingItem);
        this.emitItemListChanges();
        this.itemSelect?.first.handleClearClick();
        this.selectedItem.price = 0;
        this.selectedItem.amount = 1;
        this.selectedItem.setDiscount = 0;
        this.selectedItem.packagingId = undefined;
        this.selectedItem.packagingQuantityUnit = null;
    }

    public onRemoveItemFromList(item: ShoppingItemDraft): void {
        this.itemList = this.itemList.filter((listItem) => listItem !== item);
        this.emitItemListChanges();
    }

    public onItemQuantityChanged(item: ShoppingItemDraft, control?: NgModel): void {
        this.trackControl(item, control);
        item.totalPrice = isValidNumber(item.amount, 6, 0) && isValidNumber(item.price, 6) ? roundMoney(item.amount * item.price) : null;
        this.emitItemListChanges();
    }

    public onItemPriceChanged(item: ShoppingItemDraft, control?: NgModel): void {
        this.onItemQuantityChanged(item, control);
    }

    public onItemDiscountChanged(item: ShoppingItemDraft, control?: NgModel): void {
        this.trackControl(item, control);
        this.emitItemListChanges();
    }

    private trackControl(item: ShoppingItemDraft, control?: NgModel): void {
        if (!control) return;
        const controls = this.controlsByItem.get(item) ?? new Set<NgModel>();
        controls.add(control);
        this.controlsByItem.set(item, controls);
    }

    public onPackagingChanged(item: ShoppingItemDraft, packaging: ItemPackagingDTO | null): void {
        if (!packaging) {
            item.packagingId = null;
            if (this.itemList.includes(item)) this.emitItemListChanges();
            return;
        }
        const from = item.packagingQuantityUnit;
        const to = packaging.quantityUnit ?? null;
        if (!isValidNumber(item.amount, 6, 0) || !isValidNumber(item.price, 6)) return;
        if (from && to && from !== to) {
            const factor = packagingQuantityConversion(from, to);
            if (factor != null) {
                const converted = convertPackagingPurchase({ quantity: item.amount, price: item.price, quantityUnit: from }, to);
                if (!converted) {
                    this.notificationService.push({
                        title: 'Error',
                        message: 'Cannot convert this rate with six-decimal precision without changing the rate or total. Keep the current unit.',
                    });
                    return;
                }
                item.amount = converted.quantity;
                item.price = converted.price;
            } else {
                this.notificationService.push({ title: 'Quantity basis changed', message: 'Check the quantity and unit price for the new unit.' });
            }
        } else if (from !== to && (from || to)) {
            // Catalog prices have no package basis; never reuse a per-package price as a per-kg rate.
            if (item === this.selectedItem) item.price = 0;
            else this.notificationService.push({ title: 'Quantity basis changed', message: 'Check the quantity and unit price for the new unit.' });
        }
        item.packagingId = packaging.id;
        item.packagingQuantityUnit = to;
        if (this.itemList.includes(item)) this.emitItemListChanges();
    }

    public onItemSelected(selected?: { id: number }): void {
        this.selectedItem.packagingId = undefined;
        this.selectedItem.packagingQuantityUnit = null;
        this.selectedItem.price = 0;
        if (!selected) {
            return;
        }
        const item = this.allItems.find((item) => item.id === selected.id);
        if (item && item.lastUnitPrice !== null && !item.lastPackagingQuantityUnit) {
            this.selectedItem.price = item.lastUnitPrice;
        }
    }

    public get valid(): boolean {
        return this.itemList.every((item) => this.isValidItem(item));
    }

    public get canAddItem(): boolean {
        return (
            isValidNumber(this.selectedItem.amount, 6, 0) &&
            isValidNumber(this.selectedItem.price, 6) &&
            isValidNumber(this.selectedItem.setDiscount ?? 0, 2, 0) &&
            Number.isFinite(this.selectedItem.amount * this.selectedItem.price) &&
            (this.newItemNumbers?.toArray().every((input) => input.valid) ?? true)
        );
    }

    private isValidItem(item: ShoppingItemDraft): item is ShoppingListItem {
        return (
            isValidNumber(item.amount, 6, 0) &&
            isValidNumber(item.price, 6) &&
            isValidNumber(item.totalPrice, 2) &&
            isValidNumber(item.setDiscount ?? 0, 2, 0) &&
            !Array.from(this.controlsByItem.get(item) ?? []).some((control) => control.invalid)
        );
    }

    private emitItemListChanges(): void {
        const items = this.itemList;
        if (!this.valid || !items.every((item): item is ShoppingListItem => this.isValidItem(item))) return;
        // Only a genuinely empty discount defaults to zero; malformed text stays invalid.
        items.forEach((item) => (item.setDiscount = item.setDiscount ?? 0));
        if (this.shouldOverrideTotalCostOnChange) {
            const totalCost = Number(items.reduce((acc, curr) => acc + curr.totalPrice - (curr.setDiscount ?? 0), 0).toFixed(2));
            this.totalCostChanged.emit(totalCost);
        }
        this.itemListChanged.emit(items);
    }
}
