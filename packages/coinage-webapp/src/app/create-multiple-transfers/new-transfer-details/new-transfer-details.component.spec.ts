import { HttpClientTestingModule } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute } from '@angular/router';
import { RouterTestingModule } from '@angular/router/testing';
import { of } from 'rxjs';

import { CoinageStorageService } from '../../core/services/storage-service/coinage-storage.service';
import { CoinageDataService } from '../../services/coinage.data-service';
import { NewTransferDetailsComponent } from './new-transfer-details.component';

describe('NewTransferDetailsComponent', () => {
    let component: NewTransferDetailsComponent;
    let fixture: ComponentFixture<NewTransferDetailsComponent>;

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [RouterTestingModule, HttpClientTestingModule],
            declarations: [NewTransferDetailsComponent],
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

    beforeEach(() => {
        fixture = TestBed.createComponent(NewTransferDetailsComponent);
        component = fixture.componentInstance;
    });

    it('should create', () => {
        expect(component).toBeTruthy();
    });

    it('clears a last-used contractor that is no longer available for new transfers', () => {
        const data = TestBed.inject(CoinageDataService);
        jest.spyOn(data, 'getContractorList').mockReturnValue(of([{ id: 1, name: 'Bakery' }]));
        jest.spyOn(data, 'getAllAvailableAccounts').mockReturnValue(of([]));
        jest.spyOn(TestBed.inject(CoinageStorageService), 'getNumber').mockReturnValue(2);
        const emit = jest.spyOn(component.detailsChanged, 'emit');

        component.ngOnInit();

        expect(component.contractors.map(({ id }) => id)).toEqual([1]);
        expect(emit).toHaveBeenCalledWith(expect.objectContaining({ contractorId: undefined }));
    });
});
