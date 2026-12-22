import { ChangeDetectionStrategy, Component, DestroyRef, inject, OnInit } from '@angular/core';

import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { BalanceDTO } from '@app/interfaces';
import { finalize } from 'rxjs';

import { CoinageDataService } from '../../../services/coinage.data-service';

@Component({
    selector: 'app-dashboard-counters',
    templateUrl: './dashboard-counters.component.html',
    styleUrls: ['./dashboard-counters.component.scss'],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false,
})
export class DashboardCountersComponent implements OnInit {
    public balance: BalanceDTO[] = [];
    public todaySpendings = 0;
    public sumPkoWilla = 0;

    public constructor(private readonly coinageData: CoinageDataService) {}

    public ngOnInit(): void {
        this.loadData();
    }

    public refreshData(): void {
        this.loadData();
    }

    private readonly destroy = inject(DestroyRef);
    public totals: { currency: string; amount: number }[] = [];
    public today: { currency: string; amount: number }[] = [];
    public loaded = false;
    public failed = false;
    public todayFailed = false;
    public todayLoaded = false;
    private pending = false;
    private todayPending = false;

    private group(rows: BalanceDTO[]) {
        const sums = new Map<string, number>();
        for (const row of rows) {
            sums.set(row.currencySymbol, (sums.get(row.currencySymbol) ?? 0) + row.balance);
        }
        return Array.from(sums, ([currency, amount]) => ({ currency, amount }));
    }

    private loadData(): void {
        const date = new Date();
        if (!this.pending) {
            this.pending = true;
            this.coinageData
                .getBalanceForActiveAccounts(date)
                .pipe(
                    takeUntilDestroyed(this.destroy),
                    finalize(() => (this.pending = false)),
                )
                .subscribe({
                    next: (rows) => {
                        this.balance = rows.filter((row) => Number.isFinite(row.balance) && !!row.currencySymbol);
                        this.failed = this.balance.length !== rows.length;
                        this.loaded = true;
                        this.totals = this.failed ? [] : this.group(this.balance);
                        const first = this.group(this.balance.slice(0, 2));
                        this.sumPkoWilla = first.length === 1 ? first[0].amount : 0;
                    },
                    error: () => (this.failed = true),
                });
        }
        if (!this.todayPending) {
            this.todayPending = true;
            this.coinageData
                .getTodaySpendings(date)
                .pipe(
                    takeUntilDestroyed(this.destroy),
                    finalize(() => (this.todayPending = false)),
                )
                .subscribe({
                    next: (rows) => {
                        // The spending endpoint filters to PLN and uses account 0 for an empty result.
                        const spending = rows.filter((row) => row.accountId !== 0 && Number.isFinite(row.balance));
                        this.today = this.group(spending.map((row) => ({ ...row, currencySymbol: row.currencySymbol || 'PLN' })));
                        this.todaySpendings = this.today.length === 1 ? this.today[0].amount : 0;
                        this.todayLoaded = true;
                        this.todayFailed = false;
                    },
                    error: () => (this.todayFailed = true),
                });
        }
    }

    public trackByAccountId(index: number, item: BalanceDTO) {
        return item.accountId;
    }
}
