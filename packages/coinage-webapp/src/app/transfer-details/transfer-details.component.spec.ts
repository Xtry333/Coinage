import { HttpClientTestingModule } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute } from '@angular/router';
import { RouterTestingModule } from '@angular/router/testing';
import { of } from 'rxjs';

import { TransferTypeEnum } from '@app/interfaces';

import { NumberInputDirective } from '../core/directives/number-input.directive';
import { MathAbsPipe } from '../pipes/math-abs.pipe';
import { CoinageDataService } from '../services/coinage.data-service';
import { TransferDetailsComponent } from './transfer-details.component';

describe('TransferDetailsComponent', () => {
    let component: TransferDetailsComponent;
    let fixture: ComponentFixture<TransferDetailsComponent>;

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [RouterTestingModule, HttpClientTestingModule, NumberInputDirective],
            declarations: [TransferDetailsComponent, MathAbsPipe],
            providers: [
                {
                    provide: ActivatedRoute,
                    useValue: {
                        paramMap: of({
                            get: () => {
                                return 1;
                            },
                        }),
                    },
                },
            ],
        }).compileComponents();
    });

    beforeEach(async () => {
        jest.spyOn(CoinageDataService.prototype, 'getTransferDetails').mockImplementation((id: number) =>
            Promise.resolve({
                id,
                amount: 123.1,
                type: TransferTypeEnum.OUTCOME,
                date: new Date('2021-05-16'),
                accountingDate: new Date('2021-05-16'),
                categoryPath: [],
                contractor: 'Abc',
                otherTransfers: [],
                name: '',
                description: null,
                categoryId: 1,
                contractorId: 1,
                originAccount: { name: 'Origin' },
                targetAccount: { name: 'Target' },
                tags: [],
                createdDate: new Date('2021-05-16'),
                editedDate: new Date('2021-05-16'),
                items: [],
                receipt: null,
                isPlanned: false,
                isRefundable: false,
                parentId: null,
                isInternal: false,
                isEthereal: false,
            } as any),
        );
        fixture = TestBed.createComponent(TransferDetailsComponent);
        component = fixture.componentInstance;
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
    });

    it('should create component and show page', () => {
        expect(component).toBeTruthy();
    });

    it('should show page', () => {});

    it('validates decimal split amounts before posting', async () => {
        const split = jest.spyOn(TestBed.inject(CoinageDataService), 'postSplitTransaction').mockResolvedValue({});
        component.shouldShowSplit = true;
        fixture.detectChanges();
        await fixture.whenStable();
        const amount: HTMLInputElement = fixture.nativeElement.querySelector('#amount');
        for (const text of ['', 'abc', '1.234', '1,2300000000000000000001', '-1', '123.10']) {
            amount.value = text;
            amount.dispatchEvent(new Event('input'));
            await fixture.whenStable();
            component.onClickSplitTransfer();
            expect(split).not.toHaveBeenCalled();
        }
        amount.value = '12,50';
        amount.dispatchEvent(new Event('input'));
        await fixture.whenStable();
        component.onClickSplitTransfer();
        expect(split).toHaveBeenCalledWith(component.transfer.id, expect.objectContaining({ amount: 12.5 }));
    });

    it('shows a nonempty description under the details with line breaks intact', () => {
        component.transfer.name = 'Shopping';
        component.transfer.description = 'First line.\nSecond line.';
        fixture.detectChanges();
        const description: HTMLElement = fixture.nativeElement.querySelector('app-section[header="Description"] p');
        expect(description.textContent).toBe('First line.\nSecond line.');
        expect(description.classList.contains('whitespace-pre-wrap')).toBe(true);
        expect(fixture.nativeElement.textContent).toContain('Shopping');
        expect(fixture.nativeElement.querySelector('textarea')).toBeNull();
    });

    it.each([null, ''])('hides an empty description (%p)', (description) => {
        component.transfer.description = description;
        fixture.detectChanges();
        expect(fixture.nativeElement.querySelector('app-section[header="Description"]')).toBeNull();
    });

    it('shows created and edited dates below the transfer tables', () => {
        const metadata: HTMLParagraphElement | null = fixture.nativeElement.querySelector('p.mt-4');

        expect(metadata?.textContent).toContain('Created:');
        expect(metadata?.textContent).toContain('Last edited:');
        expect(Array.from(metadata?.querySelectorAll('time') ?? []).map((time) => time.getAttribute('datetime'))).toEqual([
            new Date('2021-05-16').toJSON(),
            new Date('2021-05-16').toJSON(),
        ]);
    });
});
