import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { DomSanitizer } from '@angular/platform-browser';
import { NgSelectModule } from '@ng-select/ng-select';
import { of, Subject } from 'rxjs';

import { ContractorDTO, ItemPackagingDTO, NormalizedReceiptItemDTO, roundMoney } from '@app/interfaces';

import { PackagingSelectorComponent } from '../../components/packaging-selector/packaging-selector.component';
import { NumberInputDirective } from '../../core/directives/number-input.directive';
import { CoinageDataService } from '../../services/coinage.data-service';
import { NotificationService } from '../../services/notification.service';
import { ReceiptAiReviewComponent } from './receipt-ai-review.component';

describe('signed receipt review', () => {
    function setup(contractorId: number | null = null, getContractorList = jest.fn(() => of<ContractorDTO[]>([{ id: 1, name: 'Bakery' }]))) {
        const confirmReceipt = jest.fn().mockResolvedValue({});
        const previewLinkedItems = jest.fn().mockResolvedValue([[], []]);
        const data = {
            getAllAvailableAccounts: () => of([{ id: 1, name: 'Cash' }]),
            getContractorList,
            confirmReceipt,
            previewLinkedItems,
        } as unknown as CoinageDataService;
        const notifications = { push: jest.fn() };
        const component = new ReceiptAiReviewComponent(data, notifications as unknown as NotificationService, {} as HttpClient, {} as DomSanitizer);
        const base: NormalizedReceiptItemDTO = {
            itemId: 10,
            isNew: false,
            name: 'Kaucja',
            brand: null,
            categoryId: 2,
            price: 0.5,
            quantity: 4,
            suggestedPackaging: null,
            availablePackaging: [],
            packagingConfidence: 'none',
            needsPackagingConfirmation: false,
        };
        component.receiptId = 4;
        component.aiData = {
            raw: {},
            normalized: {
                date: '2026-11-27',
                contractorId,
                contractorName: contractorId == null ? null : 'Saved match',
                isNewContractor: false,
                items: [base, { ...base, price: -0.5, quantity: 6 }],
            },
        };
        component.ngOnInit();
        return { component, confirmReceipt, notifications, previewLinkedItems };
    }

    it.each([
        { match: 1, name: 'Bakery', contractorId: 1 },
        { match: 2, name: 'Saved match', contractorId: null },
    ])('only assigns a receipt match still available for new transfers: $match', async ({ match, name, contractorId }) => {
        const { component, confirmReceipt } = setup(match);
        component.selectedOriginAccountId = 1;
        component.items[1].included = false;

        await Promise.resolve();
        expect(component.contractorName).toBe(name);
        await component.onConfirm();
        expect(confirmReceipt).toHaveBeenCalledWith(4, expect.objectContaining({ contractorId }));
    });

    it('loads accounts independently and preserves the contractor match when a failed check is retried', async () => {
        const pending = new Subject<ContractorDTO[]>();
        const getContractorList = jest
            .fn()
            .mockReturnValueOnce(pending)
            .mockReturnValueOnce(of([{ id: 1, name: 'Bakery' }]));
        const { component, confirmReceipt } = setup(1, getContractorList);
        component.selectedOriginAccountId = 1;
        component.items[1].included = false;

        expect(component.accounts).toEqual([{ id: 1, name: 'Cash' }]);
        await component.onConfirm();
        expect(confirmReceipt).not.toHaveBeenCalled();

        pending.error(new Error('Unavailable'));
        await Promise.resolve();
        expect(component.contractorLookup).toBe('failed');
        await component.onConfirm();
        expect(confirmReceipt).not.toHaveBeenCalled();

        await component.loadContractor();
        await component.onConfirm();
        expect(confirmReceipt).toHaveBeenCalledWith(4, expect.objectContaining({ contractorId: 1 }));
    });

    it.each([4, 6])('keeps repeated signed lines with nonnegative totals (returned quantity: %s)', async (returnedQuantity) => {
        const { component, confirmReceipt } = setup();
        component.items[0].quantity = 6;
        component.onQtyChange(component.items[0]);
        component.items[1].quantity = returnedQuantity;
        component.onQtyChange(component.items[1]);
        expect(component.totalAmount).toBe((6 - returnedQuantity) * 0.5);
        component.selectedOriginAccountId = 1;
        await component.onConfirm();
        expect(confirmReceipt).toHaveBeenCalledWith(
            4,
            expect.objectContaining({
                originAccountId: 1,
                items: [
                    expect.objectContaining({ itemId: 10, price: 0.5, quantity: 6 }),
                    expect.objectContaining({ itemId: 10, price: -0.5, quantity: returnedQuantity }),
                ],
            }),
        );
    });

    it('blocks a negative receipt total', async () => {
        const { component, confirmReceipt, notifications } = setup();
        component.selectedOriginAccountId = 1;
        await component.onConfirm();
        expect(confirmReceipt).not.toHaveBeenCalled();
        expect(component.selectedOriginAccountId).toBe(1);
        expect(component.totalAmount).toBe(-1);
        expect(notifications.push).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining('cannot have negative totals') }));
    });

    it.each(['quantity', 'price', '_total'] as const)('blocks a cleared %s without coercing it to zero', async (field) => {
        const { component, confirmReceipt } = setup();
        component.selectedOriginAccountId = 1;
        component.items[1].included = false;
        const item = component.items[0];
        item[field] = null;
        if (field === 'quantity') component.onQtyChange(item);
        else if (field === 'price') component.onPriceChange(item);
        else component.onTotalChange(item);
        expect(item[field]).toBeNull();
        expect(component.hasInvalidItems).toBe(true);
        await component.onConfirm();
        expect(confirmReceipt).not.toHaveBeenCalled();
    });

    it('updates receipt calculations after comma input and blocks over-precise drafts until corrected or excluded', async () => {
        const { component: initialized, confirmReceipt, notifications } = setup();
        await TestBed.configureTestingModule({
            imports: [NumberInputDirective, NgSelectModule],
            declarations: [ReceiptAiReviewComponent],
            providers: [
                { provide: CoinageDataService, useValue: { getAllAvailableAccounts: () => of([]), confirmReceipt } },
                { provide: NotificationService, useValue: notifications },
            ],
        }).compileComponents();
        const fixture = TestBed.createComponent(ReceiptAiReviewComponent);
        const component = fixture.componentInstance;
        component.aiData = initialized.aiData;
        component.receiptId = 4;
        component.selectedOriginAccountId = 1;
        fixture.detectChanges();
        await fixture.whenStable();
        const inputs: HTMLInputElement[] = Array.from(fixture.nativeElement.querySelectorAll('input[coinageNumber]'));
        const [quantity, price, total] = inputs;
        price.value = '0.000001';
        price.dispatchEvent(new Event('input'));
        quantity.value = '420,5';
        quantity.dispatchEvent(new Event('input'));
        await fixture.whenStable();
        fixture.detectChanges();
        await fixture.whenStable();
        expect(component.items[0]).toMatchObject({ price: 0.000001, quantity: 420.5, _total: 0 });
        expect(price.value).toBe('0,000001');
        expect(total.value).toBe('0');
        quantity.value = '';
        quantity.dispatchEvent(new Event('input'));
        await fixture.whenStable();
        fixture.detectChanges();
        expect(component.items[0]._total).toBeNull();
        expect(component.hasInvalidItems).toBe(true);
        quantity.value = '420,5';
        quantity.dispatchEvent(new Event('input'));
        price.value = '0,1234567';
        price.dispatchEvent(new Event('input'));
        await fixture.whenStable();
        fixture.detectChanges();
        expect(component.items[0].price).toBe(0.1234567);
        await component.onConfirm();
        expect(confirmReceipt).not.toHaveBeenCalled();
        component.toggleItem(component.items[0]);
        component.items[1].price = 5;
        component.onPriceChange(component.items[1]);
        fixture.detectChanges();
        await fixture.whenStable();
        expect(component.hasInvalidItems).toBe(false);
        await component.onConfirm();
        expect(confirmReceipt).toHaveBeenCalled();
    });

    it.each([false, true])('preselects a suggested package only when confirmation is not required: %s', (needsPackagingConfirmation) => {
        const { component } = setup();
        const item = component.aiData.normalized.items[0];
        item.suggestedPackaging = { packagingId: 42, name: 'Bottle', measurements: [{ kind: 'volume', value: 500, unit: 'ml' }], lastUnitPrice: 3 };
        item.needsPackagingConfirmation = needsPackagingConfirmation;
        component.ngOnInit();
        expect(component.items[0].packagingId).toBe(needsPackagingConfirmation ? undefined : 42);
    });

    it('does not silently save an unresolved migrated packaging suggestion as a loose purchase', async () => {
        const { component, confirmReceipt, notifications } = setup();
        component.selectedOriginAccountId = 1;
        component.items[1].included = false;
        component.items[0].needsPackagingConfirmation = true;
        await component.onConfirm();
        expect(confirmReceipt).not.toHaveBeenCalled();
        expect(notifications.push).toHaveBeenCalledWith(
            expect.objectContaining({ message: expect.stringContaining('Select packaging or explicitly choose no packaging') }),
        );
        expect(component.isSubmitting).toBe(false);
    });

    it.each([null, { id: 42 } as ItemPackagingDTO])('accepts an explicit packaging decision: %p', async (packaging) => {
        const { component, confirmReceipt } = setup();
        component.selectedOriginAccountId = 1;
        component.items[1].included = false;
        const item = component.items[0];
        item.needsPackagingConfirmation = true;
        component.onPackagingChanged(item, packaging);
        await component.onConfirm();
        expect(confirmReceipt).toHaveBeenCalledWith(
            4,
            expect.objectContaining({ items: expect.arrayContaining([expect.objectContaining({ included: true, packagingId: packaging?.id ?? null })]) }),
        );
    });

    it('does not require a packaging decision for excluded lines', async () => {
        const { component, confirmReceipt } = setup();
        component.selectedOriginAccountId = 1;
        component.items[1].included = false;
        component.items[1].needsPackagingConfirmation = true;
        await component.onConfirm();
        expect(confirmReceipt).toHaveBeenCalled();
    });

    it('converts an OCR quantity and rate to the confirmed variable package unit, preserving the total', async () => {
        const { component, confirmReceipt } = setup();
        component.selectedOriginAccountId = 1;
        component.items[1].included = false;
        const item = component.items[0];
        Object.assign(item, { quantity: 420, quantityUnit: 'g', price: 0.018, needsPackagingConfirmation: true });
        component.onQtyChange(item);
        expect(item._total).toBe(7.56);
        component.onPackagingChanged(item, { id: 42, quantityUnit: 'kg' } as ItemPackagingDTO);
        expect(item).toMatchObject({ packagingId: 42, quantityUnit: 'kg', quantity: 0.42, price: 18, _total: 7.56 });
        await component.onConfirm();
        expect(confirmReceipt).toHaveBeenCalledWith(
            4,
            expect.objectContaining({
                items: expect.arrayContaining([expect.objectContaining({ quantity: 0.42, price: 18, quantityUnit: 'kg', packagingId: 42 })]),
            }),
        );
    });

    it('retains sub-cent rates when calculating a variable unit price from the line total', () => {
        const { component } = setup();
        const item = component.items[0];
        Object.assign(item, { quantity: 420, quantityUnit: 'g', price: 1, _total: 7.56, _lastEdited: 'price' });
        component.onTotalChange(item);
        expect(item.price).toBe(0.018);
    });

    it.each([10.12, -10.12])('rejects a lossy package conversion without changing any purchase fields at rate %s', (price) => {
        const { component, notifications } = setup();
        const item = component.items[0];
        Object.assign(item, { packagingId: 7, quantityUnit: 'm3', quantity: 1, price, _total: price });
        const before = { ...item };
        component.onPackagingChanged(item, { id: 8, quantityUnit: 'ml' } as ItemPackagingDTO);
        expect(item).toEqual(before);
        expect(notifications.push).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining('six-decimal precision') }));
    });

    it('submits the original displayed amount after rejecting a lossy package conversion', async () => {
        const { component, confirmReceipt } = setup();
        component.selectedOriginAccountId = 1;
        component.items[1].included = false;
        const item = component.items[0];
        Object.assign(item, { packagingId: 7, quantityUnit: 'm3', quantity: 1, price: 10.12, _total: 10.12 });
        component.onPackagingChanged(item, { id: 8, quantityUnit: 'ml' } as ItemPackagingDTO);
        await component.onConfirm();
        const submitted = confirmReceipt.mock.calls[0][1].items[0];
        expect(submitted).toMatchObject({ packagingId: 7, quantityUnit: 'm3', quantity: 1, price: 10.12 });
        expect(roundMoney(submitted.quantity * submitted.price)).toBe(component.totalAmount);
    });

    it.each([null, 'l'])('rejects fixed or incompatible variable packaging for a weighed receipt: %p', (quantityUnit) => {
        const { component, notifications } = setup();
        const item = component.items[0];
        Object.assign(item, { quantityUnit: 'g', quantity: 420, price: 0.018, _total: 7.56, needsPackagingConfirmation: true });
        const before = { ...item };
        component.onPackagingChanged(item, { id: 42, quantityUnit } as ItemPackagingDTO);
        expect(item).toEqual(before);
        expect(component.hasUnconfirmedPackaging).toBe(true);
        expect(notifications.push).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining('compatible quantity unit') }));
    });

    it('keeps a weighed receipt unresolved when inline creation supplies a fixed bag', () => {
        const { component } = setup();
        const item = component.items[0];
        Object.assign(item, { quantityUnit: 'g', quantity: 420, price: 0.018, _total: 7.56, needsPackagingConfirmation: true });
        const picker = new PackagingSelectorComponent({ getItemPackaging: jest.fn().mockResolvedValue([]) } as unknown as CoinageDataService);
        picker.itemId = 10;
        picker.quantityUnit = 'g';
        picker.purchase = { quantity: 420, price: 0.018, quantityUnit: 'g' };
        picker.packagingChange.subscribe((packaging) => component.onPackagingChanged(item, packaging));
        picker.onCreated({
            id: 42,
            itemId: 10,
            name: '500 g bag',
            measurements: [{ kind: 'mass', value: 500, unit: 'g' }],
            quantityUnit: null,
            isArchived: false,
            isPreferred: false,
        });
        expect(picker.selectionError).toContain('compatible quantity unit');
        expect(item).toMatchObject({ quantityUnit: 'g', quantity: 420, price: 0.018 });
        expect(item.packagingId).toBeUndefined();
        expect(component.hasUnconfirmedPackaging).toBe(true);
    });

    it('preserves the numeric basis across clearing and reselecting a variable package', async () => {
        const { component, confirmReceipt } = setup();
        component.selectedOriginAccountId = 1;
        component.items[1].included = false;
        const item = component.items[0];
        Object.assign(item, { packagingId: 7, quantityUnit: 'kg', quantity: 0.42, price: 18, _total: 7.56 });
        component.onPackagingChanged(item, null);
        expect(item).toMatchObject({ packagingId: null, quantityUnit: 'kg', quantity: 0.42, price: 18 });
        component.onPackagingChanged(item, { id: 8, quantityUnit: 'g' } as ItemPackagingDTO);
        expect(item).toMatchObject({ packagingId: 8, quantityUnit: 'g', quantity: 420, price: 0.018, _total: 7.56 });
        await component.onConfirm();
        expect(confirmReceipt.mock.calls[0][1].items[0]).toMatchObject({ packagingId: 8, quantityUnit: 'g', quantity: 420, price: 0.018 });
    });

    it('keeps linked items aware of a measured quantity when saving a receipt line without packaging', async () => {
        const { component, confirmReceipt, previewLinkedItems } = setup();
        component.accounts[0].currency = { symbol: 'PLN' };
        component.selectedOriginAccountId = 1;
        component.items[1].included = false;
        const item = component.items[0];
        Object.assign(item, { quantityUnit: 'kg', quantity: 0.42, price: 18, _total: 7.56, needsPackagingConfirmation: true });
        component.onPackagingChanged(item, null);
        expect(previewLinkedItems.mock.calls[0][0].lines[0]).toMatchObject({ packagingId: null, quantityUnit: null, quantityIsMeasured: true });
        await Promise.resolve();
        await component.onConfirm();
        expect(item.quantityUnit).toBe('kg');
        expect(confirmReceipt.mock.calls[0][1].items[0]).toMatchObject({
            packagingId: null,
            quantityUnit: null,
            quantityIsMeasured: true,
            quantity: 0.42,
            price: 18,
        });
    });

    it('displays the API rejection when a category total is negative despite a positive receipt total', async () => {
        const { component, confirmReceipt, notifications } = setup();
        component.items[0].price = 5;
        component.onPriceChange(component.items[0]);
        component.selectedOriginAccountId = 1;
        const message = 'Transfer amount must not be negative. Use an explicit refund for returns.';
        confirmReceipt.mockRejectedValue(new HttpErrorResponse({ status: 400, error: { message } }));
        await component.onConfirm();
        expect(notifications.push).toHaveBeenCalledWith({ title: 'Error', message });
        expect(component.isSubmitting).toBe(false);
    });

    it('can change the total of a negative-price line', () => {
        const { component } = setup();
        const item = component.items[1];
        component.onQtyChange(item);
        item._total = -4;
        component.onTotalChange(item);
        expect(item.quantity).toBe(8);
        expect(item.price).toBe(-0.5);
        item._total = 4;
        component.onTotalChange(item);
        expect(item.quantity).toBe(8);
        expect(item.price).toBe(0.5);
    });
});
