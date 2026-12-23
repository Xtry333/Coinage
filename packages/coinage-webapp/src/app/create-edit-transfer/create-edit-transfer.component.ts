import { HttpErrorResponse } from '@angular/common/http';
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
    effectiveTags,
    GranularCreateEditTransferModelDTO,
    GranularTransferItemChanges,
    roundMoney,
    ShoppingListItem,
    TagDTO,
    TransferAmountMode,
    TransferDetailsDTO,
    TransferItemDTO,
} from '@app/interfaces';

import { CoinageRoutes } from '../app-routing/app-routes';
import { NavigatorService } from '../app-routing/navigator.service';
import { LinkedItemsDraft } from '../components/linked-items/linked-items-draft';
import { compareOptionNames } from '../core/compare-option-names';
import { isValidNumber } from '../core/directives/number-input.directive';
import { CoinageStorageService } from '../core/services/storage-service/coinage-storage.service';
import { CoinageDataService } from '../services/coinage.data-service';
import { NotificationService } from '../services/notification.service';
import { ItemShoppingListComponent } from './item-shopping-list/item-shopping-list.component';
import { TransferCreationService, transferSaveError } from './transfer-creation.service';
import { isCompleteTransferItem, localDateInputValue, NewTransferObject, ShoppingItemDraft, transferItemsTotal } from './transfer-draft';

export type { NewTransferObject } from './transfer-draft';

// The API resolves a null target to this account.
const CONTRACTOR_ACCOUNT_ID = 17;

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
    public readonly contractorTarget = 'contractor';
    public targetAccounts: { id: number | 'contractor'; name: string }[] = [];
    public availableTags: TagDTO[] = [];
    public editMode = false;
    public transferDTO?: TransferDetailsDTO;
    public transferId!: number;

    public itemsInTransfer: ShoppingItemDraft[] = [];
    public originalItemsInTransfer: ShoppingListItem[] = [];
    public saving = false;
    public saveError = '';
    public readonly linkedItems: LinkedItemsDraft;

    public shouldDisplayShoppingList = false;
    public shouldOverrideTotalCostOnChange = true;

    private availableContractors: ContractorDTO[] = [];

    @ViewChildren('categorySelect')
    private categorySelect?: QueryList<NgSelectComponent>;

    @ViewChildren('contractorSelect')
    private contractorSelect?: QueryList<NgSelectComponent>;

    @Input() public redirectAfterSave = true;
    @Input() public embedded = false;
    @Input() public selectedTransferInputs!: Omit<NewTransferObject, 'items'>;
    @Input() public initialData?: NewTransferObject;
    @Input() public duplicateOf?: TransferDetailsDTO;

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
    ) {
        this.linkedItems = new LinkedItemsDraft(coinageData);
    }

    public ngOnInit(): void {
        this.showPage = false;
        this.clearInputData();
        if (this.duplicateOf) {
            this.loadTransferIntoForm(this.duplicateOf);
        } else if (!this.embedded && !this.initialData) {
            this.route.params.subscribe((params) => {
                const id = parseInt(params['id']);
                if (!id) return;
                this.transferId = id;
                this.coinageData.getTransferDetails(id).then((transfer) => {
                    this.editMode = true;
                    this.loadTransferIntoForm(transfer);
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
                this.availableContractors = contractors;
                this.updateContractorOptions();
                const contractorId = this.selectedTransferInputs.contractorId;
                if (!this.editMode && contractorId != null && !contractors.some(({ id }) => id === contractorId)) {
                    this.selectedTransferInputs.contractorId = null;
                }
                this.accounts = accounts;
                this.includeTransferAccounts();
                this.refreshLinkedItems();
            });
    }

    private loadTransferIntoForm(transfer: TransferDetailsDTO): void {
        this.transferDTO = transfer;
        this.itemsInTransfer = this.mapToTransferItems(transfer.items);
        this.originalItemsInTransfer = JSON.parse(JSON.stringify(this.itemsInTransfer));
        this.shouldDisplayShoppingList = transfer.items.length > 0;
        this.shouldOverrideTotalCostOnChange = this.shouldDisplayShoppingList && transferItemsTotal(this.itemsInTransfer) === transfer.amount;
        this.selectedTransferInputs = {
            amount: transfer.amount,
            categoryId: transfer.categoryId,
            date: transfer.date.toISOString().slice(0, 10),
            name: transfer.name,
            description: transfer.description,
            contractorId: transfer.contractorId ?? undefined,
            originAccountId: transfer.originAccount.id,
            targetAccountId: transfer.targetAccount.id === CONTRACTOR_ACCOUNT_ID ? null : transfer.targetAccount.id || null,
            tagIds: (transfer.tags ?? []).filter((tag) => tag.isDirect && !(this.duplicateOf && tag.isArchived)).map((tag) => tag.id),
        };
        this.updateContractorOptions();
        this.includeTransferAccounts();
        this.refreshLinkedItems();
    }

    public onClickSaveTransfer(): void {
        if (this.saving) return;
        this.saveError = '';
        const amount = this.transferAmount;
        if (!isValidNumber(amount, 2, 0) || this.hasNegativePurchaseSubtotal) {
            this.reportSaveError('Transfer amount must be zero or positive. Use an explicit refund for returns.');
            return;
        }
        const items = this.itemsInTransfer;
        if (this.transferForm?.invalid || !this.areItemsValid || !items.every(isCompleteTransferItem)) {
            this.transferForm?.form.markAllAsTouched();
            this.reportSaveError('Correct invalid fields before saving.');
            return;
        }
        // A draft may include a cost without a catalog item to persist as a line.
        const amountMode: TransferAmountMode = this.autoUpdatesAmount && items.every((item) => item.id != null) ? 'items' : 'manual';
        this.saving = true;
        if (this.duplicateOf || (this.editMode && this.transferId)) {
            const itemChanges = this.calculateItemChanges(items);
            const granularTransfer = new GranularCreateEditTransferModelDTO(
                this.duplicateOf ? undefined : this.transferId,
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
            granularTransfer.amountMode = amountMode;
            const duplicateOf = this.duplicateOf;
            const response = duplicateOf
                ? this.coinageData.postDuplicateTransfer(duplicateOf.id, { ...granularTransfer, sourceEditedDate: duplicateOf.editedDate })
                : this.coinageData.postGranularSaveTransfer(granularTransfer);
            response.pipe(finalize(() => (this.saving = false))).subscribe({
                next: (result) => {
                    if (result.error) this.reportSaveError(result.error);
                    if (!result.insertedId) return;
                    this.handleSaveSuccess(result.insertedId);
                    this.notificationService.push({
                        title: duplicateOf ? 'Transfer Duplicated' : 'Transfer Saved',
                        message: granularTransfer.name ?? 'Saved Transfer',
                        linkTo: CoinageRoutes.TransferDetailsPage.getUrl({ id: result.insertedId }),
                    });
                },
                error: (error) => this.onSaveError(error),
            });
        } else {
            const reviewedItems = items.map((item) => this.withLinkedItems(item));
            this.transferCreation
                .create(this.selectedTransferInputs, amount, reviewedItems, amountMode)
                .pipe(finalize(() => (this.saving = false)))
                .subscribe({
                    next: (id) => this.handleSaveSuccess(id),
                    error: (error) => this.onSaveError(error),
                });
        }
    }

    private onSaveError(error: unknown): void {
        this.reportSaveError(transferSaveError(error));
        if (error instanceof HttpErrorResponse && error.status === 409) this.linkedItems.retry();
    }

    private reportSaveError(message: string): void {
        if (this.duplicateOf) this.saveError = message;
        else this.notificationService.error(message);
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
            this.availableContractors = [...this.availableContractors, { id: response.insertedId, name }];
            this.updateContractorOptions();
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
        this.refreshLinkedItems();
    }

    public changeContractor(id: number | null): void {
        if ((this.selectedTransferInputs.contractorId ?? null) === id) return;
        this.selectedTransferInputs.contractorId = id;
        this.updateTargetAccounts();
        this.shoppingList?.markEnteredRatesForReview();
    }

    public changeTargetAccount(id: number | 'contractor' | null): void {
        this.selectedTransferInputs.targetAccountId = id === this.contractorTarget ? null : id;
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
                targetAccountId: fields.targetAccountId === CONTRACTOR_ACCOUNT_ID ? null : (fields.targetAccountId ?? null),
                tagIds: [...new Set(this.initialData.tagIds ?? [])],
            };
            this.updateTargetAccounts();
            this.itemsInTransfer = items?.map((item) => ({ ...item, tags: (item.tags ?? []).map((tag) => ({ ...tag })) })) ?? [];
            this.shouldDisplayShoppingList = this.itemsInTransfer.length > 0;
            this.shouldOverrideTotalCostOnChange &&= fields.amount == null || fields.amount === transferItemsTotal(this.itemsInTransfer);
            this.refreshLinkedItems();
            return;
        } else {
            this.selectedTransferInputs = {
                name: '',
                amount: 0,
                date: this.todayInputFormat,
                categoryId: this.selectedTransferInputs?.categoryId,
                contractorId: this.selectedTransferInputs?.contractorId,
                originAccountId: this.selectedTransferInputs?.originAccountId ?? this.coinageLocalStorageService.getNumber('lastUsedAccountId'),
                targetAccountId: null,
                tagIds: [],
            };
            this.itemsInTransfer = [];
            this.shouldDisplayShoppingList = false;
        }
        this.categorySelect?.first.handleClearClick();
        this.contractorSelect?.first.handleClearClick();
        this.updateTargetAccounts();
        this.refreshLinkedItems();
    }

    public openShoppingList(): void {
        this.shouldDisplayShoppingList = true;
    }

    public changeAutoUpdateAmount(enabled: boolean): void {
        this.selectedTransferInputs.amount = this.transferAmount;
        this.shouldOverrideTotalCostOnChange = enabled;
    }

    private updateContractorOptions(): void {
        const options = [...this.availableContractors];
        const historical = this.editMode ? this.transferDTO : undefined;
        if (historical?.contractorId != null && historical.contractor && !options.some(({ id }) => id === historical.contractorId)) {
            options.push({ id: historical.contractorId, name: historical.contractor });
        }
        this.contractors = options.sort(compareOptionNames);
    }

    private includeTransferAccounts(): void {
        const accounts = [...this.accounts];
        for (const account of [this.transferDTO?.originAccount, this.transferDTO?.targetAccount]) {
            if (account && !accounts.some((existing) => existing.id === account.id)) accounts.push(account);
        }
        this.accounts = accounts.sort(compareOptionNames);
        this.updateTargetAccounts();
    }

    private updateTargetAccounts(): void {
        const contractorId = this.selectedTransferInputs.contractorId;
        const contractorName =
            this.contractors.find(({ id }) => id === contractorId)?.name ??
            (this.transferDTO?.contractorId === contractorId ? this.transferDTO?.contractor : undefined);
        this.targetAccounts = [
            { id: this.contractorTarget, name: contractorName ? `${contractorName} [Contractor]` : 'Contractor' },
            ...this.accounts.filter(({ id }) => id !== CONTRACTOR_ACCOUNT_ID),
        ];
    }

    public get signedItemsTotal(): number {
        return roundMoney(transferItemsTotal(this.itemsInTransfer) + this.linkedItems.total());
    }

    private get autoUpdatesAmount(): boolean {
        return this.shouldDisplayShoppingList && this.shouldOverrideTotalCostOnChange;
    }

    public get transferAmount(): number | null {
        return this.autoUpdatesAmount ? this.signedItemsTotal : (this.selectedTransferInputs?.amount ?? null);
    }

    public set transferAmount(amount: number | null) {
        this.shouldOverrideTotalCostOnChange = false;
        this.selectedTransferInputs.amount = amount;
    }

    public accountLabel(id: number | null | undefined): string {
        const account = this.accounts.find((a) => a.id === id);
        return account ? [account.name, account.currency?.symbol].join(' ') : '—';
    }

    public get currency(): string | undefined {
        return this.accounts.find((account) => account.id === this.selectedTransferInputs.originAccountId)?.currency?.symbol;
    }

    public get isTransferAmountValid(): boolean {
        return isValidNumber(this.transferAmount, 2, 0) && !this.hasNegativePurchaseSubtotal;
    }

    private get hasNegativePurchaseSubtotal(): boolean {
        return this.embedded && !!this.initialData && this.signedItemsTotal < 0;
    }

    public get areItemsValid(): boolean {
        return this.linkedItems.valid && (this.shoppingList?.valid ?? true) && this.itemsInTransfer.every(isCompleteTransferItem);
    }

    public onItemListChanged(items: ShoppingListItem[]): void {
        this.itemsInTransfer = items;
        this.refreshLinkedItems();
        if (this.itemsInTransfer.length === 0) {
            this.shouldOverrideTotalCostOnChange = false;
            if (!this.duplicateOf) this.categorySelect?.first.handleClearClick();
        } else {
            if (this.selectedTransferInputs.categoryId == undefined && items[0].categoryId !== null) {
                this.selectedTransferInputs.categoryId = items[0].categoryId;
            }
        }
    }

    private refreshLinkedItems(): void {
        void this.linkedItems.refresh(
            this.itemsInTransfer
                .filter((item) => !item.transferItemId)
                .map((item) => ({
                    row: item,
                    itemId: item.id,
                    packagingId: item.packagingId,
                    quantityUnit: item.packagingQuantityUnit,
                    quantity: item.amount,
                    unitPrice: item.price,
                    initialSelections: item.linkedItems,
                })),
            this.currency,
        );
    }

    private withLinkedItems(item: ShoppingListItem): ShoppingListItem {
        return { ...item, linkedItems: this.linkedItems.selections(item) };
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
                {
                    packagingQuantityUnit: item.packaging?.quantityUnit ?? null,
                    parentTransferItemId: item.parentTransferItemId,
                    linkedQuantityFactor: item.linkedQuantityFactor,
                },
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
                addedItems.push(this.withLinkedItems(item));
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
            original.parentTransferItemId !== current.parentTransferItemId ||
            original.linkedQuantityFactor !== current.linkedQuantityFactor ||
            original.name !== current.name ||
            original.id !== current.id
        );
    }
}
