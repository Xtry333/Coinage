import { ChangeDetectionStrategy, Component, OnDestroy, OnInit } from '@angular/core';
import { faBoxes, faEdit, faTrash } from '@fortawesome/free-solid-svg-icons';
import { Subject, takeUntil } from 'rxjs';

import { CategoryDTO, formatPackagingMeasurement, ItemWithContainerDTO, measurementUnitLabel, packagingStandardRates } from '@app/interfaces';

import { CoinageRoutes } from '../app-routing/app-routes';
import { CoinageDataService } from '../services/coinage.data-service';
import { FilterOption, FilterType, OnFilterEvent, PopupSide, TableFilterComponent } from '../transfers-table/table-filter/table-filter.component';

export enum ItemTableColumn {
    ItemName = 'ItemName',
    Category = 'Category',
    Tags = 'Tags',
    Container = 'Container',
    LastPrice = 'LastPrice',
    LastUsed = 'LastUsed',
}

export interface ItemTableFilterFields {
    itemName?: string;
    categoryIds?: number[];
    tagIds?: number[];
    excludedTagIds?: number[];
    containerIds?: number[];
    lastPriceFrom?: number;
    lastPriceTo?: number;
    lastUsedFrom?: string;
    lastUsedTo?: string;
}

export type ItemsOptionsForCheckboxFilters = {
    categories: FilterOption[];
    containers: FilterOption[];
    tags: FilterOption[];
};

@Component({
    selector: 'app-items-list-table',
    templateUrl: './items-list-table.component.html',
    styleUrls: ['./items-list-table.component.css'],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false,
})
export class ItemsListTableComponent implements OnInit, OnDestroy {
    public static readonly EMPTY_CATEGORY = '(uncategorized)';

    public boxesIcon = faBoxes;
    public editIcon = faEdit;
    public trashIcon = faTrash;

    public items: ItemWithContainerDTO[] = [];
    public filteredItems: ItemWithContainerDTO[] = [];
    public currentPage = 1;
    public lastPageNumber = 1;
    private itemsPerPage = 50;

    public showFilters = true;
    public showArchived = false;
    public isAnyFilterApplied = false;

    public filter: ItemTableFilterFields = {};
    public optionsForCheckboxFilters: ItemsOptionsForCheckboxFilters = {
        categories: [],
        containers: [],
        tags: [],
    };

    // Expose enums to template
    public ItemTableColumn = ItemTableColumn;
    public FilterType = FilterType;
    public PopupSide = PopupSide;
    public CoinageRoutes = CoinageRoutes;
    public EMPTY_CATEGORY = ItemsListTableComponent.EMPTY_CATEGORY;

    private destroy$ = new Subject<void>();

    public constructor(private readonly dataService: CoinageDataService) {}

    public ngOnInit(): void {
        this.loadItems();
        this.setupFilterOptions();
    }

    public ngOnDestroy(): void {
        this.destroy$.next();
        this.destroy$.complete();
    }

    private loadItems(): void {
        this.dataService
            .getItemsWithContainers()
            .pipe(takeUntil(this.destroy$))
            .subscribe({
                next: (items) => {
                    this.items = items;
                    this.setupContainerFilterOptions();
                    this.applyFilters();
                    this.updatePagination();
                },
                error: (error) => {
                    console.error('Failed to load items:', error);
                },
            });
    }

    private setupFilterOptions(): void {
        this.dataService
            .getCategoryList()
            .pipe(takeUntil(this.destroy$))
            .subscribe((categories: CategoryDTO[]) => {
                this.optionsForCheckboxFilters.categories = categories.map((category) =>
                    TableFilterComponent.mapToFilterOptions(category.id, category.name, this.filter.categoryIds),
                );
            });
        this.dataService
            .getTags()
            .pipe(takeUntil(this.destroy$))
            .subscribe((tags) => {
                this.optionsForCheckboxFilters.tags = tags.map((tag) =>
                    TableFilterComponent.mapToFilterOptions(tag.id, tag.name, this.filter.tagIds, this.filter.excludedTagIds),
                );
            });
    }

    private setupContainerFilterOptions(): void {
        // Packaging names/sizes are independent even when a legacy container is shared.
        const uniqueContainers = new Map<number, string>();
        this.items.forEach((item) => {
            const id = this.packagingFilterId(item);
            if (id) {
                uniqueContainers.set(id, this.formatContainer(item));
            }
        });

        this.optionsForCheckboxFilters.containers = Array.from(uniqueContainers.entries()).map(([id, name]) =>
            TableFilterComponent.mapToFilterOptions(id, name, this.filter.containerIds),
        );

        if (this.items.some((item) => this.packagingFilterId(item) === 0)) {
            this.optionsForCheckboxFilters.containers.unshift(TableFilterComponent.mapToFilterOptions(0, 'No packaging', this.filter.containerIds));
        }
    }

    private packagingFilterId(item: ItemWithContainerDTO): number {
        return item.packagingId ?? (item.containerId ? -item.containerId : 0);
    }

    public onPerformFilter(filterEvent: OnFilterEvent): void {
        switch (filterEvent.name) {
            case ItemTableColumn.ItemName:
                this.filter.itemName = filterEvent.filterType === FilterType.TextBox ? filterEvent.value : undefined;
                break;
            case ItemTableColumn.Category:
                this.filter.categoryIds = filterEvent.filterType === FilterType.MultiCheckbox ? filterEvent.selectedIds : undefined;
                break;
            case ItemTableColumn.Tags:
                this.filter.tagIds = filterEvent.filterType === FilterType.MultiCheckbox ? [...new Set(filterEvent.selectedIds)] : undefined;
                this.filter.excludedTagIds = filterEvent.filterType === FilterType.MultiCheckbox ? [...new Set(filterEvent.excludedIds ?? [])] : undefined;
                break;
            case ItemTableColumn.Container:
                this.filter.containerIds = filterEvent.filterType === FilterType.MultiCheckbox ? filterEvent.selectedIds : undefined;
                break;
            case ItemTableColumn.LastPrice:
                if (filterEvent.filterType === FilterType.NumericRange) {
                    this.filter.lastPriceFrom = filterEvent.range.from;
                    this.filter.lastPriceTo = filterEvent.range.to;
                }
                break;
            case ItemTableColumn.LastUsed:
                if (filterEvent.filterType === FilterType.DateRange) {
                    this.filter.lastUsedFrom = filterEvent.range.from;
                    this.filter.lastUsedTo = filterEvent.range.to;
                }
                break;
        }
        this.applyFilters();
        this.updatePagination();
        this.currentPage = 1;
    }

    public onShowArchivedChanged(showArchived: boolean): void {
        this.showArchived = showArchived;
        this.applyFilters();
        this.updatePagination();
        this.currentPage = 1;
    }

    private applyFilters(): void {
        let filtered = this.items.filter((item) => this.showArchived || !item.isArchived);

        // Item name filter (searches both brand and name)
        if (this.filter.itemName?.trim()) {
            const searchTerm = this.filter.itemName.toLowerCase();
            filtered = filtered.filter((item) => {
                const displayName = this.getDisplayName(item).toLowerCase();
                const itemName = item.name.toLowerCase();
                const brand = item.brand?.toLowerCase() || '';

                // Search in display name (brand + name), item name only, or brand only
                return displayName.includes(searchTerm) || itemName.includes(searchTerm) || brand.includes(searchTerm);
            });
        }

        // Category filter
        if (this.filter.categoryIds?.length) {
            filtered = filtered.filter((item) => this.filter.categoryIds!.includes(item.categoryId));
        }

        // Match any selected item tag.
        if (this.filter.tagIds?.length) {
            const selected = new Set(this.filter.tagIds);
            filtered = filtered.filter((item) => (item.tags ?? []).some((tag) => selected.has(tag.id)));
        }

        // Exclude an item if it has any excluded tag, even when an included tag matches.
        if (this.filter.excludedTagIds?.length) {
            const excluded = new Set(this.filter.excludedTagIds);
            filtered = filtered.filter((item) => !(item.tags ?? []).some((tag) => excluded.has(tag.id)));
        }

        // Container filter
        if (this.filter.containerIds?.length) {
            filtered = filtered.filter((item) => {
                const itemContainerId = this.packagingFilterId(item);
                return this.filter.containerIds!.includes(itemContainerId);
            });
        }

        // Last price filter
        if (this.filter.lastPriceFrom !== undefined) {
            filtered = filtered.filter((item) => (item.lastUnitPrice ?? 0) >= this.filter.lastPriceFrom!);
        }
        if (this.filter.lastPriceTo !== undefined) {
            filtered = filtered.filter((item) => (item.lastUnitPrice ?? 0) <= this.filter.lastPriceTo!);
        }

        // Last used filter
        if (this.filter.lastUsedFrom) {
            const fromDate = new Date(this.filter.lastUsedFrom);
            filtered = filtered.filter((item) => {
                if (!item.lastUsedDate) return false;
                return new Date(item.lastUsedDate) >= fromDate;
            });
        }
        if (this.filter.lastUsedTo) {
            const toDate = new Date(this.filter.lastUsedTo);
            filtered = filtered.filter((item) => {
                if (!item.lastUsedDate) return false;
                return new Date(item.lastUsedDate) <= toDate;
            });
        }

        this.filteredItems = filtered;
        this.updateFilterStatus();
    }

    private updateFilterStatus(): void {
        this.isAnyFilterApplied =
            this.showArchived ||
            !!this.filter.itemName?.trim() ||
            !!this.filter.categoryIds?.length ||
            !!this.filter.tagIds?.length ||
            !!this.filter.excludedTagIds?.length ||
            !!this.filter.containerIds?.length ||
            this.filter.lastPriceFrom !== undefined ||
            this.filter.lastPriceTo !== undefined ||
            !!this.filter.lastUsedFrom ||
            !!this.filter.lastUsedTo;
    }

    private updatePagination(): void {
        this.lastPageNumber = Math.ceil(this.filteredItems.length / this.itemsPerPage);
        if (this.lastPageNumber === 0) this.lastPageNumber = 1;
    }

    public onPageChanged(page: number): void {
        this.currentPage = page;
    }

    public get itemsForTable(): ItemWithContainerDTO[] {
        const startIndex = (this.currentPage - 1) * this.itemsPerPage;
        const endIndex = startIndex + this.itemsPerPage;
        return this.filteredItems.slice(startIndex, endIndex);
    }

    public get noRows(): boolean {
        return this.items.length === 0;
    }

    public get noRowsFound(): boolean {
        return this.filteredItems.length === 0;
    }

    public get hasAnyRows(): boolean {
        return this.itemsForTable.length > 0;
    }

    public itemIdTracker(index: number, item: ItemWithContainerDTO): string {
        // Catalog IDs and transfer-line IDs are different namespaces.
        return `${item.id}:${item.packagingId != null ? `p-${item.packagingId}` : item.containerId != null ? `c-${item.containerId}` : 'unspecified'}`;
    }

    public formatContainer(item: ItemWithContainerDTO): string {
        if (item.packagingMeasurements !== undefined && (item.containerName || item.packagingId)) {
            return [item.containerName || 'Package', ...item.packagingMeasurements.map(formatPackagingMeasurement)].join(' · ');
        }
        if (item.containerName || item.packagingId) {
            let result = item.containerName || 'Package';

            // Add container details if available
            const details: string[] = [];
            if (item.containerWeight && item.containerWeightUnit) {
                details.push(`${item.containerWeight}${item.containerWeightUnit}`);
            }
            if (item.containerVolume && item.containerVolumeUnit) {
                details.push(`${item.containerVolume}${item.containerVolumeUnit}`);
            }

            if (details.length > 0) {
                result += ` (${details.join(', ')})`;
            }

            return result;
        }

        // Fallback to deprecated container size if no container entity
        if (item.packagingId === undefined && item.containerSize && item.containerSizeUnit) {
            return `${item.containerSize}${item.containerSizeUnit} (deprecated)`;
        }

        return 'No container';
    }

    public getCategoryName(item: ItemWithContainerDTO): string {
        return item.categoryName || this.EMPTY_CATEGORY;
    }

    public calculateStandardPrices(item: ItemWithContainerDTO): string {
        if (item.lastUnitPrice == null) return '—';
        if (item.packagingMeasurements !== undefined) {
            return (
                packagingStandardRates(item.lastUnitPrice, item.packagingMeasurements)
                    .map(
                        (rate) =>
                            `${this.formatCurrency(rate.value, item.lastUnitPriceCurrency || 'PLN')}/${rate.unit === 'l' ? 'L' : measurementUnitLabel(rate.unit)}`,
                    )
                    .join(' · ') || '—'
            );
        }
        return [this.calculateStandardPricePerLiter(item), this.calculateStandardPricePerKg(item)].filter((price) => price !== '—').join(' · ') || '—';
    }

    public calculateStandardPricePerLiter(item: ItemWithContainerDTO): string {
        if (!item.lastUnitPrice || !item.containerVolume || !item.containerVolumeUnit) {
            return '—';
        }

        let volumeInLiters = item.containerVolume;

        // Convert to liters based on unit
        switch (item.containerVolumeUnit) {
            case 'ml':
                volumeInLiters = item.containerVolume / 1000;
                break;
            case 'cl':
                volumeInLiters = item.containerVolume / 100;
                break;
            case 'l':
                // Already in liters
                break;
            default:
                return '—'; // Unknown unit
        }

        if (volumeInLiters <= 0) return '—';

        const pricePerLiter = item.lastUnitPrice / volumeInLiters;
        const currencyShorthand = item.lastUnitPriceCurrency || 'PLN';
        return `${this.formatCurrency(pricePerLiter, currencyShorthand)}/L`;
    }

    public calculateStandardPricePerKg(item: ItemWithContainerDTO): string {
        if (!item.lastUnitPrice || !item.containerWeight || !item.containerWeightUnit) {
            return '—';
        }

        let weightInKg = item.containerWeight;

        // Convert to kg based on unit
        switch (item.containerWeightUnit) {
            case 'g':
                weightInKg = item.containerWeight / 1000;
                break;
            case 'kg':
                // Already in kg
                break;
            default:
                return '—'; // Unknown unit
        }

        if (weightInKg <= 0) return '—';

        const pricePerKg = item.lastUnitPrice / weightInKg;
        const currencyShorthand = item.lastUnitPriceCurrency || 'PLN';
        return `${this.formatCurrency(pricePerKg, currencyShorthand)}/kg`;
    }

    private formatCurrency(value: number, currency: string): string {
        const CURRENCY_SYMBOL: Record<string, string> = { EUR: '€', PLN: 'zł' };

        switch (currency) {
            case 'EUR':
                return CURRENCY_SYMBOL[currency] + value.toFixed(2).replace('.', ',');
            case 'PLN':
                return value.toFixed(2).replace('.', ',') + ' ' + CURRENCY_SYMBOL[currency];
            default:
                return value.toFixed(2).replace('.', ',') + ' ' + currency;
        }
    }

    public getCurrencyCode(item: ItemWithContainerDTO): string {
        return item.lastUnitPriceCurrency || 'PLN';
    }

    public getDisplayName(item: ItemWithContainerDTO): string {
        if (item.brand?.trim()) {
            return `${item.brand} ${item.name}`;
        }
        return item.name;
    }
}
