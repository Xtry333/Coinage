import { ChangeDetectionStrategy, Component, EventEmitter, Input, OnChanges, OnInit, Output, QueryList, ViewChildren } from '@angular/core';
import { faTrash } from '@fortawesome/free-solid-svg-icons';
import { NgSelectComponent } from '@ng-select/ng-select';

import {
    CreateEditItemDTO,
    ItemPackagingDTO,
    ItemWithLastUsedPriceDTO,
    ShoppingListItem,
    convertPackagingPurchase,
    measurementUnitLabel,
    packagingQuantityConversion,
    roundMoney,
} from '@app/interfaces';

import { CoinageDataService } from '../../services/coinage.data-service';
import { NotificationService } from '../../services/notification.service';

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

    @Input() public selectedCategoryId: number | null = null;
    @Input() public preselectedItems: ShoppingListItem[] = [];
    @Input() public shouldOverrideTotalCostOnChange: boolean = true;

    @Output() public itemListChanged = new EventEmitter<ShoppingListItem[]>();
    @Output() public totalCostChanged = new EventEmitter<number>();

    public selectedItem: ShoppingListItem = new ShoppingListItem(undefined, '', 1, 0, 0, 0, 0, null);
    public itemList: ShoppingListItem[] = [];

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
        console.log(this.selectedItem);
        const item = this.allItems.find((item) => item.id === this.selectedItem.id);
        const shoppingItem = new ShoppingListItem(
            item?.id,
            item?.name ?? this.selectedItem.name,
            this.selectedItem.amount,
            this.selectedItem.price,
            roundMoney(this.selectedItem.price * this.selectedItem.amount),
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

    public onRemoveItemFromList(item: ShoppingListItem): void {
        this.itemList = this.itemList.filter((listItem) => listItem !== item);
        this.emitItemListChanges();
    }

    public onItemQuantityChanged(item: ShoppingListItem): void {
        item.totalPrice = roundMoney(item.amount * item.price);
        this.emitItemListChanges();
    }

    public onItemPriceChanged(item: ShoppingListItem): void {
        item.totalPrice = roundMoney(item.amount * item.price);
        this.emitItemListChanges();
    }

    public onItemDiscountChanged(item: ShoppingListItem): void {
        item.setDiscount = item.setDiscount ?? 0;
        this.emitItemListChanges();
    }

    public onPackagingChanged(item: ShoppingListItem, packaging: ItemPackagingDTO | null): void {
        if (!packaging) {
            item.packagingId = null;
            if (this.itemList.includes(item)) this.itemListChanged.emit(this.itemList);
            return;
        }
        const from = item.packagingQuantityUnit;
        const to = packaging.quantityUnit ?? null;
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
        if (this.itemList.includes(item)) this.itemListChanged.emit(this.itemList);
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

    private emitItemListChanges(): void {
        if (this.shouldOverrideTotalCostOnChange) {
            const totalCost = Number(this.itemList.reduce((acc, curr) => acc + curr.totalPrice - (curr.setDiscount ?? 0), 0).toFixed(2));
            this.totalCostChanged.emit(totalCost);
        }
        this.itemListChanged.emit(this.itemList);
    }
}
