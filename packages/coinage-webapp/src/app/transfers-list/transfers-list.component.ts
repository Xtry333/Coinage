import { ChangeDetectionStrategy, Component, DestroyRef, inject, OnDestroy, OnInit } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';

import { GetFilteredTransfersRequest, Range, TransferDTO } from '@app/interfaces';

import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { PaginationQueryParams } from '../core/pagination/pagination.component';
import { CoinageStorageService } from '../core/services/storage-service/coinage-storage.service';
import { WindowService } from '../core/services/window-service/window-service.service';
import { CoinageDataService } from '../services/coinage.data-service';
import { TransferGrouping } from '../transfers-table/transfer-groups';
import { migrateCachedTransferFilters, TableFilterFields } from '../transfers-table/transfers-table.component';

@Component({
    selector: 'app-transfers-list',
    templateUrl: './transfers-list.component.html',
    styleUrls: ['./transfers-list.component.scss'],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false,
})
export class TransfersListComponent implements OnInit, OnDestroy {
    public static REFRESH_INTERVAL = 10000;

    public readonly TRANSFERS_FILTER_CACHE_PATH = 'transfers.list.filters';

    public showPage = false;
    public grouping: TransferGrouping = 'combined';
    public displayedGrouping: TransferGrouping = 'combined';
    public readonly modes = ['week', 'month', 'combined'] as const;
    public failed = false;
    private pageCount?: number;
    private requestId = 0;
    private readonly router = inject(Router);
    private readonly destroyRef = inject(DestroyRef);

    public changeGrouping(mode: TransferGrouping): void {
        void this.router.navigate([], { queryParams: { group: mode === 'combined' ? null : mode, page: 1 }, queryParamsHandling: 'merge' });
    }

    public refreshInterval?: ReturnType<typeof setInterval>;

    public transfers: TransferDTO[] = [];
    public totalCount = 0;

    public filterParams: GetFilteredTransfersRequest = {
        page: 1,
        rowsPerPage: 100,
    };

    private readonly window: Window;

    public constructor(
        windowService: WindowService,
        private readonly route: ActivatedRoute,
        private readonly coinageData: CoinageDataService,
        private readonly localStorage: CoinageStorageService,
    ) {
        this.window = windowService.getWindow();
    }

    public ngOnInit(): void {
        this.showPage = false;
        this.route.queryParams.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((params) => {
            this.grouping = params['group'] === 'week' || params['group'] === 'month' ? params['group'] : 'combined';
            const { page, rows } = params as PaginationQueryParams;
            this.filterParams = { page: Number(page ?? 1), rowsPerPage: Number(rows ?? 100) };

            const cachedFilters = this.localStorage.getObject<TableFilterFields>(this.TRANSFERS_FILTER_CACHE_PATH);
            if (cachedFilters) {
                this.onPerformFilter(migrateCachedTransferFilters(cachedFilters));
            } else {
                this.refreshData();
            }

            this.window.scroll({
                top: 0,
                left: 0,
                behavior: 'smooth',
            });
        });

        this.refreshInterval = setInterval(() => this.refreshData(), TransfersListComponent.REFRESH_INTERVAL);
    }

    public ngOnDestroy(): void {
        this.requestId++;
        if (this.refreshInterval) {
            clearInterval(this.refreshInterval);
            this.refreshInterval = undefined;
        }
    }

    public async refreshData(): Promise<void> {
        const id = ++this.requestId;
        const mode = this.grouping;
        const params = { ...this.filterParams };
        if (mode !== 'combined') params.groupBy = mode;
        try {
            const response = await this.coinageData.getAllFilteredTransfers(params);
            if (id !== this.requestId) return;
            if (mode !== 'combined' && response.pageCount === undefined) throw new Error('Grouping unavailable');
            if (mode !== 'combined' && params.page > Math.max(response.pageCount ?? 0, 1)) {
                this.changeGrouping(mode);
                return;
            }
            this.transfers = response.transfers;
            this.totalCount = response.totalCount;
            this.pageCount = response.pageCount;
            this.displayedGrouping = mode;
            this.failed = false;
        } catch {
            if (id === this.requestId) this.failed = true;
        } finally {
            if (id === this.requestId) this.showPage = true;
        }
    }

    public applyFilters(filters: TableFilterFields): void {
        if (this.grouping !== 'combined' && this.filterParams.page !== 1) {
            this.changeGrouping(this.grouping);
            return;
        }
        this.onPerformFilter(filters);
    }

    public onPerformFilter(filterParams: TableFilterFields): void {
        this.filterParams = {
            page: this.filterParams.page,
            rowsPerPage: this.filterParams.rowsPerPage,
            ...filterParams,
            amount: this.mapRangeFilterParams(filterParams),
            date: this.mapDateRangeFilterParams(filterParams),
        };
        this.refreshData();
    }

    public onEndOfPage(): void {
        console.log('onEndOfPage');
    }

    public get lastPageNumber(): number {
        return this.pageCount ?? Math.ceil(this.totalCount / this.filterParams.rowsPerPage);
    }

    private mapRangeFilterParams(filterParams: TableFilterFields): Range<number> | undefined {
        if (filterParams.amountFrom !== undefined && filterParams.amountTo !== undefined) {
            return {
                from: filterParams.amountFrom,
                to: filterParams.amountTo,
            };
        }

        return undefined;
    }

    private mapDateRangeFilterParams(filterParams: TableFilterFields): Range<Date> | undefined {
        if (filterParams.dateFrom !== undefined && filterParams.dateTo !== undefined) {
            return {
                from: filterParams.dateFrom,
                to: filterParams.dateTo,
            };
        }

        return undefined;
    }
}
