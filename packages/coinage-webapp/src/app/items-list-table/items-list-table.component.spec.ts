import { NO_ERRORS_SCHEMA } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { RouterTestingModule } from '@angular/router/testing';
import { of } from 'rxjs';

import { ItemWithPackagingDTO } from '@app/interfaces';

import { CoinageDataService } from '../services/coinage.data-service';
import { FilterType } from '../transfers-table/table-filter/table-filter.component';
import { ItemTableColumn, ItemsListTableComponent } from './items-list-table.component';

describe('ItemsListTableComponent tag filtering', () => {
    const holiday = { id: 1, name: 'Holiday', color: null };
    const food = { id: 2, name: 'Food', color: null };
    const items: ItemWithPackagingDTO[] = [
        { id: 10, name: 'Milk', categoryId: 5, tags: [food] },
        { id: 20, name: 'Sunscreen', categoryId: 6, tags: [holiday] },
        { id: 30, name: 'Picnic', categoryId: 5, tags: [holiday, food] },
        { id: 40, name: 'Untagged', categoryId: 5, tags: [] },
    ];
    let component: ItemsListTableComponent;

    beforeEach(() => {
        const data = {
            getItemsWithPackaging: () => of(items),
            getCategoryList: () => of([]),
            getTags: () => of([holiday, food]),
        };
        component = new ItemsListTableComponent(data as unknown as CoinageDataService);
        component.ngOnInit();
    });

    afterEach(() => component.ngOnDestroy());

    it('matches any selected tag without duplicating a matching item', () => {
        component.onPerformFilter({ filterType: FilterType.MultiCheckbox, name: ItemTableColumn.Tags, selectedIds: [1, 2, 2] });
        expect(component.filteredItems.map((item) => item.id)).toEqual([10, 20, 30]);
        expect(component.filter.tagIds).toEqual([1, 2]);
        expect(component.isAnyFilterApplied).toBe(true);
    });

    it('combines tags with category filters and resets pagination', () => {
        component.currentPage = 3;
        component.onPerformFilter({ filterType: FilterType.MultiCheckbox, name: ItemTableColumn.Category, selectedIds: [5] });
        component.onPerformFilter({ filterType: FilterType.MultiCheckbox, name: ItemTableColumn.Tags, selectedIds: [1] });
        expect(component.filteredItems.map((item) => item.id)).toEqual([30]);
        expect(component.currentPage).toBe(1);
    });

    it('treats an empty tag selection as no tag restriction', () => {
        component.onPerformFilter({ filterType: FilterType.MultiCheckbox, name: ItemTableColumn.Tags, selectedIds: [1] });
        component.onPerformFilter({ filterType: FilterType.MultiCheckbox, name: ItemTableColumn.Tags, selectedIds: [] });
        expect(component.filteredItems).toEqual(items);
        expect(component.isAnyFilterApplied).toBe(false);
    });

    it('matches included tags only when none of the excluded tags are present', () => {
        component.onPerformFilter({ filterType: FilterType.MultiCheckbox, name: ItemTableColumn.Tags, selectedIds: [1], excludedIds: [2, 2] });
        expect(component.filteredItems.map((item) => item.id)).toEqual([20]);
        expect(component.filter.excludedTagIds).toEqual([2]);
    });

    it('supports exclusions without inclusions, preserving untagged items', () => {
        component.currentPage = 3;
        component.onPerformFilter({ filterType: FilterType.MultiCheckbox, name: ItemTableColumn.Tags, selectedIds: [], excludedIds: [2] });
        expect(component.filteredItems.map((item) => item.id)).toEqual([20, 40]);
        expect(component.isAnyFilterApplied).toBe(true);
        expect(component.currentPage).toBe(1);
    });

    it('combines excluded tags with category filters', () => {
        component.onPerformFilter({ filterType: FilterType.MultiCheckbox, name: ItemTableColumn.Category, selectedIds: [5] });
        component.onPerformFilter({ filterType: FilterType.MultiCheckbox, name: ItemTableColumn.Tags, selectedIds: [], excludedIds: [2] });
        expect(component.filteredItems.map((item) => item.id)).toEqual([40]);
    });

    it('removes exclusions when the tag filter is cleared', () => {
        component.onPerformFilter({ filterType: FilterType.MultiCheckbox, name: ItemTableColumn.Tags, selectedIds: [], excludedIds: [2] });
        component.onPerformFilter({ filterType: FilterType.MultiCheckbox, name: ItemTableColumn.Tags, selectedIds: [] });
        expect(component.filteredItems).toEqual(items);
        expect(component.isAnyFilterApplied).toBe(false);
    });

    it('labels explicitly loose purchases without inventing a package size', () => {
        expect(component.formatPackaging({ ...items[0], packagingId: null })).toBe('No packaging');
    });

    it('shows variable package units and per-kg comparisons with no fixed contents', () => {
        const weighed = { ...items[0], packagingId: 7, packagingName: 'Loose', packagingQuantityUnit: 'g', packagingMeasurements: [], lastUnitPrice: 0.018 };
        expect(component.formatPackaging(weighed)).toBe('Loose · variable quantity · g');
        expect(component.calculateStandardPrices(weighed)).toBe('18,00 zł/kg');
    });

    it.each([[], undefined])('ignores stale size projections when measurements are unknown: %p', (packagingMeasurements) => {
        const stale: ItemWithPackagingDTO = {
            ...items[0],
            packagingId: 7,
            packagingName: 'Unmeasured package',
            packagingMeasurements,
            lastUnitPrice: 6,
        };
        expect(component.formatPackaging(stale)).toBe('Unmeasured package');
        expect(component.calculateStandardPrices(stale)).toBe('—');
    });

    it('shows optional coverage and piece measurements with corresponding package rates', () => {
        const tiles: ItemWithPackagingDTO = {
            ...items[0],
            packagingId: 7,
            packagingName: 'Tile box',
            lastUnitPrice: 72,
            packagingMeasurements: [
                { kind: 'coverage', value: 1.44, unit: 'm2' },
                { kind: 'count', value: 8, unit: 'pcs' },
            ],
        };
        expect(component.formatPackaging(tiles)).toBe('Tile box · 1.44 m² · 8 pcs');
        expect(component.calculateStandardPrices(tiles)).toBe('50,00 zł/m² · 9,00 zł/pcs');
        expect(component.calculateStandardPrices({ ...tiles, lastUnitPrice: 0 })).toBe('0,00 zł/m² · 0,00 zł/pcs');
    });
});

describe('ItemsListTableComponent edit links', () => {
    it('keeps item names linked to details and sends the edit action to the item form', async () => {
        await TestBed.configureTestingModule({
            imports: [RouterTestingModule],
            declarations: [ItemsListTableComponent],
            providers: [
                {
                    provide: CoinageDataService,
                    useValue: {
                        getItemsWithPackaging: () => of([{ id: 12, name: 'Milk', categoryId: 5, tags: [] }]),
                        getCategoryList: () => of([]),
                        getTags: () => of([]),
                    },
                },
            ],
            schemas: [NO_ERRORS_SCHEMA],
        }).compileComponents();
        const fixture = TestBed.createComponent(ItemsListTableComponent);
        fixture.detectChanges();
        const links: HTMLAnchorElement[] = Array.from(fixture.nativeElement.querySelectorAll('tbody a'));
        expect(links.map((link) => link.getAttribute('href'))).toEqual(['/item/details/12', '/item/edit/12']);
        expect(fixture.nativeElement.querySelector('app-button-icon').getAttribute('ariaLabel')).toBe('Edit item');
    });
});

describe('ItemsListTableComponent packaging filtering', () => {
    it('keeps used, unused and distinct packaging rows uniquely identified', () => {
        const component = new ItemsListTableComponent({} as CoinageDataService);
        const items: ItemWithPackagingDTO[] = [
            { id: 1, name: 'Used', categoryId: 5, tags: [], transferItemId: 2, packagingId: 10 },
            { id: 2, name: 'Unused', categoryId: 5, tags: [] },
            { id: 1, name: 'Used', categoryId: 5, tags: [], packagingId: 11 },
            { id: 1, name: 'Loose', categoryId: 5, tags: [], packagingId: null },
        ];
        expect(new Set(items.map((item, index) => component.itemIdTracker(index, item))).size).toBe(items.length);
    });

    it('distinguishes named package versions', () => {
        const items: ItemWithPackagingDTO[] = [
            { id: 10, name: 'Red Bull', categoryId: 5, tags: [], packagingId: 21, packagingName: 'Can' },
            { id: 10, name: 'Red Bull', categoryId: 5, tags: [], packagingId: 22, packagingName: 'Box' },
            { id: 10, name: 'Red Bull', categoryId: 5, tags: [], packagingId: 23, packagingName: 'Pallet' },
        ];
        const component = new ItemsListTableComponent({
            getItemsWithPackaging: () => of(items),
            getCategoryList: () => of([]),
            getTags: () => of([]),
        } as unknown as CoinageDataService);
        component.ngOnInit();
        component.onPerformFilter({ filterType: FilterType.MultiCheckbox, name: ItemTableColumn.Packaging, selectedIds: [22] });
        expect(component.filteredItems).toEqual([items[1]]);
        component.onPerformFilter({ filterType: FilterType.MultiCheckbox, name: ItemTableColumn.Packaging, selectedIds: [23] });
        expect(component.filteredItems).toEqual([items[2]]);
        component.ngOnDestroy();
    });
});

describe('ItemsListTableComponent archived items', () => {
    const items: ItemWithPackagingDTO[] = [
        { id: 1, name: 'Active', categoryId: 5, tags: [], isArchived: false },
        { id: 2, name: 'Archived', categoryId: 5, tags: [], isArchived: true, packagingId: 10, transferItemId: 20 },
        { id: 2, name: 'Archived', categoryId: 5, tags: [], isArchived: true, packagingId: 11, transferItemId: 21 },
        { id: 3, name: 'Legacy response', categoryId: 6, tags: [] },
    ];
    let component: ItemsListTableComponent;

    beforeEach(() => {
        component = new ItemsListTableComponent({
            getItemsWithPackaging: () => of(items),
            getCategoryList: () => of([]),
            getTags: () => of([]),
        } as unknown as CoinageDataService);
        component.ngOnInit();
    });

    afterEach(() => component.ngOnDestroy());

    it('hides every packaging row of an archived item by default without dropping the source data', () => {
        expect(component.showArchived).toBe(false);
        expect(component.filteredItems.map((item) => item.id)).toEqual([1, 3]);
        expect(component.items).toEqual(items);
        expect(component.isAnyFilterApplied).toBe(false);
    });

    it('includes archived items when enabled and hides them again when disabled', () => {
        component.onShowArchivedChanged(true);
        expect(component.filteredItems).toEqual(items);
        expect(component.isAnyFilterApplied).toBe(true);
        component.onShowArchivedChanged(false);
        expect(component.filteredItems.map((item) => item.id)).toEqual([1, 3]);
        expect(component.isAnyFilterApplied).toBe(false);
    });

    it('preserves other filters and resets pagination when toggling archive visibility', () => {
        component.onPerformFilter({ filterType: FilterType.MultiCheckbox, name: ItemTableColumn.Category, selectedIds: [5] });
        component.currentPage = 3;
        component.onShowArchivedChanged(true);
        expect(component.currentPage).toBe(1);
        expect(component.filteredItems.map((item) => item.id)).toEqual([1, 2, 2]);
        expect(component.filter.categoryIds).toEqual([5]);
        component.onShowArchivedChanged(false);
        expect(component.filteredItems.map((item) => item.id)).toEqual([1]);
    });

    it('recalculates the page count when archived rows are hidden', () => {
        component.items = [items[0], ...Array.from({ length: 100 }, (_, index) => ({ ...items[1], packagingId: index + 100 }))];
        component.onShowArchivedChanged(true);
        expect(component.lastPageNumber).toBe(3);
        component.onPageChanged(3);
        component.onShowArchivedChanged(false);
        expect(component.currentPage).toBe(1);
        expect(component.lastPageNumber).toBe(1);
        expect(component.itemsForTable).toEqual([items[0]]);
    });

    it('provides an unchecked Show archived checkbox that updates the rendered rows', async () => {
        await TestBed.configureTestingModule({
            imports: [RouterTestingModule],
            declarations: [ItemsListTableComponent],
            providers: [
                {
                    provide: CoinageDataService,
                    useValue: {
                        getItemsWithPackaging: () => of(items),
                        getCategoryList: () => of([]),
                        getTags: () => of([]),
                    },
                },
            ],
            schemas: [NO_ERRORS_SCHEMA],
        }).compileComponents();
        const fixture = TestBed.createComponent(ItemsListTableComponent);
        fixture.detectChanges();
        const toggle: HTMLInputElement = fixture.nativeElement.querySelector('input[name="showArchived"]');
        expect(toggle.checked).toBe(false);
        expect(fixture.nativeElement.querySelectorAll('tbody tr')).toHaveLength(2);
        toggle.click();
        fixture.detectChanges();
        expect(fixture.componentInstance.showArchived).toBe(true);
        expect(fixture.nativeElement.querySelectorAll('tbody tr')).toHaveLength(4);
        expect(fixture.nativeElement.querySelector('tbody').textContent).toContain('Archived');
        toggle.click();
        fixture.detectChanges();
        expect(fixture.nativeElement.querySelectorAll('tbody tr')).toHaveLength(2);
    });

    it('explains how to reveal archived items when there are no active ones', async () => {
        await TestBed.configureTestingModule({
            declarations: [ItemsListTableComponent],
            providers: [
                {
                    provide: CoinageDataService,
                    useValue: {
                        getItemsWithPackaging: () => of([items[1]]),
                        getCategoryList: () => of([]),
                        getTags: () => of([]),
                    },
                },
            ],
            schemas: [NO_ERRORS_SCHEMA],
        }).compileComponents();
        const fixture = TestBed.createComponent(ItemsListTableComponent);
        fixture.detectChanges();
        expect(fixture.nativeElement.textContent).toContain('No active items. Enable Show archived');
        expect(fixture.nativeElement.textContent).not.toContain('No items have been registered yet.');
    });
});
