import {
    ChangeDetectionStrategy,
    Component,
    EventEmitter,
    Input,
    OnChanges,
    OnDestroy,
    OnInit,
    Output,
    QueryList,
    SimpleChanges,
    ViewChild,
    ViewChildren,
} from '@angular/core';
import { NgModel } from '@angular/forms';
import { faTrash } from '@fortawesome/free-solid-svg-icons';
import { NgSelectComponent } from '@ng-select/ng-select';

import {
    convertPackagingPurchase,
    CreateEditItemDTO,
    ItemPackagingDTO,
    ItemWithLastUsedPriceDTO,
    linkedItemQuantity,
    measurementUnitLabel,
    packagingQuantityConversion,
    roundMoney,
    ShoppingListItem,
    TransferWithItemDetailsDTO,
} from '@app/interfaces';

import { LinkedItemsDraft } from '../../components/linked-items/linked-items-draft';
import { isValidNumber, NumberInputDirective } from '../../core/directives/number-input.directive';
import { CoinageDataService } from '../../services/coinage.data-service';
import { NotificationService } from '../../services/notification.service';
import { PurchaseDefaultsService, PurchasePriceSuggestion } from '../purchase-defaults.service';
import { isCompleteTransferItem, ShoppingItemDraft } from '../transfer-draft';

export type { ShoppingItemDraft } from '../transfer-draft';

@Component({
    selector: 'app-item-shopping-list',
    templateUrl: './item-shopping-list.component.html',
    styleUrls: ['./item-shopping-list.component.scss'],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false,
})
export class ItemShoppingListComponent implements OnInit, OnChanges, OnDestroy {
    public removeIcon = faTrash;
    public readonly unitLabel = measurementUnitLabel;
    public allItems: ItemWithLastUsedPriceDTO[] = [];
    public searchableItems: ItemWithLastUsedPriceDTO[] = this.allItems;
    public itemsLoading = true;
    public selectedSuggestion?: PurchasePriceSuggestion;

    @ViewChild('itemSelect') public set productPicker(select: NgSelectComponent | undefined) {
        if (select) queueMicrotask(() => select.focus());
    }

    @ViewChildren('itemSelect') private itemSelect?: QueryList<NgSelectComponent>;
    @ViewChildren('newItemNumber', { read: NumberInputDirective }) private newItemNumbers?: QueryList<NumberInputDirective>;
    private readonly controlsByItem = new WeakMap<ShoppingItemDraft, Set<NgModel>>();
    private readonly staleRates = new WeakSet<ShoppingItemDraft>();
    private purchases: TransferWithItemDetailsDTO[] = [];
    private variants?: ItemPackagingDTO[];
    private preserveSelectedPrice = false;
    private historyVersion = 0;

    @Input() public selectedCategoryId: number | null = null;
    @Input() public preselectedItems: ShoppingItemDraft[] = [];
    @Input() public currency?: string;
    @Input() public contractorId?: number | null;
    @Input() public linkedItems?: LinkedItemsDraft;
    @Input() public saving = false;

    @Output() public itemListChanged = new EventEmitter<ShoppingListItem[]>();

    public selectedItem: ShoppingItemDraft = { ...new ShoppingListItem(undefined, '', 1, 0, 0, 0, 0, null), price: null };
    public itemList: ShoppingItemDraft[] = [];

    public constructor(
        private readonly coinageDataService: CoinageDataService,
        private readonly notificationService: NotificationService,
        private readonly purchaseDefaults: PurchaseDefaultsService,
    ) {}

    public ngOnInit(): void {
        this.loadItems();
    }

    public ngOnChanges(changes?: SimpleChanges): void {
        if (!changes || changes['preselectedItems']) this.itemList = this.preselectedItems ?? [];
        if (changes?.['currency'] || changes?.['contractorId']) this.suggestSelectedPrice();
        this.filterItems();
    }

    public ngOnDestroy(): void {
        this.historyVersion++;
    }

    public loadItems(): void {
        this.coinageDataService
            .getAllItems()
            .then((items) => {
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
        Object.assign(shoppingItem, { confirmedLoose: this.selectedItem.confirmedLoose });
        this.itemList.push(shoppingItem);
        this.emitItemListChanges();
        this.itemSelect?.first.handleClearClick();
        this.onItemSelected();
    }

    public onRemoveItemFromList(item: ShoppingItemDraft): void {
        this.itemSelect?.first?.focus();
        this.detachChildren(item);
        this.itemList = this.itemList.filter((listItem) => listItem !== item);
        this.emitItemListChanges();
    }

    public onItemQuantityChanged(item: ShoppingItemDraft, control?: NgModel): void {
        if (item.parentTransferItemId != null) item.linkedQuantityFactor = null;
        if (item.transferItemId && isValidNumber(item.amount, 6, 0)) {
            for (const companion of this.itemList) {
                if (companion.parentTransferItemId !== item.transferItemId || companion.linkedQuantityFactor == null) continue;
                companion.amount = linkedItemQuantity(item.amount, companion.linkedQuantityFactor);
                companion.totalPrice = companion.price === null ? null : roundMoney(companion.amount * companion.price);
            }
        }
        this.updateLineTotal(item, control);
    }

    private updateLineTotal(item: ShoppingItemDraft, control?: NgModel): void {
        this.discardRetainedUnit(item);
        this.trackControl(item, control);
        item.totalPrice = isValidNumber(item.amount, 6, 0) && isValidNumber(item.price, 6) ? roundMoney(item.amount * item.price) : null;
        this.emitItemListChanges();
    }

    public onItemPriceChanged(item: ShoppingItemDraft, control?: NgModel): void {
        this.staleRates.delete(item);
        if (item.price !== null && item.price < 0) {
            this.clearLink(item);
            this.detachChildren(item);
        }
        this.updateLineTotal(item, control);
    }

    public unlinkCompanion(item: ShoppingItemDraft): void {
        this.clearLink(item);
        this.emitItemListChanges();
    }

    private clearLink(item: ShoppingItemDraft): void {
        if (item.parentTransferItemId == null) return;
        item.parentTransferItemId = null;
        item.linkedQuantityFactor = null;
    }

    private detachChildren(parent: ShoppingItemDraft): void {
        if (!parent.transferItemId) return;
        this.itemList.filter((item) => item.parentTransferItemId === parent.transferItemId).forEach((item) => this.clearLink(item));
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
        if (item.packagingId === (packaging?.id ?? null)) return;
        if (!packaging) {
            item.packagingId = null;
            item.confirmedLoose = false;
            if (item === this.selectedItem && !item.packagingQuantityUnit) this.suggestSelectedPrice();
            if (this.itemList.includes(item)) {
                this.clearLink(item);
                this.detachChildren(item);
                this.emitItemListChanges();
            }
            return;
        }
        const from = item.packagingQuantityUnit;
        const to = packaging.quantityUnit ?? null;
        if (from && to && (from === to || packagingQuantityConversion(from, to) != null)) {
            if (from !== to) {
                const converted = convertPackagingPurchase({ quantity: item.amount ?? 0, price: item.price ?? 0, quantityUnit: from }, to);
                if (!converted || !isValidNumber(converted.quantity, 6, 0)) {
                    this.notificationService.push({
                        title: 'Error',
                        message: 'Cannot convert this purchase with six-decimal precision without changing the quantity, rate or total.',
                    });
                    return;
                }
                if (item.amount !== null) item.amount = converted.quantity;
                if (item.price !== null) item.price = converted.price;
            }
            if (item === this.selectedItem && item.price !== null) {
                this.preserveSelectedPrice = true;
                if (this.selectedSuggestion) this.selectedSuggestion = { ...this.selectedSuggestion, price: item.price };
            }
        } else {
            // A different fixed package is a different price basis, even with no measurements.
            if (from !== to) item.amount = null;
            item.price = null;
            this.staleRates.delete(item);
            if (item === this.selectedItem) this.preserveSelectedPrice = false;
        }
        item.confirmedLoose = false;
        item.packagingId = packaging.id;
        item.packagingQuantityUnit = to;
        if (item === this.selectedItem) this.suggestSelectedPrice();
        else {
            this.clearLink(item);
            this.detachChildren(item);
            this.updateLineTotal(item);
        }
    }

    public onItemSelected(selected?: { id: number }): void {
        const version = ++this.historyVersion;
        this.purchases = [];
        this.variants = undefined;
        this.staleRates.delete(this.selectedItem);
        this.preserveSelectedPrice = false;
        this.selectedSuggestion = undefined;
        this.selectedItem.id = selected?.id;
        this.selectedItem.amount = 1;
        this.selectedItem.setDiscount = 0;
        this.selectedItem.packagingId = undefined;
        this.selectedItem.packagingQuantityUnit = null;
        this.selectedItem.confirmedLoose = false;
        this.selectedItem.price = null;
        if (selected) void this.loadPurchaseHistory(selected.id, version);
    }

    private async loadPurchaseHistory(id: number, version: number): Promise<void> {
        try {
            const item = await this.coinageDataService.getItemDetails(id);
            if (version !== this.historyVersion) return;
            this.purchases = this.purchaseDefaults.purchases(item.transfersWithItems);
            this.suggestSelectedPrice();
        } catch {
            // The editor can still take a manually entered rate.
        }
    }

    public onVariantsLoaded(variants: ItemPackagingDTO[]): void {
        this.variants = variants.filter((variant) => !variant.isArchived);
        this.suggestSelectedPrice();
    }

    private suggestSelectedPrice(): void {
        if (!this.variants || this.preserveSelectedPrice) return;
        const { packagingId, packagingQuantityUnit } = this.selectedItem;
        this.selectedSuggestion = this.purchaseDefaults.suggestPrice(this.purchases, this.variants, {
            packagingId: packagingId ?? null,
            quantityUnit: packagingQuantityUnit,
            currency: this.currency,
            contractorId: this.contractorId,
        });
        this.selectedItem.price = this.selectedSuggestion?.price ?? null;
    }

    public markEnteredRatesForReview(): void {
        if (this.preserveSelectedPrice && this.selectedItem.price !== null) this.staleRates.add(this.selectedItem);
        for (const item of this.itemList) {
            if (!item.transferItemId && item.price !== null) this.staleRates.add(item);
        }
    }

    public rateNeedsReview(item: ShoppingItemDraft): boolean {
        return this.staleRates.has(item);
    }

    public editSelectedPrice(price: number | null): void {
        this.discardRetainedUnit(this.selectedItem);
        this.selectedItem.price = price;
        this.preserveSelectedPrice = price !== null;
        this.selectedSuggestion = undefined;
        this.staleRates.delete(this.selectedItem);
    }

    public editSelectedQuantity(quantity: number | null): void {
        this.discardRetainedUnit(this.selectedItem);
        this.selectedItem.amount = quantity;
    }

    private discardRetainedUnit(item: ShoppingItemDraft): void {
        if (item.packagingId !== null || !item.packagingQuantityUnit) return;
        item.packagingQuantityUnit = null;
        item.confirmedLoose = false;
        if (item === this.selectedItem) {
            this.selectedSuggestion = undefined;
            this.preserveSelectedPrice = item.price !== null;
        }
    }

    public confirmPrice(item: ShoppingItemDraft): void {
        this.staleRates.delete(item);
        if (this.itemList.includes(item)) this.emitItemListChanges();
    }

    public needsLooseConfirmation(item: ShoppingItemDraft): boolean {
        return item.packagingId === null && (item.confirmedLoose === false || (!!item.packagingQuantityUnit && !item.confirmedLoose));
    }

    public confirmLoose(item: ShoppingItemDraft): void {
        item.confirmedLoose = true;
        if (this.itemList.includes(item)) this.emitItemListChanges();
    }

    public conversionPurchase(item: ShoppingItemDraft) {
        if (!item.packagingQuantityUnit) return undefined;
        return { quantity: item.amount ?? 0, price: item.price ?? 0, quantityUnit: item.packagingQuantityUnit };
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
            !this.needsLooseConfirmation(this.selectedItem) &&
            !this.rateNeedsReview(this.selectedItem) &&
            (this.newItemNumbers?.toArray().every((input) => input.valid) ?? true)
        );
    }

    private isValidItem(item: ShoppingItemDraft): item is ShoppingListItem {
        return (
            isCompleteTransferItem(item) &&
            !this.needsLooseConfirmation(item) &&
            !this.rateNeedsReview(item) &&
            !Array.from(this.controlsByItem.get(item) ?? []).some((control) => control.invalid)
        );
    }

    private emitItemListChanges(): void {
        const items = this.itemList;
        if (!this.valid || !items.every((item): item is ShoppingListItem => this.isValidItem(item))) return;
        // Only a genuinely empty discount defaults to zero; malformed text stays invalid.
        items.forEach((item) => (item.setDiscount = item.setDiscount ?? 0));
        this.itemListChanged.emit(items);
    }
}
