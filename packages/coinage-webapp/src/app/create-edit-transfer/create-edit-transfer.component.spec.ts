import { HttpClientTestingModule } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute } from '@angular/router';
import { RouterTestingModule } from '@angular/router/testing';
import { NgSelectModule } from '@ng-select/ng-select';
import { of } from 'rxjs';

import { ShoppingListItem, TransferDetailsDTO } from '@app/interfaces';

import { NumberInputDirective } from '../core/directives/number-input.directive';
import { CoinageDataService } from '../services/coinage.data-service';
import { NotificationService } from '../services/notification.service';
import { CreateEditTransferComponent } from './create-edit-transfer.component';
import { ItemShoppingListComponent } from './item-shopping-list/item-shopping-list.component';

describe('CreateEditTransferComponent', () => {
    let component: CreateEditTransferComponent;
    let fixture: ComponentFixture<CreateEditTransferComponent>;

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [RouterTestingModule, HttpClientTestingModule, NgSelectModule, NumberInputDirective],
            declarations: [CreateEditTransferComponent],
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
        fixture = TestBed.createComponent(CreateEditTransferComponent);
        component = fixture.componentInstance;
    });

    it('should create', () => {
        expect(component).toBeTruthy();
    });

    it('accepts both separators for the transfer amount and blocks malformed, empty and over-precise values', async () => {
        const data = TestBed.inject(CoinageDataService);
        TestBed.inject(ActivatedRoute).params = of({});
        jest.spyOn(component, 'todayInputFormat', 'get').mockReturnValue('2026-11-01');
        jest.spyOn(data, 'getCategoryList').mockResolvedValue([]);
        jest.spyOn(data, 'getContractorList').mockResolvedValue([]);
        jest.spyOn(data, 'getAllAvailableAccounts').mockResolvedValue([]);
        const save = jest.spyOn(data, 'postCreateSaveTransfer').mockReturnValue(of({}));
        jest.spyOn(TestBed.inject(NotificationService), 'error').mockReturnValue(0);
        component.initialData = { name: 'Shopping', amount: 12.5, categoryId: 1, date: '2026-11-01' };
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
        await fixture.whenStable();
        const amount: HTMLInputElement = fixture.nativeElement.querySelector('#amount');
        expect(amount.type).toBe('text');
        expect(amount.value).toBe('12,5');

        for (const text of ['12,345', '12.3.4', '']) {
            amount.value = text;
            amount.dispatchEvent(new Event('input'));
            await fixture.whenStable();
            fixture.detectChanges();
            expect(fixture.nativeElement.querySelector('button[type="submit"]').disabled).toBe(true);
            component.onClickSaveTransfer();
            expect(save).not.toHaveBeenCalled();
        }
        expect(component.selectedTransferInputs.amount).toBeNull();
        for (const text of ['12.50', '12,50']) {
            amount.value = text;
            amount.dispatchEvent(new Event('input'));
            await fixture.whenStable();
            fixture.detectChanges();
            expect(amount.value).toBe('12,50');
            expect(component.selectedTransferInputs.amount).toBe(12.5);
            component.onClickSaveTransfer();
        }
        expect(save).toHaveBeenCalledTimes(2);
        expect(save).toHaveBeenLastCalledWith(expect.objectContaining({ amount: 12.5 }));
    });

    it('loads, edits and clears the multiline description only for existing transfers', async () => {
        const data = TestBed.inject(CoinageDataService);
        TestBed.inject(ActivatedRoute).params = of({ id: '3' });
        jest.spyOn(component, 'todayInputFormat', 'get').mockReturnValue('2026-11-01');
        jest.spyOn(data, 'getCategoryList').mockResolvedValue([]);
        jest.spyOn(data, 'getContractorList').mockResolvedValue([]);
        jest.spyOn(data, 'getAllAvailableAccounts').mockResolvedValue([]);
        jest.spyOn(data, 'getTransferDetails').mockResolvedValue(
            Object.assign(new TransferDetailsDTO(), {
                id: 3,
                name: 'Shopping',
                description: 'First line.\nSecond line.',
                amount: 10,
                categoryId: 1,
                date: new Date('2026-11-01'),
                originAccount: { id: 1, name: 'Cash' },
                targetAccount: { id: 17, name: 'Shop' },
                items: [],
            }),
        );
        const save = jest.spyOn(data, 'postGranularSaveTransfer').mockReturnValue(of({}));
        component.redirectAfterSave = false;
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
        await fixture.whenStable();
        const textarea: HTMLTextAreaElement = fixture.nativeElement.querySelector('textarea#description');
        expect(fixture.nativeElement.querySelector('#name').value).toBe('Shopping');
        expect(textarea.value).toBe('First line.\nSecond line.');
        expect(textarea.getAttribute('autocomplete')).toBe('off');
        textarea.value = 'Updated notes.\nSecond line.';
        textarea.dispatchEvent(new Event('input'));
        await fixture.whenStable();
        component.onClickSaveTransfer();
        expect(save.mock.calls[0][0]).toMatchObject({ name: 'Shopping', description: 'Updated notes.\nSecond line.' });
        textarea.value = '';
        textarea.dispatchEvent(new Event('input'));
        await fixture.whenStable();
        component.onClickSaveTransfer();
        expect(save.mock.calls[1][0].description).toBe('');
    });

    it('places direct tags after Date in a single form grid column', async () => {
        const data = TestBed.inject(CoinageDataService);
        TestBed.inject(ActivatedRoute).params = of({});
        jest.spyOn(component, 'todayInputFormat', 'get').mockReturnValue('2026-11-01');
        jest.spyOn(data, 'getCategoryList').mockResolvedValue([]);
        jest.spyOn(data, 'getContractorList').mockResolvedValue([]);
        jest.spyOn(data, 'getAllAvailableAccounts').mockResolvedValue([]);

        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();

        const dateField: HTMLElement = fixture.nativeElement.querySelector('#date').parentElement;
        const tagsField: HTMLElement = fixture.nativeElement.querySelector('app-tag-selector').parentElement;
        expect(tagsField).toBe(dateField.nextElementSibling);
        expect(tagsField.parentElement).toBe(dateField.parentElement);
        expect(tagsField.parentElement?.classList.contains('lg:grid-cols-3')).toBe(true);
        expect(tagsField.classList.contains('col-span-1')).toBe(true);
        expect(tagsField.querySelector('app-tag-badges')).not.toBeNull();
        expect(fixture.nativeElement.querySelector('textarea#description')).toBeNull();

        component.selectedTransferInputs.amount = -1;
        fixture.detectChanges();
        expect(fixture.nativeElement.querySelector('[role="alert"]').textContent).toContain('Transfer amount must be zero or positive');
        expect(fixture.nativeElement.querySelector('button[type="submit"]').disabled).toBe(true);
        component.selectedTransferInputs.amount = 0;
        fixture.detectChanges();
        expect(fixture.nativeElement.querySelector('[role="alert"]')).toBeNull();
        expect(fixture.nativeElement.querySelector('button[type="submit"]').disabled).toBe(false);
    });

    it('shows one effective tag when direct and inherited assignments overlap', () => {
        const tag = { id: 1, name: 'Holiday', color: null };
        component.availableTags = [tag];
        component.selectedTransferInputs = { amount: 10, date: '2026-11-01', name: 'Test', tagIds: [1] };
        component.itemsInTransfer = [new ShoppingListItem(10, 'Sunscreen', 1, 10, 10, 0, 1, null, [tag])];
        expect(component.effectiveTags).toEqual([{ ...tag, isDirect: true, isInherited: true }]);

        component.selectedTransferInputs.tagIds = [];
        expect(component.effectiveTags).toEqual([{ ...tag, isDirect: false, isInherited: true }]);

        component.itemsInTransfer = [];
        expect(component.effectiveTags).toEqual([]);
    });

    it('saves only direct tag IDs, never inherited tags, in granular edits', () => {
        const data = TestBed.inject(CoinageDataService);
        const save = jest.spyOn(data, 'postGranularSaveTransfer').mockReturnValue(of({}));
        component.editMode = true;
        component.transferId = 3;
        component.redirectAfterSave = false;
        component.selectedTransferInputs = { amount: 10, date: '2026-11-01', name: 'Test', tagIds: [1, 1] };
        component.itemsInTransfer = [new ShoppingListItem(10, 'Milk', 1, 10, 10, 0, 1, 5, [{ id: 2, name: 'Food', color: null }])];

        component.onClickSaveTransfer();
        expect(save.mock.calls[0][0].tagIds).toEqual([1]);
        expect(save.mock.calls[0][0].tagIds).not.toContain(2);
    });

    it('detects a packaging-only edit between package versions', () => {
        const data = TestBed.inject(CoinageDataService);
        const save = jest.spyOn(data, 'postGranularSaveTransfer').mockReturnValue(of({}));
        component.editMode = true;
        component.transferId = 3;
        component.redirectAfterSave = false;
        component.selectedTransferInputs = { amount: 10, date: '2026-11-01', name: 'Test' };
        component.originalItemsInTransfer = [new ShoppingListItem(10, 'Cola', 1, 10, 10, 0, 1, 5, [], 41)];
        component.itemsInTransfer = [new ShoppingListItem(10, 'Cola', 1, 10, 10, 0, 1, 5, [], 42)];
        component.onClickSaveTransfer();
        expect(save.mock.calls[0][0].itemChanges.editedItems).toEqual([expect.objectContaining({ packagingId: 42 })]);
        expect(save.mock.calls[0][0].itemChanges.editedItems[0]).not.toHaveProperty('containerId');
    });

    it('sends gross prices and total set discounts when creating a transfer', () => {
        const data = TestBed.inject(CoinageDataService);
        const save = jest.spyOn(data, 'postCreateSaveTransfer').mockReturnValue(of({}));
        component.redirectAfterSave = false;
        component.selectedTransferInputs = { amount: 13, date: '2026-11-01', name: 'Milk' };
        component.itemsInTransfer = [new ShoppingListItem(10, 'Milk', 3, 5, 15, 2, 1)];

        component.onClickSaveTransfer();

        expect(save.mock.calls[0][0]).toMatchObject({
            name: 'Milk',
            amount: 13,
            items: [expect.objectContaining({ amount: 3, price: 5, totalPrice: 15, setDiscount: 2 })],
        });
        expect(save.mock.calls[0][0].description).toBeUndefined();
    });

    it.each([false, true])('blocks a negative calculated amount (edit: %s)', (editMode) => {
        const data = TestBed.inject(CoinageDataService);
        const create = jest.spyOn(data, 'postCreateSaveTransfer').mockReturnValue(of({}));
        const edit = jest.spyOn(data, 'postGranularSaveTransfer').mockReturnValue(of({}));
        const error = jest.spyOn(TestBed.inject(NotificationService), 'error').mockReturnValue(0);
        component.editMode = editMode;
        component.transferId = editMode ? 3 : 0;
        component.redirectAfterSave = false;
        component.selectedTransferInputs = { amount: 0, originAccountId: 1, targetAccountId: 17, date: '2026-11-27', name: 'Return' };
        component.itemsInTransfer = [new ShoppingListItem(10, 'Product', 6, -0.5, -3, 0, 1)];
        component.onTotalCostChanged(-3);
        expect(component.selectedTransferInputs.amount).toBe(-3);
        expect(component.signedItemsTotal).toBe(-3);
        expect(component.isTransferAmountValid).toBe(false);
        component.onClickSaveTransfer();
        expect(create).not.toHaveBeenCalled();
        expect(edit).not.toHaveBeenCalled();
        expect(error).toHaveBeenCalledWith(expect.stringContaining('must be zero or positive'));
        expect(component.selectedTransferInputs).toMatchObject({ amount: -3, originAccountId: 1, targetAccountId: 17 });
        expect(component.itemsInTransfer[0].price).toBe(-0.5);
    });

    it('preserves explicit incoming accounts when calculated totals cross zero during editing', async () => {
        const data = TestBed.inject(CoinageDataService);
        TestBed.inject(ActivatedRoute).params = of({ id: '3' });
        jest.spyOn(component, 'todayInputFormat', 'get').mockReturnValue('2026-11-27');
        jest.spyOn(data, 'getCategoryList').mockReturnValue(of([]));
        jest.spyOn(data, 'getContractorList').mockReturnValue(of([]));
        jest.spyOn(data, 'getAllAvailableAccounts').mockReturnValue(of([{ id: 1, name: 'Cash' }]));
        jest.spyOn(data, 'getTransferDetails').mockResolvedValue(
            Object.assign(new TransferDetailsDTO(), {
                id: 3,
                amount: 3,
                date: new Date('2026-11-27'),
                name: 'Return',
                categoryId: 1,
                originAccount: { id: 17, name: 'Shop' },
                targetAccount: { id: 1, name: 'Cash' },
                items: [{ id: 10, itemName: 'Product', amount: 6, unitPrice: -0.5, totalPrice: -3, setDiscount: 0, transferItemId: 5 }],
            }),
        );
        const save = jest.spyOn(data, 'postGranularSaveTransfer').mockReturnValue(of({}));
        component.redirectAfterSave = false;
        component.ngOnInit();
        await fixture.whenStable();
        expect(component.accounts).toContainEqual({ id: 17, name: 'Shop' });

        component.onTotalCostChanged(-4);
        component.onClickSaveTransfer();
        expect(save).not.toHaveBeenCalled();
        component.onTotalCostChanged(0);
        component.onClickSaveTransfer();
        expect(save.mock.calls[0][0]).toMatchObject({ amount: 0, originAccountId: 17, targetAccountId: 1 });
        component.onTotalCostChanged(2);
        component.onClickSaveTransfer();
        expect(save.mock.calls[1][0]).toMatchObject({ amount: 2, originAccountId: 17, targetAccountId: 1 });
    });

    it('saves mixed positive and negative product lines with a nonnegative calculated total', () => {
        const save = jest.spyOn(TestBed.inject(CoinageDataService), 'postCreateSaveTransfer').mockReturnValue(of({}));
        component.redirectAfterSave = false;
        component.selectedTransferInputs = { amount: 0, originAccountId: 1, targetAccountId: 17, date: '2026-11-27', name: 'Shopping' };
        component.itemsInTransfer = [new ShoppingListItem(10, 'Product', 1, 5, 5, 0, 1), new ShoppingListItem(10, 'Product', 6, -0.5, -3, 0, 1)];
        component.onTotalCostChanged(component.signedItemsTotal);
        component.onClickSaveTransfer();
        expect(save.mock.calls[0][0]).toMatchObject({ amount: 2, originAccountId: 1, targetAccountId: 17 });
        expect(save.mock.calls[0][0].items.map((item) => item.price)).toEqual([5, -0.5]);
    });

    it.each([3, 0])('detects a discount-only edit to %s when saving an existing transfer', (setDiscount) => {
        const data = TestBed.inject(CoinageDataService);
        const save = jest.spyOn(data, 'postGranularSaveTransfer').mockReturnValue(of({}));
        component.editMode = true;
        component.transferId = 3;
        component.redirectAfterSave = false;
        component.selectedTransferInputs = { amount: 10 - setDiscount, date: '2026-11-01', name: 'Milk' };
        component.originalItemsInTransfer = [new ShoppingListItem(10, 'Milk', 2, 5, 10, 2, 1, 5)];
        component.itemsInTransfer = [new ShoppingListItem(10, 'Milk', 2, 5, 10, setDiscount, 1, 5)];

        component.onClickSaveTransfer();

        expect(save.mock.calls[0][0].itemChanges).toMatchObject({
            addedItems: [],
            editedItems: [expect.objectContaining({ transferItemId: 5, totalPrice: 10, setDiscount })],
            removedItemIds: [],
        });
    });

    it('preserves the stored gross line price when loading and editing a discounted transfer', async () => {
        const data = TestBed.inject(CoinageDataService);
        const route = TestBed.inject(ActivatedRoute);
        route.params = of({ id: '3' });
        jest.spyOn(component, 'todayInputFormat', 'get').mockReturnValue('2026-11-01');
        jest.spyOn(data, 'getCategoryList').mockResolvedValue([]);
        jest.spyOn(data, 'getContractorList').mockResolvedValue([]);
        jest.spyOn(data, 'getAllAvailableAccounts').mockResolvedValue([]);
        jest.spyOn(data, 'getTransferDetails').mockResolvedValue(
            Object.assign(new TransferDetailsDTO(), {
                id: 3,
                amount: 9,
                date: new Date('2026-11-01'),
                name: 'Milk',
                categoryId: 1,
                originAccount: { id: 1, name: 'Cash' },
                targetAccount: { id: 2, name: 'Shop' },
                items: [{ id: 10, itemName: 'Milk', amount: 3, unitPrice: 3.33, totalPrice: 10, setDiscount: 1, transferItemId: 5 }],
            }),
        );
        const save = jest.spyOn(data, 'postGranularSaveTransfer').mockReturnValue(of({}));
        component.redirectAfterSave = false;

        component.ngOnInit();
        await fixture.whenStable();
        expect(component.itemsInTransfer[0]).toMatchObject({ price: 3.33, totalPrice: 10, setDiscount: 1 });

        component.itemsInTransfer[0].setDiscount = 2;
        component.onClickSaveTransfer();
        expect(save.mock.calls[0][0].itemChanges.editedItems).toEqual([expect.objectContaining({ totalPrice: 10, setDiscount: 2 })]);
    });
});

describe('numeric transfer item drafts', () => {
    it('blocks the parent save for malformed optional line discounts, even when auto-total is off', async () => {
        const save = jest.fn().mockReturnValue(of({}));
        await TestBed.configureTestingModule({
            imports: [NgSelectModule, NumberInputDirective],
            declarations: [CreateEditTransferComponent, ItemShoppingListComponent],
            providers: [
                { provide: ActivatedRoute, useValue: { params: of({}) } },
                {
                    provide: CoinageDataService,
                    useValue: {
                        getCategoryList: () => of([]),
                        getContractorList: () => of([]),
                        getAllAvailableAccounts: () => of([]),
                        getAllItems: () => Promise.resolve([]),
                        postCreateSaveTransfer: save,
                    },
                },
                { provide: NotificationService, useValue: { error: jest.fn(), push: jest.fn() } },
            ],
        }).compileComponents();
        const fixture = TestBed.createComponent(CreateEditTransferComponent);
        const component = fixture.componentInstance;
        component.initialData = {
            name: 'Shopping',
            date: '2026-11-01',
            amount: 10,
            categoryId: 1,
            items: [new ShoppingListItem(12, 'Milk', 2, 5, 10, 0, 1)],
        };
        component.shouldOverrideTotalCostOnChange = false;
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
        await fixture.whenStable();
        const discount: HTMLInputElement = fixture.nativeElement.querySelector('.discount-input');
        discount.value = '1,2.3';
        discount.dispatchEvent(new Event('input'));
        await fixture.whenStable();
        fixture.detectChanges();
        expect(component.selectedTransferInputs.amount).toBe(10);
        expect(component.areItemsValid).toBe(false);
        expect(fixture.nativeElement.querySelector('button[type="submit"]').disabled).toBe(true);
        component.onClickSaveTransfer();
        expect(save).not.toHaveBeenCalled();
        discount.value = '';
        discount.dispatchEvent(new Event('input'));
        await fixture.whenStable();
        fixture.detectChanges();
        expect(component.areItemsValid).toBe(true);
        component.onClickSaveTransfer();
        expect(save).toHaveBeenCalledWith(expect.objectContaining({ amount: 10, items: [expect.objectContaining({ setDiscount: 0 })] }));
    });
});
