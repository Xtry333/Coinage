import { ChangeDetectionStrategy, Component, EventEmitter, Input, OnInit, Output, QueryList, ViewChildren } from '@angular/core';
import { faMagicWandSparkles, faTrash } from '@fortawesome/free-solid-svg-icons';
import { NgSelectComponent } from '@ng-select/ng-select';

import { ItemWithLastUsedPriceDTO, ShoppingListItem } from '@app/interfaces';

import { isValidNumber, NumberInputDirective } from '../../core/directives/number-input.directive';
import { CoinageStorageService } from '../../core/services/storage-service/coinage-storage.service';
import { CoinageDataService } from '../../services/coinage.data-service';
import { NotificationService } from '../../services/notification.service';

export interface SelectedTransferItemDetails {
    id: number | undefined;
    name: string;
    amount: number;
    categoryId: number;
    unitPrice: number;
    totalPrice: number;
    setDiscount: number | undefined;
}

type SelectedTransferItemDraft = Omit<SelectedTransferItemDetails, 'amount' | 'unitPrice' | 'totalPrice' | 'setDiscount'> & {
    amount: number | null;
    unitPrice: number | null;
    totalPrice: number | null;
    setDiscount: number | null | undefined;
};

@Component({
    selector: 'app-item-details-for-transfer',
    templateUrl: './item-details-for-transfer.component.html',
    styleUrls: ['./item-details-for-transfer.component.scss'],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false,
})
export class AddItemsToTransferComponent implements OnInit {
    public removeIcon = faTrash;
    public autoAdjustIcon = faMagicWandSparkles;
    public autoAdjustTitleText = 'This field automagically adjusts according to other fields. Click to move to last changed field.';

    public allItems: ItemWithLastUsedPriceDTO[] = [];

    public itemsLoading = true;

    @ViewChildren('itemSelect')
    private itemSelect?: QueryList<NgSelectComponent>;
    @ViewChildren(NumberInputDirective) private numberInputs?: QueryList<NumberInputDirective>;

    @Input() public selectedItems: ShoppingListItem[] = [];

    @Output() public itemListChanged = new EventEmitter<ShoppingListItem[]>();
    @Output() public itemAdded = new EventEmitter<SelectedTransferItemDetails>();

    public selectedItemDetails: SelectedTransferItemDraft;
    public itemList: ShoppingListItem[] = [];

    private dataChangedHistory: (keyof SelectedTransferItemDetails)[] = ['totalPrice', 'unitPrice', 'amount'];

    public constructor(
        private readonly dataService: CoinageDataService,
        private readonly notificationService: NotificationService,
        private readonly storage: CoinageStorageService,
    ) {
        this.selectedItemDetails = {
            id: undefined,
            amount: 1,
            name: '',
            categoryId: 0,
            unitPrice: 1,
            totalPrice: 1,
            setDiscount: 0,
        };
    }

    public ngOnInit(): void {
        this.loadItems();
    }

    public loadItems(): void {
        this.dataService
            .getAllItems()
            .then((items) => {
                this.allItems = items;
            })
            .finally(() => {
                this.itemsLoading = false;
            });
    }

    public clearFields(): void {
        this.selectedItemDetails = {
            id: undefined,
            amount: 1,
            name: '',
            categoryId: 0,
            unitPrice: 1,
            totalPrice: 1,
            setDiscount: 0,
        };
        this.itemSelect?.first.handleClearClick();
    }

    public get itemsLoaded(): boolean {
        return this.allItems.length > 0;
    }

    public onRemoveItemFromList(item: ShoppingListItem): void {
        this.itemList = this.itemList.filter((listItem) => listItem !== item);
    }

    public categorisedItemList: {
        name: string;
        items: ShoppingListItem[];
    }[] = []; //this.getShoppingListByCategories();

    public onItemSelected(selected: ShoppingListItem): void {
        if (selected !== undefined) {
            const item = this.allItems.find((item) => item.id === selected.id);
            if (item && item.lastUnitPrice !== null) {
                this.pushLastDataChangedHistory('unitPrice');
                this.selectedItemDetails.name = item.name;
                this.selectedItemDetails.categoryId = item.categoryId;
                this.selectedItemDetails.unitPrice = item.lastUnitPrice;
            }
        }
        this.onItemDetailsChanged();
    }

    public onAmountChanged(): void {
        this.pushLastDataChangedHistory('amount');
        this.onItemDetailsChanged();
    }

    public onUnitPriceChanged(): void {
        this.pushLastDataChangedHistory('unitPrice');
        this.onItemDetailsChanged();
    }

    public onTotalPriceChanged(): void {
        this.pushLastDataChangedHistory('totalPrice');
        this.onItemDetailsChanged();
    }

    public onItemDetailsChanged(): void {
        if (!this.valid) return;
        if (this.dataChangedHistory.length === 3) {
            if (this.dataChangedHistory[0] === 'amount') {
                this.autoAdjustAmount();
            } else if (this.dataChangedHistory[0] === 'unitPrice') {
                this.autoAdjustUnitPrice();
            } else if (this.dataChangedHistory[0] === 'totalPrice') {
                this.autoAdjustTotalPrice();
            }
        }
    }

    public get canAutoAdjustAmount(): boolean {
        return this.dataChangedHistory[0] === 'amount';
    }

    public get canAutoAdjustUnitPrice(): boolean {
        return this.dataChangedHistory[0] === 'unitPrice';
    }

    public get canAutoAdjustTotalPrice(): boolean {
        return this.dataChangedHistory[0] === 'totalPrice';
    }

    private pushLastDataChangedHistory(data: keyof SelectedTransferItemDetails) {
        const index = this.dataChangedHistory.findIndex((d) => d === data);
        if (index >= 0) {
            this.dataChangedHistory.splice(index, 1);
        }
        this.dataChangedHistory.push(data);
    }

    private autoAdjustAmount(): void {
        const { unitPrice, totalPrice } = this.selectedItemDetails;
        if (!isValidNumber(unitPrice, 2) || !isValidNumber(totalPrice, 2) || unitPrice === 0) return;
        const amount = totalPrice / unitPrice;
        if (amount >= 0) this.selectedItemDetails.amount = Number(amount.toFixed(3));
        else this.autoAdjustUnitPrice();
    }

    private autoAdjustUnitPrice(): void {
        const { amount, totalPrice } = this.selectedItemDetails;
        if (!isValidNumber(amount, 3, 0) || !isValidNumber(totalPrice, 2) || amount === 0) return;
        this.selectedItemDetails.unitPrice = Number((totalPrice / amount).toFixed(2));
    }

    private autoAdjustTotalPrice(): void {
        const { amount, unitPrice } = this.selectedItemDetails;
        if (!isValidNumber(amount, 3, 0) || !isValidNumber(unitPrice, 2)) return;
        this.selectedItemDetails.totalPrice = Number((unitPrice * amount).toFixed(2));
    }

    public onClickAddNewItemToList(): void {
        const { amount, unitPrice, totalPrice } = this.selectedItemDetails;
        if (!this.valid || !isValidNumber(amount, 3, 0) || !isValidNumber(unitPrice, 2) || !isValidNumber(totalPrice, 2)) return;
        const item = this.allItems.find((item) => item.id === this.selectedItemDetails.id);
        const shoppingItem = new ShoppingListItem(
            item?.id,
            item?.name ?? this.selectedItemDetails.name,
            amount,
            unitPrice,
            totalPrice,
            this.selectedItemDetails.setDiscount ?? 0,
            item?.categoryId ?? 0,
        );
        const selectedItemDetails: SelectedTransferItemDetails = {
            ...this.selectedItemDetails,
            amount,
            unitPrice,
            totalPrice,
            setDiscount: this.selectedItemDetails.setDiscount ?? 0,
        };
        this.itemAdded.emit(selectedItemDetails);
        this.itemList.push(shoppingItem);
        //this.categorisedItemList = this.getShoppingListByCategories();
        this.itemSelect?.first.handleClearClick();
        this.selectedItemDetails.unitPrice = 0;
        this.selectedItemDetails.totalPrice = 0;
        this.selectedItemDetails.amount = 1;
        this.selectedItemDetails.setDiscount = 0;
    }

    public get itemDetailsInfo(): string {
        const details = this.selectedItemDetails;
        if (details.totalPrice === null) return '';
        const setDiscountString = details.setDiscount ? ` - ${details.setDiscount}zł` : '';
        // This entry flow does not select a package, so it cannot infer a standardized contents price.
        return `${details.name}, ${details.amount} x ${details.unitPrice}zł${setDiscountString} => ${details.totalPrice - (details.setDiscount ?? 0)}zł`;
    }

    public get valid(): boolean {
        const item = this.selectedItemDetails;
        return (
            isValidNumber(item.amount, 3, 0) &&
            isValidNumber(item.unitPrice, 2) &&
            isValidNumber(item.totalPrice, 2) &&
            isValidNumber(item.setDiscount ?? 0, 2, 0) &&
            (this.numberInputs?.toArray().every((input) => input.valid) ?? true)
        );
    }
}
