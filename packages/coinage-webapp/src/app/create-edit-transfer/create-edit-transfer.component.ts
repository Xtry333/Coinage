import { ChangeDetectionStrategy, Component, EventEmitter, Input, OnInit, Output, QueryList, ViewChild, ViewChildren } from '@angular/core';
import { NgForm } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { NgSelectComponent } from '@ng-select/ng-select';
import * as Rx from 'rxjs';
import { finalize } from 'rxjs/operators';

import {
    AccountDTO,
    CategoryDTO,
    ContractorDTO,
    GranularCreateEditTransferModelDTO,
    GranularTransferItemChanges,
    ShoppingListItem,
    TagDTO,
    TransferDetailsDTO,
    TransferItemDTO,
    effectiveTags,
} from '@app/interfaces';

import { CoinageRoutes } from '../app-routing/app-routes';
import { NavigatorService } from '../app-routing/navigator.service';
import { isValidNumber } from '../core/directives/number-input.directive';
import { CoinageStorageService } from '../core/services/storage-service/coinage-storage.service';
import { CoinageDataService } from '../services/coinage.data-service';
import { NotificationService } from '../services/notification.service';
import { ItemShoppingListComponent } from './item-shopping-list/item-shopping-list.component';
import { TransferCreationService, transferSaveError } from './transfer-creation.service';
import { isCompleteTransferItem, localDateInputValue, NewTransferObject, ShoppingItemDraft, transferItemsTotal } from './transfer-draft';

export type { NewTransferObject } from './transfer-draft';

@Component({
    selector: 'app-create-transfer',
    templateUrl: './create-edit-transfer.component.html',
    styleUrls: ['./create-edit-transfer.component.css'],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false,
})
export class CreateEditTransferComponent implements OnInit {
    public static FUEL_TEMPLATE = 'Paliwo x,xx PLN/L Miejsce';

    public showPage = true;
    public totalPayment = 0;
    public categories: CategoryDTO[] = [];
    public contractors: ContractorDTO[] = [];
    public accounts: AccountDTO[] = [];
    public availableTags: TagDTO[] = [];
    public editMode = false;
    public transferDTO?: TransferDetailsDTO;
    public transferId!: number;

    public itemsInTransfer: ShoppingItemDraft[] = [];
    public originalItemsInTransfer: ShoppingListItem[] = [];
    public saving = false;

    public shouldDisplayShoppingList = false;
    public shouldOverrideTotalCostOnChange = true;

    @ViewChildren('categorySelect')
    private categorySelect?: QueryList<NgSelectComponent>;

    @ViewChildren('contractorSelect')
    private contractorSelect?: QueryList<NgSelectComponent>;

    @Input() public redirectAfterSave = true;
    @Input() public embedded = false;
    @Input() public selectedTransferInputs!: Omit<NewTransferObject, 'items'>;
    @Input() public initialData?: NewTransferObject;

    @Output() public saveSuccess = new EventEmitter<number>();
    @ViewChild(NgForm) private transferForm?: NgForm;
    @ViewChild(ItemShoppingListComponent) private shoppingList?: ItemShoppingListComponent;

    public constructor(
        private readonly route: ActivatedRoute,
        private readonly navigator: NavigatorService,
        private readonly coinageData: CoinageDataService,
        private readonly notificationService: NotificationService,
        private readonly coinageLocalStorageService: CoinageStorageService,
        private readonly transferCreation: TransferCreationService,
    ) {}

    public ngOnInit(): void {
        this.showPage = false;
        this.clearInputData();
        if (!this.embedded && !this.initialData) {
            this.route.params.subscribe((params) => {
                const id = parseInt(params['id']);
                if (!id) return;
                this.transferId = id;
                this.coinageData.getTransferDetails(id).then((transfer) => {
                    this.transferDTO = transfer;
                    this.itemsInTransfer = this.mapToTransferItems(transfer.items);
                    this.originalItemsInTransfer = JSON.parse(JSON.stringify(this.itemsInTransfer)); // Deep copy
                    this.shouldDisplayShoppingList = transfer.items.length > 0;
                    this.editMode = true;
                    this.shouldOverrideTotalCostOnChange = false;
                    this.selectedTransferInputs = {
                        amount: transfer.amount,
                        categoryId: transfer.categoryId,
                        date: transfer.date.toISOString().slice(0, 10),
                        name: transfer.name,
                        description: transfer.description,
                        contractorId: transfer.contractorId ?? undefined,
                        originAccountId: transfer.originAccount.id,
                        targetAccountId: transfer.targetAccount.id,
                        tagIds: (transfer.tags ?? []).filter((tag) => tag.isDirect).map((tag) => tag.id),
                    };
                    this.includeTransferAccounts();
                });
            });
        }
        Rx.zip(this.coinageData.getCategoryList(), this.coinageData.getContractorList(), this.coinageData.getAllAvailableAccounts())
            .pipe(
                finalize(() => {
                    this.showPage = true;
                }),
            )
            .subscribe(([categories, contractors, accounts]) => {
                this.categories = categories;
                this.contractors = contractors;
                this.accounts = accounts;
                this.includeTransferAccounts();
            });
    }

    public onClickSaveTransfer(): void {
        if (this.saving) return;
        const amount = this.selectedTransferInputs.amount;
        if (!isValidNumber(amount, 2, 0) || this.hasNegativePurchaseSubtotal) {
            this.notificationService.error('Transfer amount must be zero or positive. Use an explicit refund for returns.');
            return;
        }
        const items = this.itemsInTransfer;
        if (this.transferForm?.invalid || !this.areItemsValid || !items.every(isCompleteTransferItem)) {
            this.transferForm?.form.markAllAsTouched();
            this.notificationService.error('Correct invalid fields before saving.');
            return;
        }
        this.saving = true;
        if (this.editMode && this.transferId) {
            // Use granular saving for existing transfers
            const itemChanges = this.calculateItemChanges(items);
            const granularTransfer = new GranularCreateEditTransferModelDTO(
                this.transferId,
                this.selectedTransferInputs.name,
                amount,
                this.selectedTransferInputs.categoryId ?? 0,
                this.selectedTransferInputs.contractorId ?? null,
                this.selectedTransferInputs.originAccountId ?? 0,
                new Date(this.selectedTransferInputs.date),
                this.transferDTO?.receipt?.id ?? null,
                itemChanges,
                this.selectedTransferInputs.targetAccountId ?? null,
                [...new Set(this.selectedTransferInputs.tagIds ?? [])],
                this.selectedTransferInputs.description ?? null,
            );
            this.coinageData
                .postGranularSaveTransfer(granularTransfer)
                .pipe(finalize(() => (this.saving = false)))
                .subscribe({
                    next: (result) => {
                        if (result.error) this.notificationService.error(result.error);
                        if (!result.insertedId) return;
                        this.notificationService.push({
                            title: 'Transfer Saved',
                            message: granularTransfer.name ?? 'Saved Transfer',
                            linkTo: CoinageRoutes.TransferDetailsPage.getUrl({ id: result.insertedId }),
                        });
                        this.handleSaveSuccess(result.insertedId);
                    },
                    error: (error) => this.notificationService.error(transferSaveError(error)),
                });
        } else {
            this.transferCreation
                .create(this.selectedTransferInputs, amount, items)
                .pipe(finalize(() => (this.saving = false)))
                .subscribe({
                    next: (id) => this.handleSaveSuccess(id),
                    error: (error) => this.notificationService.error(transferSaveError(error)),
                });
        }
    }

    private handleSaveSuccess(id: number): void {
        this.clearInputData();
        this.saveSuccess.emit(id);
        if (this.redirectAfterSave) {
            this.navigator.goTo(CoinageRoutes.TransferDetailsPage.getUrl({ id }));
        }
    }

    public onClickDeleteTransfer(): void {
        if (confirm('Are you sure you want to delete this transfer?')) {
            this.coinageData.deleteTransfer(this.transferId).subscribe((result) => {
                if (result) {
                    this.notificationService.push({
                        title: `Transfer Removed`,
                        message: `Transfer with ${this.selectedTransferInputs.name} has been deleted.`,
                    });
                    this.navigator.goTo(CoinageRoutes.DashboardPage.getUrl({}));
                }
            });
        }
    }

    public onClickCancelEdit(): void {
        this.navigator.goTo(CoinageRoutes.TransferDetailsPage.getUrl({ id: this.transferId }));
    }

    public async onAddNewCategory(name: string): Promise<CategoryDTO> {
        const response = await Rx.lastValueFrom(this.coinageData.postCreateCategory({ name }));
        if (response.insertedId) {
            this.notificationService.push({ title: `Category Created`, message: name });
        }
        return { id: response.insertedId ?? 0, name };
    }

    public async onAddNewContractor(name: string): Promise<ContractorDTO> {
        console.log(name);
        console.log(this);
        const response = await this.coinageData.postCreateContractor({ name });
        console.log(response);
        if (response === undefined) {
            return { id: 0, name: '' };
        }
        if (response.insertedId) {
            this.notificationService.push({ title: `Contractor Created`, message: name });
        }
        return { id: response.insertedId ?? 0, name };
    }

    public onChangeCategory(): void {
        if (this.selectedTransferInputs.categoryId === 1 && this.selectedTransferInputs.name === '') {
            this.selectedTransferInputs.name = CreateEditTransferComponent.FUEL_TEMPLATE;
        }
    }

    public changeOriginAccount(id: number | undefined): void {
        if (this.selectedTransferInputs.originAccountId === id) return;
        this.selectedTransferInputs.originAccountId = id;
        this.shoppingList?.markEnteredRatesForReview();
    }

    public changeContractor(id: number | null): void {
        if ((this.selectedTransferInputs.contractorId ?? null) === id) return;
        this.selectedTransferInputs.contractorId = id;
        this.shoppingList?.markEnteredRatesForReview();
    }

    public get todayInputFormat(): string {
        return localDateInputValue();
    }

    public clearInputData(): void {
        if (this.initialData && !this.editMode) {
            const { items, ...fields } = this.initialData;
            this.selectedTransferInputs = {
                ...fields,
                date: this.initialData.date || this.todayInputFormat,
                originAccountId: fields.originAccountId ?? (this.embedded ? undefined : this.coinageLocalStorageService.getNumber('lastUsedAccountId')),
                tagIds: [...new Set(this.initialData.tagIds ?? [])],
            };
            this.itemsInTransfer = items?.map((item) => ({ ...item, tags: (item.tags ?? []).map((tag) => ({ ...tag })) })) ?? [];
            this.shouldDisplayShoppingList = this.itemsInTransfer.length > 0;
            return;
        } else {
            this.selectedTransferInputs = {
                name: '',
                amount: 0,
                date: this.todayInputFormat,
                categoryId: this.selectedTransferInputs?.categoryId,
                contractorId: this.selectedTransferInputs?.contractorId,
                originAccountId: this.selectedTransferInputs?.originAccountId ?? this.coinageLocalStorageService.getNumber('lastUsedAccountId'),
                tagIds: [],
            };
            this.itemsInTransfer = [];
            this.shouldDisplayShoppingList = false;
        }
        this.categorySelect?.first.handleClearClick();
        this.contractorSelect?.first.handleClearClick();
    }

    public openShoppingList(): void {
        this.shouldDisplayShoppingList = true;
    }

    public onTotalCostChanged(cost: number): void {
        this.selectedTransferInputs.amount = cost;
    }

    private includeTransferAccounts(): void {
        if (!this.transferDTO) return;
        for (const account of [this.transferDTO.originAccount, this.transferDTO.targetAccount]) {
            if (account && !this.accounts.some((existing) => existing.id === account.id)) this.accounts.push(account);
        }
    }

    public get signedItemsTotal(): number {
        return transferItemsTotal(this.itemsInTransfer);
    }

    public get currency(): string | undefined {
        return this.accounts.find((account) => account.id === this.selectedTransferInputs.originAccountId)?.currency?.symbol;
    }

    public get isTransferAmountValid(): boolean {
        return isValidNumber(this.selectedTransferInputs?.amount, 2, 0) && !this.hasNegativePurchaseSubtotal;
    }

    private get hasNegativePurchaseSubtotal(): boolean {
        return this.embedded && !!this.initialData && this.signedItemsTotal < 0;
    }

    public get areItemsValid(): boolean {
        return (this.shoppingList?.valid ?? true) && this.itemsInTransfer.every(isCompleteTransferItem);
    }

    public onItemListChanged(items: ShoppingListItem[]): void {
        console.log(items);
        this.itemsInTransfer = items;
        if (this.itemsInTransfer.length === 0) {
            this.categorySelect?.first.handleClearClick();
        } else {
            if (this.selectedTransferInputs.categoryId == undefined && items[0].categoryId !== null) {
                this.selectedTransferInputs.categoryId = items[0].categoryId;
            }
        }
    }

    public get effectiveTags() {
        const directIds = new Set(this.selectedTransferInputs.tagIds ?? []);
        return effectiveTags(
            this.availableTags.filter((tag) => directIds.has(tag.id)),
            this.itemsInTransfer.map((item) => item.tags ?? []),
        );
    }

    public onItemAddedToList(item: ShoppingListItem): void {
        console.log(item);
        if (this.selectedTransferInputs.categoryId == undefined && item.categoryId !== null) {
            this.selectedTransferInputs.categoryId = item.categoryId;
        }
    }

    private mapToTransferItems(items: TransferItemDTO[]): ShoppingListItem[] {
        return items.map((item) => {
            return Object.assign(
                new ShoppingListItem(
                    item.id,
                    item.itemName,
                    item.amount,
                    item.unitPrice,
                    item.totalPrice,
                    item.setDiscount,
                    0,
                    item.transferItemId,
                    item.tags,
                    item.packagingId,
                ),
                { packagingQuantityUnit: item.packaging?.quantityUnit ?? null },
            );
        });
    }

    private calculateItemChanges(items: ShoppingListItem[]): GranularTransferItemChanges {
        const addedItems: ShoppingListItem[] = [];
        const editedItems: ShoppingListItem[] = [];
        const removedItemIds: number[] = [];

        // Create maps for efficient lookups
        const originalItemsMap = new Map<number | null, ShoppingListItem>();
        const currentItemsMap = new Map<number | null, ShoppingListItem>();

        // Map original items by their transferItemId
        this.originalItemsInTransfer.forEach((item) => {
            if (item.transferItemId) {
                originalItemsMap.set(item.transferItemId, item);
            }
        });

        // Map current items by their transferItemId
        items.forEach((item) => {
            if (item.transferItemId) {
                currentItemsMap.set(item.transferItemId, item);
            }
        });

        // Find added items (no transferItemId or transferItemId not in original)
        items.forEach((item) => {
            if (!item.transferItemId || !originalItemsMap.has(item.transferItemId)) {
                addedItems.push(item);
            }
        });

        // Find edited items (transferItemId exists in both, but data changed)
        items.forEach((item) => {
            const original = item.transferItemId ? originalItemsMap.get(item.transferItemId) : undefined;
            if (original && this.hasItemChanged(original, item)) editedItems.push(item);
        });

        // Find removed items (transferItemId in original but not in current)
        this.originalItemsInTransfer.forEach((item) => {
            if (item.transferItemId && !currentItemsMap.has(item.transferItemId)) {
                removedItemIds.push(item.transferItemId);
            }
        });

        return new GranularTransferItemChanges(addedItems, editedItems, removedItemIds);
    }

    private hasItemChanged(original: ShoppingListItem, current: ShoppingListItem): boolean {
        return (
            original.amount !== current.amount ||
            original.price !== current.price ||
            original.totalPrice !== current.totalPrice ||
            (original.setDiscount ?? 0) !== (current.setDiscount ?? 0) ||
            original.packagingId !== current.packagingId ||
            original.name !== current.name ||
            original.id !== current.id
        );
    }
}
