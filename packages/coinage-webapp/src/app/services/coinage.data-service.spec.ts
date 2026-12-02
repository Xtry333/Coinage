import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';

import { CoinageDataService } from './coinage.data-service';

describe('CoinageDataService', () => {
    let service: CoinageDataService;

    beforeEach(() => {
        TestBed.configureTestingModule({
            imports: [HttpClientTestingModule],
            providers: [],
        });
        service = TestBed.inject(CoinageDataService);
    });

    afterEach(() => TestBed.inject(HttpTestingController).verify());

    it('should be created', () => {
        expect(service).toBeTruthy();
    });

    it('loads the packaging-only catalog endpoint', () => {
        const received = jest.fn();
        service.getItemsWithPackaging().subscribe(received);
        const request = TestBed.inject(HttpTestingController).expectOne('/api/items/all/with-packaging');
        expect(request.request.method).toBe('GET');
        const rows = [{ id: 10, name: 'Milk', tags: [], packagingId: 3, packagingName: 'Bottle', packagingMeasurements: [] }];
        request.flush(rows);
        expect(received).toHaveBeenCalledWith(rows);
    });

    it('deletes packaging through the item-scoped endpoint', async () => {
        const pending = service.deleteItemPackaging(10, 3);
        const request = TestBed.inject(HttpTestingController).expectOne('/api/items/10/packaging/3');
        expect(request.request.method).toBe('DELETE');
        request.flush({ message: 'Packaging deleted.' });
        expect(await pending).toEqual({ message: 'Packaging deleted.' });
    });

    it.each([false, true])('saves package edits with historical correction options only when requested: %p', async (correcting) => {
        const input = {
            name: 'Can',
            weight: null,
            weightUnit: null,
            volume: 350,
            volumeUnit: 'ml',
            itemCount: 1,
            barcode: null,
            ...(correcting ? { correctExistingPackaging: true, acknowledgeHistoricalImpact: true } : {}),
        };
        const pending = service.saveItemPackaging(10, input, 3);
        const request = TestBed.inject(HttpTestingController).expectOne('/api/items/10/packaging/3');
        expect(request.request.method).toBe('PUT');
        expect(request.request.body).toEqual(input);
        const response = { ...input, id: correcting ? 3 : 4, itemId: 10, isArchived: false, isPreferred: false };
        request.flush(response);
        expect(await pending).toEqual(response);
    });
});
