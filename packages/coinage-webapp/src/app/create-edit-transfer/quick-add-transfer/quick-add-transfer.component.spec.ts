import { HttpErrorResponse } from '@angular/common/http';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { ActivatedRoute } from '@angular/router';
import { NgSelectComponent, NgSelectModule } from '@ng-select/ng-select';
import { of, Subject, throwError } from 'rxjs';

import { BaseResponseDTO, ItemPackagingDTO, TransferWithItemDetailsDTO } from '@app/interfaces';

import { LinkedItemOptionsComponent } from '../../components/linked-items/linked-item-options.component';
import { PackagingSelectorComponent } from '../../components/packaging-selector/packaging-selector.component';
import { DialogNgSelectDirective } from '../../core/directives/dialog-ng-select.directive';
import { NumberInputDirective } from '../../core/directives/number-input.directive';
import { CoinageStorageService } from '../../core/services/storage-service/coinage-storage.service';
import { CoinageDataService } from '../../services/coinage.data-service';
import { NotificationService } from '../../services/notification.service';
import { CreateEditTransferComponent } from '../create-edit-transfer.component';
import { ItemShoppingListComponent } from '../item-shopping-list/item-shopping-list.component';
import { QuickAddTransferComponent, QuickAddTransferContext } from './quick-add-transfer.component';

describe('Quick Add transfer', () => {
    let fixture: ComponentFixture<QuickAddTransferComponent>;
    let component: QuickAddTransferComponent;
    let data: {
        getItemDetails: jest.Mock;
        getItemPackaging: jest.Mock;
        getTransferDetails: jest.Mock;
        getPurchaseMergeTargets: jest.Mock;
        postCreateSaveTransfer: jest.Mock;
        postMergePurchase: jest.Mock;
        previewLinkedItems: jest.Mock;
    };

    beforeAll(() => {
        // jsdom does not implement native modal methods.
        Object.defineProperty(HTMLDialogElement.prototype, 'showModal', { configurable: true, value: jest.fn() });
    });

    afterAll(() => {
        Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal');
    });

    function variant(id: number, quantityUnit: string | null, flags: Partial<ItemPackagingDTO> = {}): ItemPackagingDTO {
        return { id, itemId: 42, name: quantityUnit ?? `Box ${id}`, quantityUnit, isPreferred: false, isArchived: false, ...flags } as ItemPackagingDTO;
    }

    function purchase(packagingId: number | null, unitPrice: number, fields: Partial<TransferWithItemDetailsDTO> = {}) {
        return {
            transferId: 31,
            transferItemId: 37,
            packagingId,
            packagingQuantityUnit: null,
            unitPrice,
            quantity: 1,
            originAccountId: 1,
            transferContractorId: 5,
            transferContractorName: 'Market',
            currencySymbol: 'PLN',
            isPurchase: true,
            date: new Date('2026-11-20'),
            ...fields,
        };
    }

    beforeEach(async () => {
        data = {
            getItemDetails: jest.fn(),
            getItemPackaging: jest.fn(),
            getTransferDetails: jest.fn(),
            getPurchaseMergeTargets: jest.fn().mockReturnValue(of([])),
            postCreateSaveTransfer: jest.fn(),
            postMergePurchase: jest.fn(),
            previewLinkedItems: jest.fn().mockResolvedValue([[]]),
        };
        await TestBed.configureTestingModule({
            imports: [NgSelectModule, DialogNgSelectDirective, NumberInputDirective, LinkedItemOptionsComponent],
            declarations: [QuickAddTransferComponent, CreateEditTransferComponent, ItemShoppingListComponent, PackagingSelectorComponent],
            providers: [
                { provide: ActivatedRoute, useValue: { params: of({ id: '42' }) } },
                {
                    provide: CoinageDataService,
                    useValue: {
                        ...data,
                        getAllAvailableAccounts: () =>
                            of([
                                { id: 2, name: 'Savings', currency: { symbol: 'EUR' } },
                                { id: 1, name: 'Cash', currency: { symbol: 'PLN' } },
                            ]),
                        getContractorList: () =>
                            of([
                                { id: 5, name: 'Market' },
                                { id: 6, name: 'Bakery' },
                            ]),
                        getCategoryList: () => of([{ id: 8, name: 'Groceries' }]),
                        getAllItems: () => Promise.resolve([]),
                    },
                },
                { provide: NotificationService, useValue: { push: jest.fn(), error: jest.fn() } },
            ],
        }).compileComponents();
        fixture = TestBed.createComponent(QuickAddTransferComponent);
        component = fixture.componentInstance;
    });

    async function render(): Promise<void> {
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
        await fixture.whenStable();
    }

    async function open(variants: ItemPackagingDTO[], history: object[], context: Omit<QuickAddTransferContext, 'itemId'> = {}): Promise<void> {
        data.getItemDetails.mockResolvedValue({
            id: 42,
            itemName: 'Apples',
            categoryId: 8,
            tags: [{ id: 9, name: 'Fruit' }],
            transfersWithItems: history,
        });
        data.getItemPackaging.mockResolvedValue(variants);
        fixture.componentRef.setInput('context', { itemId: 42, ...context });
        await render();
        await render();
        fixture.nativeElement.querySelector('dialog').close = jest.fn();
    }

    function selector(): PackagingSelectorComponent {
        return fixture.debugElement.query(By.directive(PackagingSelectorComponent)).componentInstance;
    }

    async function enter(id: string, value: string): Promise<void> {
        const input = fixture.nativeElement.querySelector(`#quick-transfer-${id}`);
        input.value = value;
        input.dispatchEvent(new Event('input'));
        await render();
    }

    it('never applies another fixed-package price, and submits a single 39.98 PLN purchase', async () => {
        await open([variant(11, null, { isPreferred: true }), variant(12, null)], [purchase(12, 4.49)]);
        expect(component.accounts.map(({ name }) => name)).toEqual(['Cash', 'Savings']);
        expect(component.contractors.map(({ name }) => name)).toEqual(['Bakery', 'Market']);
        const saved = jest.spyOn(component.saved, 'emit');
        const storage = TestBed.inject(CoinageStorageService);
        const pending = new Subject<BaseResponseDTO>();
        data.postCreateSaveTransfer.mockReturnValue(pending);
        expect(component.packagingId).toBe(11);
        expect(component.price).toBeNull();
        expect(fixture.nativeElement.querySelector('button[type="submit"]').disabled).toBe(true);

        await enter('price', '19.99');
        fixture.nativeElement.querySelector('[aria-label="Add one package"]').click();
        await render();
        const form = fixture.nativeElement.querySelector('form');
        form.dispatchEvent(new Event('submit'));
        form.dispatchEvent(new Event('submit'));
        expect(data.postCreateSaveTransfer).toHaveBeenCalledTimes(1);
        expect(data.postCreateSaveTransfer).toHaveBeenCalledWith(
            expect.objectContaining({
                amount: 39.98,
                originAccountId: 1,
                tagIds: [],
                items: [expect.objectContaining({ id: 42, packagingId: 11, amount: 2, price: 19.99, totalPrice: 39.98 })],
            }),
        );
        expect(storage.setNumber).not.toHaveBeenCalled();
        pending.next({ insertedId: 45 });
        pending.complete();
        expect(saved).toHaveBeenCalledWith(45);
        expect(storage.setNumber).toHaveBeenCalledWith('lastUsedAccountId', 1);
    });

    it.each([false, true])('updates the subtotal for a multipack companion (removed by user: %s)', async (removed) => {
        data.previewLinkedItems.mockResolvedValue([
            [{ ruleId: 14, companionItemId: 43, name: 'Kaucja', quantityFactor: 12, unitPrice: 0.5, canAdd: true, autoAdd: true, existingLineIndices: [] }],
        ]);
        data.postCreateSaveTransfer.mockReturnValue(of({ insertedId: 45 }));
        await open([variant(11, null, { isPreferred: true })], [purchase(11, 20)]);
        expect(component.total).toBe(26);

        if (removed) fixture.nativeElement.querySelector('app-linked-item-options button').click();
        await enter('quantity', '2');
        expect(component.total).toBe(removed ? 40 : 52);

        fixture.nativeElement.querySelector('form').dispatchEvent(new Event('submit'));
        expect(data.postCreateSaveTransfer).toHaveBeenCalledWith(
            expect.objectContaining({
                amount: 40,
                items: [expect.objectContaining({ linkedItems: removed ? [] : [{ ruleId: 14, unitPrice: 0.5, expectedQuantityFactor: 12 }] })],
            }),
        );
    });

    it('refreshes changed companion rules after a save conflict and keeps the purchase open', async () => {
        const option = {
            ruleId: 14,
            companionItemId: 43,
            name: 'Kaucja',
            quantityFactor: 12,
            unitPrice: 0.5,
            canAdd: true,
            autoAdd: true,
            existingLineIndices: [],
        };
        data.previewLinkedItems.mockResolvedValue([[option]]);
        data.postCreateSaveTransfer.mockReturnValueOnce(
            throwError(() => new HttpErrorResponse({ status: 409, error: { message: 'Linked-item rules changed.' } })),
        );
        await open([variant(11, null, { isPreferred: true })], [purchase(11, 20)]);
        data.previewLinkedItems.mockResolvedValue([[{ ...option, ruleId: 15, unitPrice: 0.75 }]]);

        fixture.nativeElement.querySelector('form').dispatchEvent(new Event('submit'));
        await render();

        expect(component.saveError).toBe('Could not save transfer: Linked-item rules changed.');
        expect(component.total).toBe(29);
        expect(fixture.nativeElement.querySelector('dialog').close).not.toHaveBeenCalled();
    });

    it('converts a weighed purchase and preserves the draft in the full editor on an item route', async () => {
        await open([variant(11, 'kg', { isPreferred: true }), variant(12, 'g')], [purchase(11, 18, { packagingQuantityUnit: 'kg', quantity: 0.9 })]);
        expect(component.quantity).toBeNull();
        expect(component.price).toBe(18);
        await enter('quantity', '0.420');
        expect(component.total).toBe(7.56);
        await enter('discount', '0.50');
        selector().select(12);
        await render();
        expect(component).toMatchObject({ packagingId: 12, quantity: 420, price: 0.018, discount: 0.5, total: 7.06 });
        await enter('name', 'Market apples');
        await enter('description', 'Note about the purchase');
        const continueButton = [...fixture.nativeElement.querySelectorAll('button')].find((button) => button.textContent.includes('Continue in full editor'));
        continueButton.click();
        await render();

        const editor: CreateEditTransferComponent = fixture.debugElement.query(By.directive(CreateEditTransferComponent)).componentInstance;
        expect(data.getTransferDetails).not.toHaveBeenCalled();
        expect(editor.selectedTransferInputs).toMatchObject({ name: 'Market apples', description: 'Note about the purchase', amount: 7.06 });
        expect(editor.itemsInTransfer[0]).toMatchObject({ packagingId: 12, packagingQuantityUnit: 'g', amount: 420, price: 0.018, setDiscount: 0.5 });
        expect(editor.itemsInTransfer[0]).not.toBe(component.editorDraft?.items?.[0]);
    });

    it('requires active packaging when repeating archived history and leaves an unverified currency rate blank', async () => {
        await open(
            [variant(11, 'kg', { isArchived: true }), variant(12, 'g', { isPreferred: true })],
            [purchase(11, 18, { packagingQuantityUnit: 'kg' }), purchase(12, 0.018, { packagingQuantityUnit: 'g', transferItemId: 38 })],
            { sourceTransferItemId: 37 },
        );
        expect(component).toMatchObject({ missingPackage: true, price: null });
        expect(component.packagingId).toBeUndefined();
        expect(selector().variants.map((entry) => entry.id)).toEqual([12]);
        selector().select(12);
        await render();
        expect(component.price).toBe(0.018);
        component.changeAccount(2);
        expect(component.price).toBeNull();
        await enter('price', '0');
        component.changeAccount(1);
        expect(component).toMatchObject({ price: 0, confirmRate: true });
    });

    it('keeps a repeated line’s quantity and rejects a lossy conversion before changing the draft', async () => {
        await open([variant(11, 'm3'), variant(12, 'ml')], [purchase(11, 10.12, { packagingQuantityUnit: 'm3', quantity: 2 })], { sourceTransferItemId: 37 });
        expect(component).toMatchObject({ packagingId: 11, quantity: 2, price: 10.12, total: 20.24 });
        selector().select(12);
        expect(selector().selectionError).toContain('six-decimal precision');
        expect(component).toMatchObject({ packagingId: 11, quantity: 2, price: 10.12, total: 20.24 });
        selector().select(null);
        expect(component).toMatchObject({ packagingId: null, quantity: 2, price: 10.12, selectedUnit: null, canContinue: false });
        selector().select(11);
        expect(component).toMatchObject({ packagingId: 11, quantity: 2, price: 10.12, total: 20.24 });

        selector().select(null);
        component.confirmedLoose = true;
        await render();
        expect(data.previewLinkedItems).toHaveBeenLastCalledWith(
            expect.objectContaining({ lines: [expect.objectContaining({ packagingId: null, quantityUnit: 'm3' })] }),
        );
        data.postCreateSaveTransfer.mockReturnValue(of({ insertedId: 45 }));
        fixture.nativeElement.querySelector('form').dispatchEvent(new Event('submit'));
        const request = data.postCreateSaveTransfer.mock.calls[0][0];
        expect(request.id).toBeUndefined();
        expect(request.items[0]).toMatchObject({ packagingId: null, amount: 2, price: 10.12, quantityIsMeasured: true });
        expect(request.items[0].packagingQuantityUnit).toBeUndefined();
        expect(request.items[0].transferItemId).toBeUndefined();
    });

    it('preserves an explicit no-packaging choice and blocks a negative purchase total', async () => {
        await open([variant(11, null, { isPreferred: true })], [purchase(null, 5)], { packagingId: null });
        expect(component).toMatchObject({ packagingId: null, quantity: 1, price: 5, canContinue: false });
        component.confirmedLoose = true;
        await enter('discount', '5.01');
        expect(component.total).toBe(-0.01);
        expect(fixture.nativeElement.querySelector('button[type="submit"]').disabled).toBe(true);
        fixture.nativeElement.querySelector('form').dispatchEvent(new Event('submit'));
        expect(data.postCreateSaveTransfer).not.toHaveBeenCalled();
    });

    it('merges into the selected transfer without requiring the draft’s category or name', async () => {
        const target = { id: 45, name: 'Weekly shopping', amount: 24.44, currencySymbol: 'PLN', contractorId: null, contractorName: null };
        data.getPurchaseMergeTargets.mockReturnValue(of([target]));
        data.postMergePurchase.mockReturnValue(of({ insertedId: 45 }));
        await open([variant(11, null, { isPreferred: true })], [purchase(11, 5.57)]);
        component.categoryId = undefined;
        component.name = '';
        component.tagIds = [25];
        await render();

        const select: NgSelectComponent = fixture.debugElement.query(By.css('ng-select[name="mergeTarget"]')).componentInstance;
        expect(data.getPurchaseMergeTargets).toHaveBeenCalledWith(component.date, 1);
        select.open();
        await render();
        fixture.nativeElement.querySelector('dialog .ng-option').click();
        await render();
        expect(component.mergedTotal).toBe(30.01);
        expect(fixture.nativeElement.querySelector('#quick-transfer-account').disabled).toBe(true);
        expect(fixture.nativeElement.querySelector('#quick-transfer-date').disabled).toBe(true);
        expect(fixture.nativeElement.querySelector('ng-select[name="contractor"]').textContent).toContain('Unspecified');
        expect(fixture.nativeElement.querySelector('#quick-transfer-category')).toBeNull();
        const submit: HTMLButtonElement = fixture.nativeElement.querySelector('button[type="submit"]');
        expect(submit.disabled).toBe(false);
        const saved = jest.spyOn(component.saved, 'emit');
        submit.click();

        expect(data.postCreateSaveTransfer).not.toHaveBeenCalled();
        expect(data.postMergePurchase).toHaveBeenCalledWith(45, {
            date: component.date,
            originAccountId: 1,
            currencySymbol: 'PLN',
            item: expect.objectContaining({ id: 42, amount: 1, price: 5.57, packagingId: 11, transferItemId: undefined }),
            tagIds: [25],
        });
        expect(saved).toHaveBeenCalledWith(45);
    });

    it('locks the contractor, date and payment account until the merge selection is cleared, then ignores stale results', async () => {
        const target = { id: 45, name: 'Weekly shopping', amount: 24.44, currencySymbol: 'PLN', contractorId: 7, contractorName: 'Old store' };
        const onAnotherDate = new Subject();
        data.getPurchaseMergeTargets.mockReturnValueOnce(of([target])).mockReturnValueOnce(onAnotherDate);
        component.date = '2026-11-20';
        await open([variant(11, null, { isPreferred: true })], [purchase(11, 5.57)]);
        component.changeMergeTarget(45);
        await render();

        const contractor: HTMLElement = fixture.nativeElement.querySelector('ng-select[name="contractor"]');
        expect(contractor.querySelector('input')?.disabled).toBe(true);
        expect(contractor.textContent).toContain('Old store');
        component.changeContractor(6);
        component.changeDate('2026-11-30');
        component.changeAccount(2);
        expect(component).toMatchObject({ mergeTarget: target, date: '2026-11-20', accountId: 1, contractorId: 5 });
        expect(data.getPurchaseMergeTargets).toHaveBeenCalledTimes(1);

        fixture.nativeElement.querySelector('[title="Save to a new transfer"]').click();
        await render();
        expect(component.mergeTarget).toBeUndefined();
        expect(fixture.nativeElement.querySelector('#quick-transfer-account').disabled).toBe(false);
        expect(fixture.nativeElement.querySelector('#quick-transfer-date').disabled).toBe(false);
        expect(contractor.querySelector('input')?.disabled).toBe(false);
        expect(contractor.textContent).toContain('Market');

        component.changeDate('2026-11-30');
        expect(data.getPurchaseMergeTargets).toHaveBeenLastCalledWith('2026-11-30', 1);

        component.changeAccount(2);
        onAnotherDate.next([target]);
        expect(data.getPurchaseMergeTargets).toHaveBeenLastCalledWith('2026-11-30', 2);
        expect(component.mergeTargets).toEqual([]);
    });
});
