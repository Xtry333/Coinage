import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NgSelectModule } from '@ng-select/ng-select';

import { CreateEditItemDTO, ItemPackagingDTO, ItemWithLastUsedPriceDTO, ShoppingListItem } from '@app/interfaces';

import { NumberInputDirective } from '../../core/directives/number-input.directive';
import { CoinageDataService } from '../../services/coinage.data-service';
import { NotificationService } from '../../services/notification.service';
import { ItemShoppingListComponent } from './item-shopping-list.component';

describe('ItemShoppingListComponent', () => {
    let component: ItemShoppingListComponent;
    let fixture: ComponentFixture<ItemShoppingListComponent>;
    let data: { getAllItems: jest.Mock; getItemDetails: jest.Mock; postCreateItem: jest.Mock };
    let notifications: { push: jest.Mock };

    beforeEach(async () => {
        data = {
            getAllItems: jest.fn().mockResolvedValue([]),
            getItemDetails: jest.fn().mockResolvedValue({ transfersWithItems: [] }),
            postCreateItem: jest.fn().mockResolvedValue({ insertedId: 13 }),
        };
        notifications = { push: jest.fn() };
        await TestBed.configureTestingModule({
            imports: [NgSelectModule, NumberInputDirective],
            declarations: [ItemShoppingListComponent],
            providers: [
                { provide: CoinageDataService, useValue: data },
                { provide: NotificationService, useValue: notifications },
            ],
        }).compileComponents();
        fixture = TestBed.createComponent(ItemShoppingListComponent);
        component = fixture.componentInstance;
    });

    async function load(): Promise<void> {
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
        await fixture.whenStable();
    }

    it('should create', async () => {
        await load();
        expect(component).toBeTruthy();
    });

    it.each(['', 'abc', '1,2.3', '0,1234567', '-1'])('does not calculate an empty or invalid quantity as zero: %s', async (text) => {
        const item = new ShoppingListItem(12, 'Milk', 2, 5, 10, 0, 5);
        component.preselectedItems = [item];
        component.ngOnChanges();
        const totalChanged = jest.spyOn(component.totalCostChanged, 'emit');
        await load();
        const quantity: HTMLInputElement = fixture.nativeElement.querySelector('.quantity-input');
        quantity.value = text;
        quantity.dispatchEvent(new Event('input'));
        await fixture.whenStable();
        expect(component.itemList[0].totalPrice).toBeNull();
        expect(component.valid).toBe(false);
        expect(totalChanged).not.toHaveBeenCalled();
        quantity.value = '2,5';
        quantity.dispatchEvent(new Event('input'));
        await fixture.whenStable();
        expect(component.valid).toBe(true);
        expect(totalChanged).toHaveBeenLastCalledWith(12.5);
    });

    it('keeps malformed optional discounts invalid until they are cleared or corrected', async () => {
        const item = new ShoppingListItem(12, 'Milk', 2, 5, 10, 0, 5);
        component.preselectedItems = [item];
        component.ngOnChanges();
        const totalChanged = jest.spyOn(component.totalCostChanged, 'emit');
        await load();
        const discount: HTMLInputElement = fixture.nativeElement.querySelector('.discount-input');
        discount.value = '1,2.3';
        discount.dispatchEvent(new Event('input'));
        await fixture.whenStable();
        expect(component.valid).toBe(false);
        expect(component.itemList[0].setDiscount).toBeNull();
        expect(totalChanged).not.toHaveBeenCalled();
        discount.value = '';
        discount.dispatchEvent(new Event('input'));
        await fixture.whenStable();
        expect(component.valid).toBe(true);
        expect(totalChanged).toHaveBeenLastCalledWith(10);
    });

    it.each(['.quantity-input', '.price-input', '.discount-input'])('emits removal of a malformed row immediately: %s', async (selector) => {
        const removed = new ShoppingListItem(12, 'Milk', 2, 5, 10, 0, 5);
        const retained = new ShoppingListItem(13, 'Bread', 1, 4, 4, 0, 5);
        component.preselectedItems = [removed, retained];
        component.ngOnChanges();
        const changed = jest.spyOn(component.itemListChanged, 'emit');
        const totalChanged = jest.spyOn(component.totalCostChanged, 'emit');
        await load();
        const input: HTMLInputElement = fixture.nativeElement.querySelector(selector);
        input.value = 'abc';
        input.dispatchEvent(new Event('input'));
        await fixture.whenStable();
        expect(component.valid).toBe(false);
        expect(changed).not.toHaveBeenCalled();

        fixture.nativeElement.querySelector('.remove-icon').parentElement.click();
        await fixture.whenStable();
        fixture.detectChanges();

        expect(component.itemList).toEqual([retained]);
        expect(component.valid).toBe(true);
        expect(changed).toHaveBeenLastCalledWith([retained]);
        expect(totalChanged).toHaveBeenLastCalledWith(4);
    });

    it('does not accept excess precision hidden by JavaScript number conversion', async () => {
        const item = new ShoppingListItem(12, 'Milk', 2, 5, 10, 0, 5);
        component.preselectedItems = [item];
        component.ngOnChanges();
        const changed = jest.spyOn(component.itemListChanged, 'emit');
        await load();
        const discount: HTMLInputElement = fixture.nativeElement.querySelector('.discount-input');
        discount.value = '1,2300000000000000000001';
        discount.dispatchEvent(new Event('input'));
        await fixture.whenStable();
        expect(item.setDiscount).toBe(1.23);
        expect(component.valid).toBe(false);
        expect(changed).not.toHaveBeenCalled();
    });

    it('rejects invalid new-item drafts and preserves six-decimal rates without rounding', async () => {
        await load();
        const price: HTMLInputElement = fixture.nativeElement.querySelector('#itemPrice');
        price.value = '0,1234567';
        price.dispatchEvent(new Event('input'));
        await fixture.whenStable();
        component.onClickAddNewItemToList();
        expect(component.itemList).toEqual([]);
        expect(component.selectedItem.price).toBe(0.1234567);
        price.value = '0.000001';
        price.dispatchEvent(new Event('input'));
        await fixture.whenStable();
        component.onClickAddNewItemToList();
        expect(component.itemList[0].price).toBe(0.000001);
    });

    it('keeps decimal weighed quantities and converts compatible price bases without changing the line total', async () => {
        const item = Object.assign(new ShoppingListItem(12, 'Apples', 0.42, 18, 7.56, 0, 5), { packagingQuantityUnit: 'kg' });
        component.preselectedItems = [item];
        component.ngOnChanges();
        await load();
        expect(fixture.nativeElement.querySelector('.quantity-input').type).toBe('text');
        expect(fixture.nativeElement.querySelector('.quantity-input').getAttribute('inputmode')).toBe('decimal');
        expect(fixture.nativeElement.querySelector('.price-input').getAttribute('aria-label')).toBe('Price per kg');
        component.onPackagingChanged(item, { id: 9, quantityUnit: 'g' } as ItemPackagingDTO);
        expect(item).toMatchObject({ packagingId: 9, packagingQuantityUnit: 'g', amount: 420, price: 0.018, totalPrice: 7.56 });
    });

    it('preserves the converted rate on a populated draft even when the new package has a different rate in history', async () => {
        const kg = { id: 8, quantityUnit: 'kg' } as ItemPackagingDTO;
        const g = { id: 9, quantityUnit: 'g' } as ItemPackagingDTO;
        const purchase = { isPurchase: true, currencySymbol: 'PLN', date: new Date(), transferId: 3, transferContractorId: null };
        data.getItemDetails.mockResolvedValue({
            transfersWithItems: [
                { ...purchase, transferItemId: 1, packagingId: kg.id, packagingQuantityUnit: 'kg', unitPrice: 18 },
                { ...purchase, transferItemId: 2, packagingId: g.id, packagingQuantityUnit: 'g', unitPrice: 0.02 },
            ],
        });
        component.currency = 'PLN';
        component.onItemSelected({ id: 12 });
        component.onPackagingChanged(component.selectedItem, kg);
        component.onVariantsLoaded([kg, g]);
        await fixture.whenStable();
        expect(component.selectedItem.price).toBe(18);

        component.editSelectedQuantity(0.42);
        component.onPackagingChanged(component.selectedItem, g);
        component.onVariantsLoaded([kg, g]);
        expect(component.selectedItem).toMatchObject({ amount: 420, price: 0.018, packagingId: g.id, packagingQuantityUnit: 'g' });
        expect(component.selectedSuggestion?.source.packagingId).toBe(kg.id);
    });

    it('requires confirmation before saving a fixed-package rate without packaging', () => {
        const item = new ShoppingListItem(12, 'Apples', 2, 5, 10, 0, 5, null, [], 7);
        component.itemList = [item];
        component.onPackagingChanged(item, null);
        expect(component.valid).toBe(false);
        component.confirmLoose(item);
        expect(component.valid).toBe(true);
    });

    it('does not convert edits made after clearing a measured package as if they were still measured', () => {
        const item = Object.assign(new ShoppingListItem(12, 'Apples', 0.42, 18, 7.56, 1, 5, null, [], 7), { packagingQuantityUnit: 'kg' });
        component.itemList = [item];
        component.onPackagingChanged(item, null);
        item.price = 8;
        component.onItemPriceChanged(item);
        expect(item.packagingQuantityUnit).toBeNull();
        component.onPackagingChanged(item, { id: 8, quantityUnit: 'g' } as ItemPackagingDTO);
        expect(item).toMatchObject({ packagingId: 8, packagingQuantityUnit: 'g', amount: null, price: null, setDiscount: 1 });
    });

    it('does not reuse an unknown per-package catalog price as a variable per-kg rate', () => {
        component.selectedItem.price = 3.5;
        component.onPackagingChanged(component.selectedItem, { id: 9, quantityUnit: 'kg' } as ItemPackagingDTO);
        expect(component.selectedItem).toMatchObject({ packagingQuantityUnit: 'kg', price: null, amount: null });
    });

    it.each([false, true])('rejects a lossy conversion without changing an existing or new line (new: %s)', (isNew) => {
        const item = Object.assign(new ShoppingListItem(12, 'Metered', 1, 10.12, 10.12, 0, 5, null, [], 7), { packagingQuantityUnit: 'm3' });
        if (isNew) component.selectedItem = item;
        else component.itemList = [item];
        const changed = jest.spyOn(component.itemListChanged, 'emit');
        const before = { ...item };
        component.onPackagingChanged(item, { id: 8, quantityUnit: 'ml' } as ItemPackagingDTO);
        expect({ ...item }).toEqual(before);
        expect(changed).not.toHaveBeenCalled();
        expect(notifications.push).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining('six-decimal precision') }));
    });

    it.each([false, true])('preserves quantity/rate basis after clearing, including new lines (new: %s)', (isNew) => {
        const item = Object.assign(new ShoppingListItem(12, 'Apples', 0.42, 18, 7.56, 1, 5, null, [], 7), { packagingQuantityUnit: 'kg' });
        if (isNew) component.selectedItem = item;
        else component.itemList = [item];
        component.onPackagingChanged(item, null);
        expect(item).toMatchObject({ packagingId: null, packagingQuantityUnit: 'kg', amount: 0.42, price: 18, totalPrice: 7.56, setDiscount: 1 });
        component.onPackagingChanged(item, { id: 8, quantityUnit: 'g' } as ItemPackagingDTO);
        expect(item).toMatchObject({ packagingId: 8, packagingQuantityUnit: 'g', amount: 420, price: 0.018, totalPrice: 7.56, setDiscount: 1 });
        expect(notifications.push).not.toHaveBeenCalled();
    });

    it('leaves the price blank when catalog pricing does not identify a package and currency', () => {
        component.allItems = [
            Object.assign(new ItemWithLastUsedPriceDTO(12, 'Apples', null, 18, 5), { lastPackagingQuantityUnit: 'kg' }),
            new ItemWithLastUsedPriceDTO(13, 'Bag', null, 3.5, 5),
        ];
        component.selectedItem.price = 99;
        component.onItemSelected({ id: 12 });
        expect(component.selectedItem.price).toBeNull();
        component.onItemSelected({ id: 13 });
        expect(component.selectedItem.price).toBeNull();
        component.onItemSelected();
        expect(component.selectedItem.price).toBeNull();
    });

    it('edits a negative price on an ordinary product and emits its signed total', async () => {
        const item = new ShoppingListItem(12, 'Milk', 6, 0.5, 3, 0, 5);
        component.preselectedItems = [item];
        component.ngOnChanges();
        const totals = jest.spyOn(component.totalCostChanged, 'emit');
        await load();
        const price: HTMLInputElement = fixture.nativeElement.querySelector('.price-input');
        expect(price.hasAttribute('min')).toBe(false);
        expect(fixture.nativeElement.querySelector('#itemPrice').hasAttribute('min')).toBe(false);
        price.value = '-0.50';
        price.dispatchEvent(new Event('input'));
        await fixture.whenStable();
        expect(item).toMatchObject({ amount: 6, price: -0.5, totalPrice: -3 });
        expect(totals).toHaveBeenLastCalledWith(-3);
    });

    it('waits for the picker request before showing the controls', async () => {
        let resolveItems!: (items: ItemWithLastUsedPriceDTO[]) => void;
        data.getAllItems.mockReturnValue(new Promise<ItemWithLastUsedPriceDTO[]>((resolve) => (resolveItems = resolve)));
        fixture.detectChanges();
        expect(fixture.nativeElement.querySelector('ng-select')).toBeNull();

        resolveItems([]);
        await fixture.whenStable();
        fixture.detectChanges();

        expect(fixture.nativeElement.querySelector('ng-select')).not.toBeNull();
    });

    it('keeps historical items editable when every catalog item is archived', async () => {
        const historicalItem = new ShoppingListItem(12, 'Archived milk', 2, 3, 6, 0, 5);
        component.preselectedItems = [historicalItem];
        component.ngOnChanges();
        const changed = jest.spyOn(component.itemListChanged, 'emit');
        await load();

        expect(component.searchableItems).toEqual([]);
        expect(fixture.nativeElement.querySelector('.item-name')?.textContent).toContain('Archived milk');
        const quantityInput: HTMLInputElement = fixture.nativeElement.querySelector('.quantity-input');
        expect(quantityInput.value).toBe('2');
        quantityInput.value = '4';
        quantityInput.dispatchEvent(new Event('input'));
        await fixture.whenStable();

        expect(historicalItem).toMatchObject({ id: 12, amount: 4, totalPrice: 12 });
        expect(changed).toHaveBeenCalledWith([historicalItem]);
    });

    it('allows creating a new item when the active picker is empty', async () => {
        component.selectedCategoryId = 5;
        await load();
        expect(fixture.nativeElement.querySelector('ng-select')).not.toBeNull();

        const addedItem = await component.onAddNewItem('New milk');

        expect(data.postCreateItem).toHaveBeenCalledWith(new CreateEditItemDTO(null, null, 'New milk', 5));
        expect(component.searchableItems).toEqual([addedItem]);
        expect(addedItem).toMatchObject({ id: 13, name: 'New milk' });
        expect(notifications.push).toHaveBeenCalledWith({ title: 'Item Created', message: 'New milk' });
    });

    it('adds the total set discount without changing the gross line price and resets it for the next item', async () => {
        const totalChanged = jest.spyOn(component.totalCostChanged, 'emit');
        const listChanged = jest.spyOn(component.itemListChanged, 'emit');
        component.selectedItem = new ShoppingListItem(undefined, 'Milk', 3, 5, 15, 0, 5);
        await load();

        const discountInput: HTMLInputElement = fixture.nativeElement.querySelector('#itemSetDiscount');
        expect(discountInput).not.toBeNull();
        discountInput.value = '2.25';
        discountInput.dispatchEvent(new Event('input'));
        await fixture.whenStable();
        component.onClickAddNewItemToList();

        expect(component.itemList[0]).toMatchObject({ amount: 3, price: 5, totalPrice: 15, setDiscount: 2.25 });
        expect(totalChanged).toHaveBeenLastCalledWith(12.75);
        expect(listChanged).toHaveBeenLastCalledWith(component.itemList);
        expect(component.selectedItem.setDiscount).toBe(0);
    });

    it('defaults an omitted discount to zero when adding an item', () => {
        component.selectedItem = new ShoppingListItem(undefined, 'Milk', 2, 5, 10, undefined, 5);
        component.onClickAddNewItemToList();
        expect(component.itemList[0].setDiscount).toBe(0);
    });

    it('edits and clears a line discount, showing and emitting its net price', async () => {
        const item = new ShoppingListItem(12, 'Milk', 3, 5, 15, 2, 5);
        component.preselectedItems = [item];
        component.ngOnChanges();
        const totalChanged = jest.spyOn(component.totalCostChanged, 'emit');
        const listChanged = jest.spyOn(component.itemListChanged, 'emit');
        await load();

        const discountInput: HTMLInputElement = fixture.nativeElement.querySelector('.discount-input');
        expect(discountInput).not.toBeNull();
        expect(discountInput.value).toBe('2');
        discountInput.value = '3.5';
        discountInput.dispatchEvent(new Event('input'));
        await fixture.whenStable();
        fixture.detectChanges();

        expect(item).toMatchObject({ totalPrice: 15, setDiscount: 3.5 });
        expect(totalChanged).toHaveBeenLastCalledWith(11.5);
        expect(listChanged).toHaveBeenLastCalledWith([item]);
        expect(fixture.nativeElement.querySelector('.total-price').textContent).toContain('11,50');

        discountInput.value = '';
        discountInput.dispatchEvent(new Event('input'));
        await fixture.whenStable();
        expect(item.setDiscount).toBe(0);
        expect(totalChanged).toHaveBeenLastCalledWith(15);
    });

    it('emits discount edits without overwriting a manually entered transfer total', async () => {
        const item = new ShoppingListItem(12, 'Milk', 2, 5, 10, 0, 5);
        component.preselectedItems = [item];
        component.shouldOverrideTotalCostOnChange = false;
        component.ngOnChanges();
        const totalChanged = jest.spyOn(component.totalCostChanged, 'emit');
        const listChanged = jest.spyOn(component.itemListChanged, 'emit');
        await load();

        const discountInput: HTMLInputElement = fixture.nativeElement.querySelector('.discount-input');
        expect(discountInput).not.toBeNull();
        discountInput.value = '2';
        discountInput.dispatchEvent(new Event('input'));
        await fixture.whenStable();

        expect(item.setDiscount).toBe(2);
        expect(listChanged).toHaveBeenLastCalledWith([item]);
        expect(totalChanged).not.toHaveBeenCalled();
    });

    it('keeps the whole-line discount when quantities and unit prices change', () => {
        const item = new ShoppingListItem(12, 'Milk', 2, 5, 10, 2, 5);
        component.itemList = [item];
        const totalChanged = jest.spyOn(component.totalCostChanged, 'emit');

        item.amount = 3;
        component.onItemQuantityChanged(item);
        expect(item).toMatchObject({ totalPrice: 15, setDiscount: 2 });
        expect(totalChanged).toHaveBeenLastCalledWith(13);

        item.price = 6;
        component.onItemPriceChanged(item);
        expect(item).toMatchObject({ totalPrice: 18, setDiscount: 2 });
        expect(totalChanged).toHaveBeenLastCalledWith(16);
    });

    it('totals stored gross prices minus each line discount, including after removal', () => {
        const discounted = new ShoppingListItem(12, 'Milk', 3, 3.33, 10, 1, 5);
        const undiscounted = new ShoppingListItem(13, 'Bread', 1, 4, 4, undefined, 5);
        const removed = new ShoppingListItem(14, 'Eggs', 1, 6, 6, 2, 5);
        component.itemList = [discounted, undiscounted, removed];
        const totalChanged = jest.spyOn(component.totalCostChanged, 'emit');

        component.onRemoveItemFromList(removed);

        expect(totalChanged).toHaveBeenLastCalledWith(13);
        expect(component.itemList).toEqual([discounted, undiscounted]);
    });
});
