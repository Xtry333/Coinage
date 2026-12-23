import { formatDate } from '@angular/common';
import { ChangeDetectionStrategy, Component, EventEmitter, inject, Input, LOCALE_ID, OnChanges, OnInit, Output, QueryList, ViewChildren } from '@angular/core';
import { faEdit, faFlagCheckered, faReceipt, faTrash, IconDefinition } from '@fortawesome/free-solid-svg-icons';
import * as Rx from 'rxjs';

import { TransferDTO, TransferType, TransferTypeEnum } from '@app/interfaces';

import { CoinageRoutes } from '../app-routing/app-routes';
import { AppliedFilter } from '../components/applied-filters/applied-filters.component';
import { MoneyAmountComponentData } from '../components/money-amount/money-amount.component';
import { CoinageStorageService } from '../core/services/storage-service/coinage-storage.service';
import { CoinageDataService } from '../services/coinage.data-service';
import {
    FilterOption,
    FilterType,
    OnDateRangeFilterEvent,
    OnFilterEvent,
    OnMultiCheckboxFilterEvent,
    OnNumericRangeFilterEvent,
    OnTextBoxFilterEvent,
    PopupSide,
    TableFilterComponent,
} from './table-filter/table-filter.component';

import { groupTransfers, TransferGroup, TransferGrouping } from './transfer-groups';

export enum TableColumn {
    Category = 'Category',
    Name = 'Name',
    Tags = 'Tags',
    Account = 'Account',
    Amount = 'Amount',
    Contractor = 'Contractor',
    Date = 'Date',
}

export const TableColumnsFilterTypes: Record<TableColumn, FilterType> & { [key: string]: FilterType } = {
    Category: FilterType.MultiCheckbox,
    Name: FilterType.TextBox,
    Tags: FilterType.MultiCheckbox,
    Contractor: FilterType.MultiCheckbox,
    Account: FilterType.MultiCheckbox,
    Amount: FilterType.NumericRange,
    Date: FilterType.DateRange,
};

export type OptionsForCheckboxFilters = {
    categories: FilterOption[];
    contractors: FilterOption[];
    accounts: FilterOption[];
    tags: FilterOption[];
};

export interface TableFilterFields {
    categoryIds?: number[];
    contractorIds?: number[];
    accountIds?: number[];
    tagIds?: number[];
    excludedTagIds?: number[];
    category?: string;
    name?: string;
    contractor?: string;
    account?: string;
    amountFrom?: number;
    amountTo?: number;
    dateFrom?: Date;
    dateTo?: Date;
    showPlanned?: boolean;
    showFlagged?: boolean;
    [key: string]: Date | string | boolean | number | number[] | undefined;
}

export function migrateCachedTransferFilters(filters: TableFilterFields): TableFilterFields {
    // Older clients cached the name filter under the former transfer description field.
    const { description, ...currentFilters } = filters;
    if (currentFilters.name === undefined && typeof description === 'string') {
        currentFilters.name = description;
    }
    return currentFilters;
}

export type UiTransfer = TransferDTO & { typeSymbol: string; isTodayMarkerRow?: boolean };

export type UiTableRow = UiTransfer | { isTodayMarkerRow: boolean };

@Component({
    selector: 'app-transfers-table[transfers]',
    templateUrl: './transfers-table.component.html',
    styleUrls: ['./transfers-table.component.scss'],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false,
})
export class TransfersTableComponent implements OnInit, OnChanges {
    public static readonly EMPTY_CONTRACTOR = '−';
    public static readonly EMPTY_NAME = '−';

    public readonly EMPTY_NAME = TransfersTableComponent.EMPTY_NAME;
    public readonly EMPTY_CONTRACTOR = TransfersTableComponent.EMPTY_CONTRACTOR;
    public readonly FilterType = FilterType;
    public readonly PopupSide = PopupSide;
    public readonly TableColumn = TableColumn;
    public readonly CoinageRoutes = CoinageRoutes;

    public receiptIcon: IconDefinition = faReceipt;
    public flagIcon: IconDefinition = faFlagCheckered;
    public editIcon: IconDefinition = faEdit;
    public trashIcon: IconDefinition = faTrash;

    public filter: TableFilterFields = {};
    public outcomesSum = 0;
    public outcomesCount = 0;
    public incomesSum = 0;
    public incomesCount = 0;
    public includesInternalTransfers = false;

    public selectedTransferIds = new Set<number>();
    public isBulkEditModalOpen = false;
    public isBulkEditMode = false;

    private readonly BULK_EDIT_MODE_CACHE_KEY = 'transfers.table.bulkEditMode';
    public readonly Array = Array;

    @Input() public grouping: TransferGrouping = 'combined';
    public groups: TransferGroup<UiTransfer>[] = [];
    public collapsed = new Set<string>();
    private readonly locale = inject(LOCALE_ID);

    public togglePeriod(key: string): void {
        if (this.collapsed.has(key)) this.collapsed.delete(key);
        else this.collapsed.add(key);
    }

    public transfersForTable: UiTransfer[] = [];
    public optionsForCheckboxFilters: OptionsForCheckboxFilters = {
        categories: [],
        accounts: [],
        contractors: [],
        tags: [],
    };

    public currentPage = 1;

    @Input() public header?: string;
    @Input() public transfers?: TransferDTO[];
    @Input() public showFilters?: boolean = false;
    @Input() public showSummary?: boolean = true;
    @Input() public showReceiptIcon?: boolean = true;
    @Input() public showTodayMarker?: boolean = true;
    @Input() public filterCachePath?: string;
    @Input() public lastPageNumber?: number;
    @Input() public enableBulkActions?: boolean = false;

    @Output() public tableFilter = new EventEmitter<TableFilterFields>();

    @ViewChildren(TableFilterComponent) private columnFilters?: QueryList<TableFilterComponent>;

    public constructor(
        private readonly dataService: CoinageDataService,
        private readonly localStorage: CoinageStorageService,
    ) {}

    public ngOnInit(): void {
        // Restore bulk edit mode state from local storage
        const savedBulkEditMode = this.localStorage.getBoolean(this.BULK_EDIT_MODE_CACHE_KEY);
        if (savedBulkEditMode !== undefined) {
            this.isBulkEditMode = savedBulkEditMode;
        }

        if (this.showFilters) {
            if (this.filterCachePath) {
                const cachedFilters = this.localStorage.getObject<TableFilterFields>(this.filterCachePath);
                if (cachedFilters) {
                    this.filter = migrateCachedTransferFilters(cachedFilters);
                }
            }
            Rx.zip(
                this.dataService.getCategoryList(),
                this.dataService.getContractorList(true),
                this.dataService.getAllAvailableAccounts(),
                this.dataService.getTags(true),
            ).subscribe(([categories, contractors, accounts, tags]) => {
                this.optionsForCheckboxFilters.categories = categories.map((c) =>
                    TableFilterComponent.mapToFilterOptions(c.id, c.name, this.filter.categoryIds),
                );
                this.optionsForCheckboxFilters.contractors = contractors.map((c) =>
                    TableFilterComponent.mapToFilterOptions(c.id, c.name, this.filter.contractorIds),
                );
                this.optionsForCheckboxFilters.accounts = accounts
                    .map((a) => TableFilterComponent.mapToFilterOptions(a.id, a.name, this.filter.accountIds))
                    .sort((a, b) => a.uiText.localeCompare(b.uiText));
                this.optionsForCheckboxFilters.tags = tags.map((tag) =>
                    TableFilterComponent.mapToFilterOptions(tag.id, tag.name, this.filter.tagIds, this.filter.excludedTagIds),
                );
            });
        }

        this.doFiltering();
    }

    public ngOnChanges(): void {
        if (this.selectedTransferIds.size) {
            const visibleIds = new Set(this.transfers?.map((row) => row.id));
            for (const id of this.selectedTransferIds) {
                if (!visibleIds.has(id)) this.selectedTransferIds.delete(id);
            }
        }
        this.doFiltering();
    }

    public transferIdTracker(_index: number, item: TransferDTO): string {
        return item.id.toString();
    }

    public onPerformFilter(event: OnFilterEvent) {
        if (this.checkFilterEventColumnName<OnTextBoxFilterEvent>(event, TableColumn.Name)) {
            this.filter.name = event.value;
        } else if (this.checkFilterEventColumnName<OnMultiCheckboxFilterEvent>(event, TableColumn.Category)) {
            this.filter.categoryIds = event.selectedIds;
        } else if (this.checkFilterEventColumnName<OnMultiCheckboxFilterEvent>(event, TableColumn.Contractor)) {
            this.filter.contractorIds = event.selectedIds;
        } else if (this.checkFilterEventColumnName<OnMultiCheckboxFilterEvent>(event, TableColumn.Account)) {
            this.filter.accountIds = event.selectedIds;
        } else if (this.checkFilterEventColumnName<OnMultiCheckboxFilterEvent>(event, TableColumn.Tags)) {
            this.filter.tagIds = [...new Set(event.selectedIds)];
            if (event.excludedIds?.length) {
                this.filter.excludedTagIds = [...new Set(event.excludedIds)];
            } else {
                delete this.filter.excludedTagIds;
            }
        } else if (this.checkFilterEventColumnName<OnNumericRangeFilterEvent>(event, TableColumn.Amount)) {
            this.filter.amountFrom = event.range.from;
            this.filter.amountTo = event.range.to;
        } else if (this.checkFilterEventColumnName<OnDateRangeFilterEvent>(event, TableColumn.Date)) {
            this.filter.dateFrom = event.range.from ? new Date(event.range.from) : undefined;
            this.filter.dateTo = event.range.to ? new Date(event.range.to) : undefined;
        } else {
            throw new Error(`Expected ${TableColumnsFilterTypes[event.name]} for ${event.name} column but received ${event.filterType} OnFilterEvent. `);
        }

        if (this.filterCachePath) {
            this.localStorage.setObject(this.filterCachePath, this.filter);
        }
        this.currentPage = 1;
        this.tableFilter.emit(this.filter);
        this.doFiltering();
    }

    private checkFilterEventColumnName<T extends OnFilterEvent>(event: OnFilterEvent, tableColumn: TableColumn): event is T & boolean {
        return event.filterType === TableColumnsFilterTypes[tableColumn] && event.name === tableColumn;
    }

    public isDisplayed(row: TransferDTO): boolean {
        return (
            (this.filter.category === undefined || this.caseInsensitiveIncludes(row.categoryName, this.filter.category)) &&
            (this.filter.name === undefined || this.caseInsensitiveIncludes(row.name, this.filter.name)) &&
            (this.filter.account === undefined || this.caseInsensitiveIncludes(row.originAccountName, this.filter.account)) &&
            (this.filter.contractor === undefined ||
                this.caseInsensitiveIncludes(row.contractorName ?? TransfersTableComponent.EMPTY_CONTRACTOR, this.filter.contractor)) &&
            (this.filter.showPlanned || new Date(row.date) < new Date())
        );
    }

    public doFiltering(): void {
        this.outcomesSum = 0;
        this.outcomesCount = 0;
        this.incomesSum = 0;
        this.incomesCount = 0;
        this.includesInternalTransfers = false;
        this.transfersForTable = (this.transfers ?? []).map((t) => {
            if (t.type === 'OUTCOME') {
                this.outcomesSum += t.amount;
                this.outcomesCount++;
            } else {
                this.includesInternalTransfers ||= t.type === TransferTypeEnum.INTERNAL;
                this.incomesSum += t.amount;
                this.incomesCount++;
            }
            return {
                ...t,
                typeSymbol: TransferType[t.type].symbol,
            };
        });
        if (this.showFilters) {
            if (this.showTodayMarker && this.filter.showPlanned) {
                this.placeTodayMarkerRow();
            }
        } else {
            if (this.showTodayMarker) {
                this.placeTodayMarkerRow();
            }
        }
        this.groups = groupTransfers(this.transfersForTable, this.grouping, this.locale);
    }

    public onPageChanged(page: number) {
        console.log(page);
    }

    private placeTodayMarkerRow(): void {
        if (!this.transfersForTable.length) return;
        const todayTransfersIndex = this.transfersForTable.findIndex((t) => t.date.getTime() <= new Date().getTime());
        if (todayTransfersIndex != -1) {
            this.transfersForTable.splice(todayTransfersIndex, 0, this.dummyTransfer);
        } else {
            this.transfersForTable.push(this.dummyTransfer);
        }
    }

    private caseInsensitiveIncludes(a: string, b: string) {
        return a.toLocaleLowerCase().includes(b.toLocaleLowerCase());
    }

    public get isHeaderDisplayed(): boolean {
        return this.header !== undefined;
    }

    public get noRowsFound(): boolean {
        return this.transfersForTable.length === 0;
    }

    public get noRows(): boolean {
        return this.transfers?.length === 0;
    }

    public showAllChecked(value: boolean) {
        this.filter.showPlanned = value;
        if (this.filterCachePath) {
            this.localStorage.setObject(this.filterCachePath, this.filter);
        }
        this.tableFilter.emit(this.filter);
        this.doFiltering();
    }

    public showFlaggedChecked(value: boolean) {
        this.filter.showFlagged = value;
        if (this.filterCachePath) {
            this.localStorage.setObject(this.filterCachePath, this.filter);
        }
        this.tableFilter.emit(this.filter);
        this.doFiltering();
    }

    public get isAnyFilterApplied(): boolean {
        return this.appliedFilters.length > 0;
    }

    public get appliedFilters(): AppliedFilter[] {
        const filters: AppliedFilter[] = [];
        const addTextFilter = (key: string, label: string, value?: string) => {
            if (value?.trim()) {
                filters.push({ key, label, value });
            }
        };
        const selectedNames = (ids: number[] | undefined, options: FilterOption[], fallback?: string) =>
            ids?.length ? ids.map((id) => options.find((option) => option.id === id)?.uiText ?? `#${id}`).join(', ') : fallback;

        addTextFilter('categoryIds', 'Category', selectedNames(this.filter.categoryIds, this.optionsForCheckboxFilters.categories, this.filter.category));
        addTextFilter('name', 'Name', this.filter.name);
        addTextFilter('tagIds', 'Tags (any)', selectedNames(this.filter.tagIds, this.optionsForCheckboxFilters.tags));
        addTextFilter('excludedTagIds', 'Tags (none)', selectedNames(this.filter.excludedTagIds, this.optionsForCheckboxFilters.tags));
        addTextFilter('accountIds', 'Origin Account', selectedNames(this.filter.accountIds, this.optionsForCheckboxFilters.accounts, this.filter.account));
        if (this.filter.amountFrom !== undefined && this.filter.amountTo !== undefined) {
            filters.push({ key: 'amount', label: 'Amount', value: `${this.filter.amountFrom} – ${this.filter.amountTo}` });
        }
        addTextFilter(
            'contractorIds',
            'Contractor',
            selectedNames(this.filter.contractorIds, this.optionsForCheckboxFilters.contractors, this.filter.contractor),
        );
        if (this.filter.dateFrom !== undefined && this.filter.dateTo !== undefined) {
            filters.push({
                key: 'date',
                label: 'Date',
                value: `${formatDate(this.filter.dateFrom, 'mediumDate', 'en-US')} – ${formatDate(this.filter.dateTo, 'mediumDate', 'en-US')}`,
            });
        }
        if (this.filter.showPlanned) {
            filters.push({ key: 'showPlanned', label: 'Show planned transfers' });
        }
        if (this.filter.showFlagged) {
            filters.push({ key: 'showFlagged', label: 'Only flagged transfers' });
        }
        return filters;
    }

    public removeFilter(key: string): void {
        const groups: Record<string, { fields: string[]; column?: TableColumn; options?: FilterOption[] }> = {
            categoryIds: { fields: ['categoryIds', 'category'], column: TableColumn.Category, options: this.optionsForCheckboxFilters.categories },
            name: { fields: ['name'], column: TableColumn.Name },
            tagIds: { fields: ['tagIds'], column: TableColumn.Tags, options: this.optionsForCheckboxFilters.tags },
            excludedTagIds: { fields: ['excludedTagIds'], column: TableColumn.Tags, options: this.optionsForCheckboxFilters.tags },
            accountIds: { fields: ['accountIds', 'account'], column: TableColumn.Account, options: this.optionsForCheckboxFilters.accounts },
            amount: { fields: ['amountFrom', 'amountTo'], column: TableColumn.Amount },
            contractorIds: { fields: ['contractorIds', 'contractor'], column: TableColumn.Contractor, options: this.optionsForCheckboxFilters.contractors },
            date: { fields: ['dateFrom', 'dateTo'], column: TableColumn.Date },
            showPlanned: { fields: ['showPlanned'] },
            showFlagged: { fields: ['showFlagged'] },
        };
        const group = groups[key];
        if (!group) {
            return;
        }
        group.fields.forEach((field) => delete this.filter[field]);
        this.columnFilters?.find((columnFilter) => columnFilter.filterName === group.column)?.reset();
        group.options?.forEach((option) => {
            // Included and excluded tags share a control but can be removed independently.
            option.isSelected = group.column === TableColumn.Tags && (this.filter.tagIds?.includes(option.id) ?? false);
            option.isExcluded = group.column === TableColumn.Tags && (this.filter.excludedTagIds?.includes(option.id) ?? false);
            option.isDisplayed = true;
        });
        if (this.filterCachePath) {
            this.localStorage.setObject(this.filterCachePath, this.isAnyFilterApplied ? this.filter : undefined);
        }
        this.currentPage = 1;
        this.tableFilter.emit(this.filter);
        this.doFiltering();
    }

    public clearAllFilters(): void {
        this.filter = {};
        Object.values(this.optionsForCheckboxFilters).forEach((options) =>
            options.forEach((option) => {
                option.isSelected = false;
                option.isExcluded = false;
                option.isDisplayed = true;
            }),
        );
        this.columnFilters?.forEach((columnFilter) => columnFilter.reset());
        if (this.filterCachePath) {
            this.localStorage.setObject(this.filterCachePath, undefined);
        }
        this.tableFilter.emit(this.filter);
        this.doFiltering();
    }

    public getTransferRowClass(row: UiTableRow): { [key: string]: boolean } {
        return {
            'today-marker-row': row.isTodayMarkerRow ?? false,
            'transfer-row': !row.isTodayMarkerRow,
        };
    }

    public getTransferValueDetails(transfer: UiTransfer): MoneyAmountComponentData.TransferData {
        return {
            value: {
                amount: transfer.amount,
                currency: transfer.currency,
            },
        };
    }

    public getTransferAccountDetails(transfer: UiTransfer): MoneyAmountComponentData.TransferAccountsData {
        return {
            originAccount: {
                name: transfer.originAccountName,
                balance: 0,
            },
            transferType: transfer.type,
            targetAccount: {
                name: transfer.contractorName ?? TransfersTableComponent.EMPTY_CONTRACTOR,
                balance: 0,
            },
        };
    }

    public get dummyTransfer(): UiTransfer {
        return {
            id: -1,
            date: new Date(),
            type: TransferTypeEnum.OUTCOME,
            originAccountId: 0,
            originAccountName: '',
            categoryId: 0,
            contractorName: null,
            contractorId: null,
            amount: 0,
            currency: '',
            categoryName: '',
            name: '',
            receiptId: 0,
            typeSymbol: TransferType.OUTCOME.symbol,
            isTodayMarkerRow: true,
            isFlagged: false,
            tags: [],
        };
    }

    public getSummaryPageUrl(transfer: UiTransfer): string {
        return CoinageRoutes.SummaryPage.getUrl({ month: String(transfer.date) });
    }

    public get isAllSelected(): boolean {
        const selectableTransfers = this.transfersForTable.filter((t) => !t.isTodayMarkerRow);
        return selectableTransfers.length > 0 && selectableTransfers.every((t) => this.selectedTransferIds.has(t.id));
    }

    public get isPartiallySelected(): boolean {
        const selectableTransfers = this.transfersForTable.filter((t) => !t.isTodayMarkerRow);
        const selectedCount = selectableTransfers.filter((t) => this.selectedTransferIds.has(t.id)).length;
        return selectedCount > 0 && selectedCount < selectableTransfers.length;
    }

    public isTransferSelected(transferId: number): boolean {
        return this.selectedTransferIds.has(transferId);
    }

    public toggleSelectAll(event: Event): void {
        const target = event.target as HTMLInputElement;
        const selectableTransfers = this.transfersForTable.filter((t) => !t.isTodayMarkerRow);

        if (target.checked) {
            selectableTransfers.forEach((t) => this.selectedTransferIds.add(t.id));
        } else {
            this.selectedTransferIds.clear();
        }
    }

    public toggleTransferSelection(transferId: number, event: Event): void {
        const target = event.target as HTMLInputElement;

        if (target.checked) {
            this.selectedTransferIds.add(transferId);
        } else {
            this.selectedTransferIds.delete(transferId);
        }
    }

    public clearSelection(): void {
        this.selectedTransferIds.clear();
    }

    public onBulkEditModeChanged(): void {
        // Save bulk edit mode state to local storage
        this.localStorage.setBoolean(this.BULK_EDIT_MODE_CACHE_KEY, this.isBulkEditMode);

        if (!this.isBulkEditMode) {
            this.selectedTransferIds.clear();
        }
    }

    public openBulkEditModal(): void {
        if (this.selectedTransferIds.size === 0) return;
        this.isBulkEditModalOpen = true;
    }

    public onBulkEditModalClose(): void {
        this.isBulkEditModalOpen = false;
    }

    public onBulkEditComplete(): void {
        this.selectedTransferIds.clear();
        this.isBulkEditModalOpen = false;
        // Emit event to parent component to refresh data
        this.tableFilter.emit(this.filter);
    }

    public async confirmBulkDelete(): Promise<void> {
        if (this.selectedTransferIds.size === 0) return;

        const count = this.selectedTransferIds.size;
        if (confirm(`Are you sure you want to delete ${count} transfer${count === 1 ? '' : 's'}?`)) {
            try {
                const result = await this.dataService.postBulkDeleteTransfers({
                    transferIds: Array.from(this.selectedTransferIds),
                });

                if (result.error) {
                    alert(`Error deleting transfers: ${result.error}`);
                } else {
                    this.selectedTransferIds.clear();
                    // Emit event to parent component to refresh data
                    this.tableFilter.emit(this.filter);
                }
            } catch (error) {
                console.error('Bulk delete error:', error);
                alert('Failed to delete transfers');
            }
        }
    }
}
