import { ChangeDetectionStrategy, Component, OnDestroy, OnInit } from '@angular/core';
import { ActivatedRoute } from '@angular/router';

import { GetFilteredTransfersRequest, Range, TransferDTO } from '@app/interfaces';

import { PaginationQueryParams } from '../core/pagination/pagination.component';
import { CoinageStorageService } from '../core/services/storage-service/coinage-storage.service';
import { WindowService } from '../core/services/window-service/window-service.service';
import { CoinageDataService } from '../services/coinage.data-service';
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
        this.route.queryParams.subscribe((params) => {
            const { page, rows } = params as PaginationQueryParams;
            this.filterParams.page = Number(page ?? this.filterParams.page);
            this.filterParams.rowsPerPage = Number(rows ?? this.filterParams.rowsPerPage);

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
        if (this.refreshInterval) {
            clearInterval(this.refreshInterval);
            this.refreshInterval = undefined;
        }
    }

    public refreshData() {
        this.coinageData
            .getAllFilteredTransfers(this.filterParams)
            .then((response) => {
                this.transfers = response.transfers;
                this.totalCount = response.totalCount;
            })
            .finally(() => {
                this.showPage = true;
            });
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
        return Math.ceil(this.totalCount / this.filterParams.rowsPerPage);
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
