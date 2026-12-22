import { ChangeDetectionStrategy, Component, DestroyRef, HostListener, inject, OnDestroy, OnInit, ViewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ChartDataset } from 'chart.js';

import { finalize } from 'rxjs/operators';

import { NewMonthlyUserStatsDTO, PartialDate, TransferDTO } from '@app/interfaces';

import { CoinageRoutes } from '../../app-routing/app-routes';
import { CoinageDataService } from '../../services/coinage.data-service';
import { DateParserService } from '../../services/date-parser.service';
import { DashboardCountersComponent } from './dashboard-counters/dashboard-counters.component';

interface UiTotalAmountPerMonth {
    date: string;
    year: number;
    monthName: string;
    partedDate: PartialDate;
    incomes: number;
    outcomes: number;
    balance: number;
    profit: number;
    transactionsCount: number;
    profitPerDay: number;
}

@Component({
    selector: 'app-dashboard',
    templateUrl: './dashboard.component.html',
    styleUrls: ['./dashboard.component.scss'],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false,
})
export class DashboardComponent implements OnInit, OnDestroy {
    public static readonly REFRESH_INTERVAL = 10000;

    public readonly CoinageRoutes = CoinageRoutes;

    public accountStatsChartData: ChartDataset[] = [
        { data: [], label: 'Outcomes', type: 'bar', stack: 'change', barPercentage: 0.33, inflateAmount: 0.33 },
        { data: [], label: 'Incomes', type: 'bar', stack: 'change', barPercentage: 0.33, inflateAmount: 0.33 },
        { data: [], label: 'Balance', type: 'line', order: -1 },
    ];

    public readonly monthlyOptions = { responsive: true, maintainAspectRatio: false, animation: false as const, elements: { line: { tension: 0.3 } } };
    public accountStatsChartLabels: string[] = [];

    public message = '';
    public transactionId = 0;
    public lastTransactions: TransferDTO[] = [];
    public totalAmountPerMonth: UiTotalAmountPerMonth[] = [];
    public showPage = false;
    public refreshInterval?: ReturnType<typeof setInterval>;
    public averageAmountLimit = 5;
    public dataOld = false;

    @ViewChild(DashboardCountersComponent)
    public countersComponent!: DashboardCountersComponent;

    public constructor(
        private readonly coinageData: CoinageDataService,
        private readonly partedDateService: DateParserService,
    ) {}

    public ngOnInit(): void {
        this.refreshData();
        this.refreshInterval = setInterval(() => this.refreshData(), DashboardComponent.REFRESH_INTERVAL);
    }

    private readonly destroy = inject(DestroyRef);
    public statsFailed = false;
    public recentFailed = false;
    public recentLoaded = false;
    private recentPending = false;
    private statsPending = false;

    public ngOnDestroy(): void {
        if (this.refreshInterval) {
            clearInterval(this.refreshInterval);
            this.refreshInterval = undefined;
        }
    }

    @HostListener('window:focus')
    public onWindowFocus() {
        if (this.dataOld) {
            this.refreshData();
        }
    }

    public transferIdTracker(index: number, item: TransferDTO): string {
        return item.id.toString();
    }

    public totalOutcomesTracker(index: number, item: UiTotalAmountPerMonth): string {
        if (item.partedDate.month) {
            return item.partedDate.year.toString() + item.partedDate.month.toString();
        }
        return '';
    }

    public addTransferBeforeRefresh(transfer: TransferDTO) {
        this.lastTransactions.unshift(transfer);
        this.lastTransactions.splice(10, 1);
    }

    public refreshData() {
        if (document.hidden) {
            this.dataOld = true;
            return;
        }
        this.dataOld = false;
        if (!this.recentPending) {
            this.recentPending = true;
            this.coinageData
                .getRecentTransactions()
                .pipe(
                    takeUntilDestroyed(this.destroy),
                    finalize(() => (this.recentPending = false)),
                )
                .subscribe({
                    next: (rows) => {
                        this.lastTransactions = rows;
                        this.recentLoaded = true;
                        this.recentFailed = false;
                    },
                    error: () => (this.recentFailed = true),
                });
        }
        if (!this.statsPending) {
            this.statsPending = true;
            this.coinageData
                .getAccountMonthlyStats()
                .pipe(
                    takeUntilDestroyed(this.destroy),
                    finalize(() => (this.statsPending = false)),
                )
                .subscribe({
                    error: () => (this.statsFailed = true),
                    next: (stats) => {
                        this.showPage = true;
                        this.statsFailed = false;
                        this.totalAmountPerMonth = this.mapToUiOutcome(stats);
                        this.accountStatsChartData[0].data = this.totalAmountPerMonth.map((item) => item.outcomes).reverse();
                        this.accountStatsChartData[1].data = this.totalAmountPerMonth.map((item) => item.incomes).reverse();
                        this.accountStatsChartData[2].data = this.totalAmountPerMonth.map((item) => item.balance).reverse();
                        this.accountStatsChartLabels = this.totalAmountPerMonth.map((item) => `${item.monthName} ${item.year}`).reverse();
                    },
                });
        }
        if (this.countersComponent) {
            this.countersComponent.refreshData();
        }
    }

    private mapToUiOutcome(totalOutcomes: NewMonthlyUserStatsDTO[]): UiTotalAmountPerMonth[] {
        return totalOutcomes.map((total) => {
            const profit = total.totalIncoming - total.totalOutgoing;
            const uiData: UiTotalAmountPerMonth = {
                year: total.year,
                date: total.year + '-' + total.month,
                monthName: new Date(total.year, total.month - 1).toLocaleString(undefined, { month: 'long' }),
                partedDate: new PartialDate(total.year, total.month),
                outcomes: total.externalOutgoing,
                incomes: total.externalIncoming,
                balance: total.balance,
                profit: profit,
                transactionsCount: 0,
                profitPerDay: -profit / this.daysInMonth(total.year, total.month),
            };

            return uiData;
        });
    }

    private daysInMonth(year: number, month: number): number {
        const today = new Date();
        if (today.getFullYear() == year && today.getMonth() + 1 == month) {
            return today.getDate();
        }
        const date = new Date(year, month, 0);
        return date.getDate();
    }

    public formatDate(date: string): string {
        return this.partedDateService.formatDate(new Date(date));
    }

    public get rollingAverageIncomes() {
        return this.totalAmountPerMonth.slice(0, this.averageAmountLimit).reduce((a, i) => a + i.incomes, 0) / this.averageAmountLimit;
    }

    public get rollingAverageOutcomes() {
        return this.totalAmountPerMonth.slice(0, this.averageAmountLimit).reduce((a, i) => a + i.outcomes, 0) / this.averageAmountLimit;
    }

    public get totalChange() {
        return this.totalAmountPerMonth.reduce((a, t) => a + t.incomes - t.outcomes, 0);
    }
}
