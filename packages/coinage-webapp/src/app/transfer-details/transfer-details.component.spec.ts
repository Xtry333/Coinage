import { HttpClientTestingModule } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute } from '@angular/router';
import { RouterTestingModule } from '@angular/router/testing';
import { of } from 'rxjs';

import { TransferTypeEnum } from '@app/interfaces';

import { MathAbsPipe } from '../pipes/math-abs.pipe';
import { CoinageDataService } from '../services/coinage.data-service';
import { TransferDetailsComponent } from './transfer-details.component';

describe('TransferDetailsComponent', () => {
    let component: TransferDetailsComponent;
    let fixture: ComponentFixture<TransferDetailsComponent>;

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [RouterTestingModule, HttpClientTestingModule],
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
                description: '',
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
        jest.spyOn(CoinageDataService.prototype, 'getContainerList').mockReturnValue(of([]));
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
