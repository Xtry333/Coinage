import { HttpClientTestingModule } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { ActivatedRoute } from '@angular/router';
import { RouterTestingModule } from '@angular/router/testing';
import { NgSelectComponent, NgSelectModule } from '@ng-select/ng-select';
import { of } from 'rxjs';

import { ShoppingListItem, TransferDetailsDTO } from '@app/interfaces';

import { LinkedItemOptionsComponent } from '../components/linked-items/linked-item-options.component';
import { ButtonComponent } from '../core/button/button.component';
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
            imports: [RouterTestingModule, HttpClientTestingModule, NgSelectModule, ButtonComponent, NumberInputDirective],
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
        jest.spyOn(data, 'getContractorList').mockReturnValue(
            of([
                { id: 2, name: 'Market' },
                { id: 1, name: 'Bakery' },
            ]),
        );
        jest.spyOn(data, 'getAllAvailableAccounts').mockReturnValue(
            of([
                { id: 18, name: 'Wallet' },
                { id: 1, name: 'Cash' },
            ]),
        );
        jest.spyOn(data, 'getTransferDetails').mockResolvedValue(
            Object.assign(new TransferDetailsDTO(), {
                id: 3,
                name: 'Shopping',
                description: 'First line.\nSecond line.',
                amount: 10,
                categoryId: 1,
                date: new Date('2026-11-01'),
                originAccount: { id: 1, name: 'Cash' },
                targetAccount: { id: 2, name: 'Shop' },
                contractorId: 3,
                contractor: 'Closed Store',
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
        expect(component.contractors.map(({ name }) => name)).toEqual(['Bakery', 'Closed Store', 'Market']);
        const targetAccount = fixture.debugElement.query(By.css('ng-select[name="targetAccount"]')).injector.get(NgSelectComponent);
        expect(targetAccount.items().map(({ name }) => name)).toEqual(['Closed Store [Contractor]', 'Cash', 'Shop', 'Wallet']);
        expect(fixture.nativeElement.querySelector('#name').value).toBe('Shopping');
        expect(textarea.value).toBe('First line.\nSecond line.');
        expect(textarea.getAttribute('autocomplete')).toBe('off');
        textarea.value = 'Updated notes.\nSecond line.';
        textarea.dispatchEvent(new Event('input'));
        await fixture.whenStable();
        component.onClickSaveTransfer();
        expect(save.mock.calls[0][0]).toMatchObject({ name: 'Shopping', description: 'Updated notes.\nSecond line.', contractorId: 3 });
        textarea.value = '';
        textarea.dispatchEvent(new Event('input'));
        await fixture.whenStable();
        component.onClickSaveTransfer();
        expect(save.mock.calls[1][0].description).toBe('');
    });

    it('updates the default target label when the contractor changes and saves that option as null', async () => {
        const data = TestBed.inject(CoinageDataService);
        jest.spyOn(data, 'getCategoryList').mockReturnValue(of([]));
        jest.spyOn(data, 'getContractorList').mockReturnValue(
            of([
                { id: 1, name: 'Bakery' },
                { id: 2, name: 'Market' },
            ]),
        );
        jest.spyOn(data, 'getAllAvailableAccounts').mockReturnValue(
            of([
                { id: 3, name: 'Cash' },
                { id: 4, name: 'Savings' },
                { id: 17, name: 'Contractor account' },
            ]),
        );
        const save = jest.spyOn(data, 'postCreateSaveTransfer').mockReturnValue(of({}));
        jest.spyOn(TestBed.inject(NotificationService), 'error').mockReturnValue(0);
        component.initialData = { name: 'Shopping', amount: 10, categoryId: 1, originAccountId: 3, date: '2026-11-01' };

        fixture.detectChanges();
        await fixture.whenStable();
        const contractor = fixture.debugElement.query(By.css('ng-select[name="contractor"]')).injector.get(NgSelectComponent);
        const target = fixture.debugElement.query(By.css('ng-select[name="targetAccount"]')).injector.get(NgSelectComponent);
        expect(target.selectedItems[0].label).toBe('Contractor');

        contractor.select(contractor.itemsList.findItem(1));
        fixture.detectChanges();
        expect(target.selectedItems[0].label).toBe('Bakery [Contractor]');

        target.select(target.itemsList.findItem(4));
        contractor.select(contractor.itemsList.findItem(2));
        fixture.detectChanges();
        expect(target.selectedItems[0].label).toBe('Savings');
        expect(target.items().map(({ name }) => name)).toEqual(['Market [Contractor]', 'Cash', 'Savings']);

        target.select(target.itemsList.findItem(component.contractorTarget));
        await fixture.whenStable();
        component.onClickSaveTransfer();
        expect(save).toHaveBeenCalledWith(expect.objectContaining({ contractorId: 2, targetAccountId: null }));
    });

    it('places Date alongside Name, full-width tags after Category and the amount inside Summary', async () => {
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
        expect(dateField.previousElementSibling?.querySelector('#name')).not.toBeNull();
        expect(tagsField.previousElementSibling?.querySelector('ng-select[name="category"]')).not.toBeNull();
        expect(fixture.nativeElement.querySelector('form aside #amount')).not.toBeNull();
        expect(tagsField.parentElement).toBe(dateField.parentElement);
        expect(tagsField.parentElement?.classList.contains('fields')).toBe(true);
        expect(tagsField.classList.contains('wide')).toBe(true);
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
        component.shouldDisplayShoppingList = true;
        component.itemsInTransfer = [new ShoppingListItem(10, 'Product', 6, -0.5, -3, 0, 1)];
        expect(component.transferAmount).toBe(-3);
        expect(component.signedItemsTotal).toBe(-3);
        expect(component.isTransferAmountValid).toBe(false);
        component.onClickSaveTransfer();
        expect(create).not.toHaveBeenCalled();
        expect(edit).not.toHaveBeenCalled();
        expect(error).toHaveBeenCalledWith(expect.stringContaining('must be zero or positive'));
        expect(component.selectedTransferInputs).toMatchObject({ originAccountId: 1, targetAccountId: 17 });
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

        component.changeAutoUpdateAmount(true);
        component.itemsInTransfer[0].totalPrice = -4;
        component.onClickSaveTransfer();
        expect(save).not.toHaveBeenCalled();
        component.itemsInTransfer[0].totalPrice = 0;
        component.onClickSaveTransfer();
        expect(save.mock.calls[0][0]).toMatchObject({ amount: 0, originAccountId: 17, targetAccountId: 1 });
        component.itemsInTransfer[0].totalPrice = 2;
        component.onClickSaveTransfer();
        expect(save.mock.calls[1][0]).toMatchObject({ amount: 2, originAccountId: 17, targetAccountId: 1 });
    });

    it('saves mixed positive and negative product lines with a nonnegative calculated total', () => {
        const save = jest.spyOn(TestBed.inject(CoinageDataService), 'postCreateSaveTransfer').mockReturnValue(of({}));
        component.redirectAfterSave = false;
        component.selectedTransferInputs = { amount: 0, originAccountId: 1, targetAccountId: 17, date: '2026-11-27', name: 'Shopping' };
        component.shouldDisplayShoppingList = true;
        component.itemsInTransfer = [new ShoppingListItem(10, 'Product', 1, 5, 5, 0, 1), new ShoppingListItem(10, 'Product', 6, -0.5, -3, 0, 1)];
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
        expect(component.signedItemsTotal).toBe(9);

        component.itemsInTransfer[0].setDiscount = 2;
        expect(component.transferAmount).toBe(8);
        component.onClickSaveTransfer();
        expect(save.mock.calls[0][0].itemChanges.editedItems).toEqual([expect.objectContaining({ totalPrice: 10, setDiscount: 2 })]);
    });
});

describe('numeric transfer item drafts', () => {
    let fixture: ComponentFixture<CreateEditTransferComponent>;
    let component: CreateEditTransferComponent;
    let data: {
        getTransferDetails: jest.Mock;
        previewLinkedItems: jest.Mock;
        postCreateSaveTransfer: jest.Mock;
        postGranularSaveTransfer: jest.Mock;
    };

    beforeEach(async () => {
        data = {
            getTransferDetails: jest.fn(),
            previewLinkedItems: jest.fn().mockResolvedValue([[]]),
            postCreateSaveTransfer: jest.fn().mockReturnValue(of({})),
            postGranularSaveTransfer: jest.fn().mockReturnValue(of({})),
        };
        await TestBed.configureTestingModule({
            imports: [NgSelectModule, ButtonComponent, NumberInputDirective, LinkedItemOptionsComponent],
            declarations: [CreateEditTransferComponent, ItemShoppingListComponent],
            providers: [
                { provide: ActivatedRoute, useValue: { params: of({}) } },
                {
                    provide: CoinageDataService,
                    useValue: {
                        getCategoryList: () => of([]),
                        getContractorList: () => of([]),
                        getAllAvailableAccounts: () => of([{ id: 1, name: 'Cash', currency: { symbol: 'PLN' } }]),
                        getAllItems: () => Promise.resolve([]),
                        ...data,
                    },
                },
                { provide: NotificationService, useValue: { error: jest.fn(), push: jest.fn() } },
            ],
        }).compileComponents();
        fixture = TestBed.createComponent(CreateEditTransferComponent);
        component = fixture.componentInstance;
    });

    async function render(): Promise<void> {
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
        await fixture.whenStable();
    }

    async function enter(selector: string, value: string): Promise<void> {
        const input: HTMLInputElement = fixture.nativeElement.querySelector(selector);
        input.value = value;
        input.dispatchEvent(new Event('input'));
        await render();
    }

    it('includes a new companion in the amount field and updates it as the companion changes', async () => {
        data.previewLinkedItems.mockResolvedValue([
            [{ ruleId: 14, companionItemId: 43, name: 'Kaucja', quantityFactor: 1, unitPrice: 0.5, canAdd: true, autoAdd: true, existingLineIndices: [] }],
        ]);
        component.initialData = {
            name: 'Shopping',
            date: '2026-12-01',
            amount: 10,
            categoryId: 1,
            originAccountId: 1,
            items: [new ShoppingListItem(42, 'Soda', 2, 5, 10, 0, 1)],
        };
        await render();
        const amount: HTMLInputElement = fixture.nativeElement.querySelector('#amount');
        expect(component.signedItemsTotal).toBe(11);
        expect(amount.value).toBe('11');

        await enter('.quantity-input', '3');
        expect(amount.value).toBe('16,5');
        await enter('app-linked-item-options input[min="0"]', '0,75');
        await enter('app-linked-item-options input[min="0.000001"]', '4');
        expect(amount.value).toBe('18');
        component.onClickSaveTransfer();
        expect(data.postCreateSaveTransfer).toHaveBeenLastCalledWith(
            expect.objectContaining({
                amount: 18,
                amountMode: 'items',
                items: [expect.objectContaining({ linkedItems: [expect.objectContaining({ ruleId: 14, quantity: 4, unitPrice: 0.75 })] })],
            }),
        );

        fixture.nativeElement.querySelector('app-linked-item-options button').click();
        await render();
        expect(amount.value).toBe('15');
        fixture.nativeElement.querySelector('app-linked-item-options button').click();
        await render();
        expect(amount.value).toBe('16,5');

        await enter('#amount', '12');
        expect(fixture.nativeElement.querySelector('#overrideTotalCostOnChange').checked).toBe(false);
        await enter('.quantity-input', '4');
        expect(component.signedItemsTotal).toBe(22);
        expect(amount.value).toBe('12');
        component.onClickSaveTransfer();
        expect(data.postCreateSaveTransfer).toHaveBeenLastCalledWith(expect.objectContaining({ amount: 12, amountMode: 'manual' }));

        fixture.nativeElement.querySelector('#overrideTotalCostOnChange').click();
        await render();
        expect(amount.value).toBe('22');
    });

    it('updates the amount for saved companions and keeps an unlinked line in the subtotal until removed', async () => {
        TestBed.inject(ActivatedRoute).params = of({ id: '3' });
        data.getTransferDetails.mockResolvedValue(
            Object.assign(new TransferDetailsDTO(), {
                id: 3,
                name: 'Shopping',
                amount: 11,
                date: new Date('2026-12-01'),
                categoryId: 1,
                originAccount: { id: 1, name: 'Cash' },
                targetAccount: { id: 17, name: 'Shop' },
                items: [
                    { id: 42, itemName: 'Soda', amount: 2, unitPrice: 5, totalPrice: 10, setDiscount: 0, transferItemId: 5 },
                    {
                        id: 43,
                        itemName: 'Kaucja',
                        amount: 2,
                        unitPrice: 0.5,
                        totalPrice: 1,
                        setDiscount: 0,
                        transferItemId: 6,
                        parentTransferItemId: 5,
                        linkedQuantityFactor: 1,
                    },
                ],
            }),
        );
        await render();
        await render();
        const amount: HTMLInputElement = fixture.nativeElement.querySelector('#amount');
        expect(amount.value).toBe('11');
        expect(data.previewLinkedItems).not.toHaveBeenCalled();

        const product = '.shopping-item:first-child';
        const companion = '.shopping-item:nth-child(2)';
        await enter(`${product} .quantity-input`, '3');
        expect(amount.value).toBe('16,5');
        await enter(`${companion} .price-input`, '0,75');
        await enter(`${companion} .quantity-input`, '2');
        await enter(`${product} .quantity-input`, '4');
        expect(amount.value).toBe('21,5');

        fixture.nativeElement.querySelector(`${companion} .item-name button`).click();
        await render();
        expect(amount.value).toBe('21,5');
        component.onClickSaveTransfer();
        expect(data.postGranularSaveTransfer).toHaveBeenLastCalledWith(
            expect.objectContaining({
                amount: 21.5,
                amountMode: 'items',
                itemChanges: expect.objectContaining({
                    editedItems: expect.arrayContaining([
                        expect.objectContaining({ transferItemId: 6, parentTransferItemId: null, amount: 2, price: 0.75, totalPrice: 1.5 }),
                    ]),
                }),
            }),
        );

        fixture.nativeElement.querySelector(`${companion} button[aria-label="Remove item"]`).click();
        await render();
        expect(amount.value).toBe('20');
        component.onClickSaveTransfer();
        expect(data.postGranularSaveTransfer).toHaveBeenLastCalledWith(
            expect.objectContaining({ amount: 20, itemChanges: expect.objectContaining({ removedItemIds: [6] }) }),
        );
    });

    it('blocks the parent save for malformed optional line discounts, even when auto-total is off', async () => {
        component.initialData = {
            name: 'Shopping',
            date: '2026-11-01',
            amount: 10,
            categoryId: 1,
            items: [new ShoppingListItem(12, 'Milk', 2, 5, 10, 0, 1)],
        };
        component.shouldOverrideTotalCostOnChange = false;
        await render();
        await enter('.discount-input', '1,2.3');
        expect(component.selectedTransferInputs.amount).toBe(10);
        expect(component.areItemsValid).toBe(false);
        expect(fixture.nativeElement.querySelector('button[type="submit"]').disabled).toBe(true);
        component.onClickSaveTransfer();
        expect(data.postCreateSaveTransfer).not.toHaveBeenCalled();
        await enter('.discount-input', '');
        expect(component.areItemsValid).toBe(true);
        component.onClickSaveTransfer();
        expect(data.postCreateSaveTransfer).toHaveBeenCalledWith(expect.objectContaining({ amount: 10, items: [expect.objectContaining({ setDiscount: 0 })] }));
    });
});
