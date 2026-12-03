import { ChangeDetectionStrategy, Component, EventEmitter, Input, OnInit, Output, QueryList, ViewChildren } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import * as Rx from 'rxjs';
import { finalize } from 'rxjs/operators';

import {
    AccountDTO,
    CategoryDTO,
    ContractorDTO,
    CreateMultipleTransfersDTO,
    ExistingItem,
    ItemWithLastUsedPriceDTO,
    TransferDetailsDTO,
} from '@app/interfaces';

import { NavigatorService } from '../app-routing/navigator.service';
import { LinkedItemsDraft } from '../components/linked-items/linked-items-draft';
import { CoinageStorageService } from '../core/services/storage-service/coinage-storage.service';
import { StorageScope } from '../core/services/storage-service/storage-scope.enum';
import { transferSaveError } from '../create-edit-transfer/transfer-creation.service';
import { CoinageDataService } from '../services/coinage.data-service';
import { NotificationService } from '../services/notification.service';
import { SelectedTransferItemDetails } from './item-details-for-transfer/item-details-for-transfer.component';
import { NewTransferDetailsComponent, SelectedDetails } from './new-transfer-details/new-transfer-details.component';

export interface NewTransferObject {
    name: string;
    amount: number;
    transferDate: string;
    categoryId?: number;
    contractorId?: number | null;
    originAccountId?: number;
}

@Component({
    selector: 'app-create-multiple-transfers',
    templateUrl: './create-multiple-transfers.component.html',
    styleUrls: ['./create-multiple-transfers.component.scss'],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false,
})
export class CreateMultipleTransfersComponent implements OnInit {
    public static readonly SAVED_ITEMS = 'createTransfers.selectedItems';

    public showPage = true;

    public categories: CategoryDTO[] = [];
    public contractors: ContractorDTO[] = [];
    public accounts: AccountDTO[] = [];
    public allItems: ItemWithLastUsedPriceDTO[] = [];
    public transferDTO?: TransferDetailsDTO;
    public selectedDetails?: SelectedDetails;

    public itemsInTransfers: SelectedTransferItemDetails[] = [];
    public readonly linkedItems: LinkedItemsDraft;
    public saving = false;

    public shouldDisplayShoppingList = false;
    public shouldOverrideTotalCostOnChange = true;

    @ViewChildren('newTransferDetails')
    private newTransferDetailsComponent?: QueryList<NewTransferDetailsComponent>;

    @Input() public redirectAfterSave = true;

    @Output() public saveSuccess = new EventEmitter<number[]>();

    public constructor(
        private readonly route: ActivatedRoute,
        private readonly router: Router,
        private readonly navigator: NavigatorService,
        private readonly dataService: CoinageDataService,
        private readonly notificationService: NotificationService,
        private readonly storage: CoinageStorageService,
    ) {
        this.linkedItems = new LinkedItemsDraft(dataService);
        this.initInputData();
    }

    public ngOnInit(): void {
        this.showPage = false;
        Rx.zip([
            this.dataService.getCategoryList(),
            this.dataService.getContractorList(),
            this.dataService.getAllAvailableAccounts(),
            this.dataService.getAllItems(),
        ])
            .pipe(
                finalize(() => {
                    this.showPage = true;
                }),
            )
            .subscribe(([categories, contractors, accounts, items]) => {
                this.categories = categories;
                this.contractors = contractors;
                this.accounts = accounts;
                this.allItems = items;

                this.initInputData();
                this.refreshLinkedItems();
            });
    }

    public onCommonDetailsChanged(selected: SelectedDetails): void {
        this.selectedDetails = selected;
        this.refreshLinkedItems();
    }

    public onItemAdded(item: SelectedTransferItemDetails) {
        this.itemsInTransfers.push(item);
        this.itemsInTransfers = Object.assign([], this.itemsInTransfers);
        this.storage.setObject(CreateMultipleTransfersComponent.SAVED_ITEMS, this.itemsInTransfers, StorageScope.Session);
        this.refreshLinkedItems();
    }

    public onItemRemoved(item: SelectedTransferItemDetails) {
        const index = this.itemsInTransfers.indexOf(item);
        if (index > -1) {
            this.itemsInTransfers.splice(index, 1);
        }
        this.itemsInTransfers = Object.assign([], this.itemsInTransfers);
        this.storage.setObject(CreateMultipleTransfersComponent.SAVED_ITEMS, this.itemsInTransfers, StorageScope.Session);
        this.refreshLinkedItems();
    }

    private initInputData(): void {
        this.itemsInTransfers = this.storage.getObject(CreateMultipleTransfersComponent.SAVED_ITEMS, StorageScope.Session) ?? [];
    }

    private clearItemList(): void {
        this.itemsInTransfers = [];
        this.storage.setObject(CreateMultipleTransfersComponent.SAVED_ITEMS, [], StorageScope.Session);
        this.refreshLinkedItems();
    }

    private refreshLinkedItems(): void {
        const currency = this.accounts.find((account) => account.id === this.selectedDetails?.originAccountId)?.currency?.symbol;
        void this.linkedItems.refresh(
            this.itemsInTransfers.map((item) => ({
                row: item,
                itemId: item.id,
                quantity: item.amount,
                unitPrice: item.unitPrice,
            })),
            currency,
        );
    }

    public async onClickCreateTransfer(): Promise<void> {
        if (this.saving || !this.linkedItems.valid) return;
        if (!this.selectedDetails?.originAccountId) {
            this.newTransferDetailsComponent?.first.highlightAccountSelect();
            throw new Error('Select account!');
        }
        const dto: CreateMultipleTransfersDTO = {
            amount: 0,
            mainCategoryId: 1,
            contractorId: this.selectedDetails?.contractorId ?? null,
            originAccountId: this.selectedDetails?.originAccountId,
            receiptId: null,
            date: new Date(`${this.selectedDetails.transferDate} 12:00`),
            items: this.itemsInTransfers.map((item) =>
                Object.assign(new ExistingItem(item.id ?? 0, item.amount, item.unitPrice, item.totalPrice, item.setDiscount ?? 0), {
                    linkedItems: this.linkedItems.selections(item),
                }),
            ),
            tagIds: [...new Set(this.selectedDetails.tagIds ?? [])],
        };
        this.saving = true;
        try {
            const result = await this.dataService.postCreateAdvancedTransfers(dto);
            if (result.insertedIds) {
                this.notificationService.push({ title: 'Transfers Created', message: `Inserted IDs: ${result.insertedIds.join(', ')}` });
                this.clearItemList();
                this.saveSuccess.emit(result.insertedIds);
                this.navigator.goToDashboardPage();
            } else {
                this.notificationService.error(result.error ?? 'Could not create transfers.');
            }
        } catch (error) {
            this.notificationService.error(transferSaveError(error));
            this.linkedItems.retry();
        } finally {
            this.saving = false;
        }
    }

    public onClickClearItemList(): void {
        this.clearItemList();
    }

    public get transfersJsonData(): string {
        return JSON.stringify(
            this.itemsInTransfers.map((i) => {
                return {
                    id: i.id,
                    amount: i.amount,
                    totalPrice: i.totalPrice,
                    setDiscount: i.setDiscount,
                };
            }),
            null,
            2,
        );
    }

    public set transfersJsonData(value: string) {
        try {
        } catch (e) {}
    }
}
