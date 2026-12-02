import { ChangeDetectionStrategy, Component, EventEmitter, Input, OnInit, Output, QueryList, ViewChild, ViewChildren } from '@angular/core';
import { NgForm } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { NgSelectComponent } from '@ng-select/ng-select';
import * as Rx from 'rxjs';
import { finalize } from 'rxjs/operators';

import {
    AccountDTO,
    CategoryDTO,
    ContractorDTO,
    CreateEditTransferModelDTO,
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

export interface NewTransferObject {
    name: string;
    description?: string | null;
    amount: number;
    date: string;
    categoryId?: number;
    contractorId?: number | null;
    originAccountId?: number;
    targetAccountId?: number | null;
    items?: ShoppingListItem[];
    tagIds?: number[];
}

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

    public itemsInTransfer: ShoppingListItem[] = [];
    public originalItemsInTransfer: ShoppingListItem[] = [];

    public shouldDisplayShoppingList = false;
    public shouldOverrideTotalCostOnChange = true;

    @ViewChildren('categorySelect')
    private categorySelect?: QueryList<NgSelectComponent>;

    @ViewChildren('contractorSelect')
    private contractorSelect?: QueryList<NgSelectComponent>;

    @Input() public redirectAfterSave = true;
    @Input() public selectedTransferInputs!: Omit<NewTransferObject, 'amount'> & { amount: number | null };
    @Input() public initialData?: NewTransferObject;

    @Output() public saveSuccess = new EventEmitter<void>();
    @ViewChild(NgForm) private transferForm?: NgForm;
    @ViewChild(ItemShoppingListComponent) private shoppingList?: ItemShoppingListComponent;

    public constructor(
        private readonly route: ActivatedRoute,
        private readonly router: Router,
        private readonly navigator: NavigatorService,
        private readonly coinageData: CoinageDataService,
        private readonly notificationService: NotificationService,
        private readonly coinageLocalStorageService: CoinageStorageService,
    ) {}

    public ngOnInit(): void {
        this.showPage = false;
        this.clearInputData();
        this.route.params.subscribe((params) => {
            const id = parseInt(params['id']);
            if (id) {
                this.transferId = id;
                this.coinageData.getTransferDetails(id).then((transfer) => {
                    this.transferDTO = transfer;
                    this.itemsInTransfer = this.mapToTransferItems(transfer.items);
                    this.originalItemsInTransfer = JSON.parse(JSON.stringify(this.itemsInTransfer)); // Deep copy
                    this.shouldDisplayShoppingList = transfer.items.length > 0;
                    this.editMode = true;
                    this.shouldOverrideTotalCostOnChange = false;
                    console.log(transfer);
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
            } else if (this.initialData) {
                this.selectedTransferInputs = {
                    name: this.initialData.name || '',
                    amount: this.initialData.amount || 0,
                    date: this.initialData.date || this.todayInputFormat,
                    categoryId: this.initialData.categoryId,
                    contractorId: this.initialData.contractorId,
                    originAccountId: this.initialData.originAccountId ?? this.coinageLocalStorageService.getNumber('lastUsedAccountId'),
                    targetAccountId: this.initialData.targetAccountId,
                    tagIds: [...new Set(this.initialData.tagIds ?? [])],
                };
                if (this.initialData.items && this.initialData.items.length > 0) {
                    this.itemsInTransfer = [...this.initialData.items];
                    this.shouldDisplayShoppingList = true;
                }
            }
        });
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
        const amount = this.selectedTransferInputs.amount;
        if (!isValidNumber(amount, 2, 0)) {
            this.notificationService.error('Transfer amount must be zero or positive. Use an explicit refund for returns.');
            return;
        }
        if (this.transferForm?.invalid || !this.areItemsValid) {
            this.transferForm?.form.markAllAsTouched();
            this.notificationService.error('Correct invalid fields before saving.');
            return;
        }
        if (this.editMode && this.transferId) {
            // Use granular saving for existing transfers
            const itemChanges = this.calculateItemChanges();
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
            console.log('Granular save:', granularTransfer);
            this.coinageData.postGranularSaveTransfer(granularTransfer).subscribe((result) => {
                this.handleSaveResult(result, granularTransfer.categoryId, granularTransfer.name);
            });
        } else {
            // Use regular saving for new transfers
            const newTransfer = new CreateEditTransferModelDTO(
                this.transferId,
                this.selectedTransferInputs.name,
                amount,
                this.selectedTransferInputs.categoryId ?? 0,
                this.selectedTransferInputs.contractorId ?? null,
                this.selectedTransferInputs.originAccountId ?? 0,
                new Date(this.selectedTransferInputs.date),
                this.transferDTO?.receipt?.id ?? null,
                this.itemsInTransfer,
                this.selectedTransferInputs.targetAccountId ?? null,
                [...new Set(this.selectedTransferInputs.tagIds ?? [])],
            );
            console.log('Regular save:', newTransfer);
            this.coinageData.postCreateSaveTransfer(newTransfer).subscribe((result) => {
                this.handleSaveResult(result, newTransfer.categoryId, newTransfer.name);
            });
        }
        this.coinageLocalStorageService.setNumber('lastUsedAccountId', this.selectedTransferInputs.originAccountId);
    }

    private handleSaveResult(result: any, categoryId: number, name?: string): void {
        console.log(result);
        const cat = this.categories.find((c) => c.id === categoryId);
        if (result.error) {
            this.notificationService.error(`Error saving transfer:\n${result.error}`);
        }
        if (result.insertedId && cat) {
            this.saveSuccess.emit();
            this.notificationService.push({
                title: `Transfer ${this.editMode ? 'Saved' : 'Added'}`,
                message: name ?? this.categories.find((c) => c.id === categoryId)?.name ?? 'Saved Transfer',
                linkTo: CoinageRoutes.TransferDetailsPage.getUrl({ id: result.insertedId }),
            });
            this.clearInputData();
        }
        if (this.redirectAfterSave && result.insertedId) {
            this.navigator.goTo(CoinageRoutes.TransferDetailsPage.getUrl({ id: result.insertedId }));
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

    public get todayInputFormat(): string {
        const today = new Date().toLocaleDateString().split('.');
        return [today[2], today[1], today[0].padStart(2, '0')].join('-');
    }

    public clearInputData(): void {
        if (this.initialData && !this.editMode) {
            this.selectedTransferInputs = {
                name: this.initialData.name || '',
                amount: this.initialData.amount || 0,
                date: this.initialData.date || this.todayInputFormat,
                categoryId: this.initialData.categoryId,
                contractorId: this.initialData.contractorId,
                originAccountId: this.initialData.originAccountId ?? this.coinageLocalStorageService.getNumber('lastUsedAccountId'),
                targetAccountId: this.initialData.targetAccountId,
                tagIds: [...new Set(this.initialData.tagIds ?? [])],
            };
            if (this.initialData.items && this.initialData.items.length > 0) {
                this.itemsInTransfer = [...this.initialData.items];
                this.shouldDisplayShoppingList = true;
            } else {
                this.itemsInTransfer = [];
                this.shouldDisplayShoppingList = false;
            }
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
        return Number(this.itemsInTransfer.reduce((sum, item) => sum + item.totalPrice - (item.setDiscount ?? 0), 0).toFixed(2));
    }

    public get isTransferAmountValid(): boolean {
        return isValidNumber(this.selectedTransferInputs?.amount, 2, 0);
    }

    public get areItemsValid(): boolean {
        return (
            (this.shoppingList?.valid ?? true) &&
            this.itemsInTransfer.every(
                (item) =>
                    isValidNumber(item.amount, 6, 0) &&
                    isValidNumber(item.price, 6) &&
                    isValidNumber(item.totalPrice, 2) &&
                    isValidNumber(item.setDiscount ?? 0, 2, 0),
            )
        );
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

    private calculateItemChanges(): GranularTransferItemChanges {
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
        this.itemsInTransfer.forEach((item) => {
            if (item.transferItemId) {
                currentItemsMap.set(item.transferItemId, item);
            }
        });

        // Find added items (no transferItemId or transferItemId not in original)
        this.itemsInTransfer.forEach((item) => {
            if (!item.transferItemId || !originalItemsMap.has(item.transferItemId)) {
                addedItems.push(item);
            }
        });

        // Find edited items (transferItemId exists in both, but data changed)
        this.itemsInTransfer.forEach((item) => {
            if (item.transferItemId && originalItemsMap.has(item.transferItemId)) {
                const original = originalItemsMap.get(item.transferItemId)!;
                if (this.hasItemChanged(original, item)) {
                    editedItems.push(item);
                }
            }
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
