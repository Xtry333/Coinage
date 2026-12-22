import { ComponentFixture, TestBed } from '@angular/core/testing';
import { of } from 'rxjs';

import { BalanceDTO } from '@app/interfaces';

import { CoinageDataService } from '../../../services/coinage.data-service';
import { DashboardCountersComponent } from './dashboard-counters.component';

describe('DashboardCountersComponent', () => {
    let component: DashboardCountersComponent;
    let fixture: ComponentFixture<DashboardCountersComponent>;
    let data: jest.Mocked<Pick<CoinageDataService, 'getBalanceForActiveAccounts' | 'getTodaySpendings'>>;

    const balances: BalanceDTO[] = [
        { accountId: 1, name: 'Savings', balance: 1000, currencySymbol: 'PLN' },
        { accountId: 2, name: 'Cash', balance: 500, currencySymbol: 'PLN' },
    ];

    beforeEach(async () => {
        data = {
            getBalanceForActiveAccounts: jest.fn().mockReturnValue(of(balances)),
            getTodaySpendings: jest.fn().mockReturnValue(of([{ balance: 25 }, { balance: 10 }])),
        };
        await TestBed.configureTestingModule({
            declarations: [DashboardCountersComponent],
            providers: [{ provide: CoinageDataService, useValue: data }],
        }).compileComponents();
    });

    beforeEach(() => {
        fixture = TestBed.createComponent(DashboardCountersComponent);
        component = fixture.componentInstance;
        fixture.detectChanges();
    });

    it('should create', () => {
        expect(component).toBeTruthy();
    });

    it('shows the returned account balances and their combined balance', () => {
        expect(component.balance).toEqual(balances);
        expect(component.sumPkoWilla).toBe(1500);
        expect(component.todaySpendings).toBe(35);
        expect(fixture.nativeElement.querySelectorAll('app-big-counter')).toHaveLength(4);
    });

    it('hides the empty spending placeholder returned by the API', () => {
        data.getTodaySpendings.mockReturnValue(of([{ accountId: 0, balance: 0, name: '', currencySymbol: '' }]));
        component.refreshData();
        fixture.detectChanges();
        expect(fixture.nativeElement.textContent).toContain('No spending data');
    });

    it('separates currencies', () => {
        data.getBalanceForActiveAccounts.mockReturnValue(of([balances[0], { ...balances[1], currencySymbol: 'EUR' }]));
        component.refreshData();
        expect(component.totals).toEqual([
            { currency: 'PLN', amount: 1000 },
            { currency: 'EUR', amount: 500 },
        ]);
    });

    it.each([
        { description: 'one visible account', visibleBalances: balances.slice(0, 1), expectedTotal: 1000 },
        { description: 'no visible accounts', visibleBalances: [], expectedTotal: 0 },
    ])('handles $description after archived accounts are excluded', ({ visibleBalances, expectedTotal }) => {
        data.getBalanceForActiveAccounts.mockReturnValue(of(visibleBalances));

        component.refreshData();
        fixture.detectChanges();

        expect(component.balance).toEqual(visibleBalances);
        expect(component.sumPkoWilla).toBe(expectedTotal);
        expect(component.todaySpendings).toBe(35);
        expect(fixture.nativeElement.querySelectorAll('app-big-counter')).toHaveLength(visibleBalances.length ? visibleBalances.length + 2 : 1);
    });
});
