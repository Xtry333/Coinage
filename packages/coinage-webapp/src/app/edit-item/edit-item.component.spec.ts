import { NO_ERRORS_SCHEMA } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { NgSelectModule } from '@ng-select/ng-select';
import { BehaviorSubject, of, throwError } from 'rxjs';

import { BaseResponseDTO, CreateEditItemDTO, ItemDetailsDTO, ItemLinkRuleDTO } from '@app/interfaces';

import { NavigatorService } from '../app-routing/navigator.service';
import { CoinageDataService } from '../services/coinage.data-service';
import { NotificationService } from '../services/notification.service';
import { EditItemComponent } from './edit-item.component';
import { ItemLinkRulesComponent } from './item-link-rules.component';

describe('EditItemComponent', () => {
    let component: EditItemComponent;
    let fixture: ComponentFixture<EditItemComponent>;
    let params: BehaviorSubject<ReturnType<typeof convertToParamMap>>;
    let item: ItemDetailsDTO;
    let data: {
        getItemDetails: jest.Mock;
        getCategoryList: jest.Mock;
        getItemKinds: jest.Mock;
        getItemLinkRules: jest.Mock;
        getItemPackaging: jest.Mock;
        getAllItems: jest.Mock;
        getLinkedItemCurrencies: jest.Mock;
        saveItemLinkRule: jest.Mock;
        deleteItemLinkRule: jest.Mock;
        postCreateItem: jest.Mock;
    };
    let navigator: { goTo: jest.Mock; goToNotFoundPage: jest.Mock };
    let notifications: { push: jest.Mock; error: jest.Mock };

    beforeEach(async () => {
        params = new BehaviorSubject(convertToParamMap({ id: '12' }));
        item = {
            id: 12,
            brand: 'Brand',
            itemName: 'Milk',
            description: null,
            categoryId: 5,
            categoryName: 'Groceries',
            tags: [{ id: 2, name: 'Food', color: null }],
            isArchived: false,
            usedPackaging: [{ id: 3, name: 'Bottle', measurements: [{ kind: 'volume', value: 500, unit: 'ml' }] }],
            transfersWithItems: [],
            createdDate: new Date('2026-11-01'),
            editedDate: new Date('2026-11-01'),
        };
        data = {
            getItemDetails: jest.fn().mockResolvedValue(item),
            getCategoryList: jest.fn().mockReturnValue(of([{ id: 5, name: 'Groceries' }])),
            getItemKinds: jest.fn().mockReturnValue(
                of([
                    { code: 'PRODUCT', name: 'Product' },
                    { code: 'DEPOSIT', name: 'Deposit' },
                ]),
            ),
            getItemLinkRules: jest.fn().mockResolvedValue([]),
            getItemPackaging: jest.fn().mockResolvedValue([]),
            getAllItems: jest.fn().mockResolvedValue([]),
            getLinkedItemCurrencies: jest.fn().mockResolvedValue(['PLN']),
            saveItemLinkRule: jest.fn(),
            deleteItemLinkRule: jest.fn().mockResolvedValue(undefined),
            postCreateItem: jest.fn().mockResolvedValue({ insertedId: 12 }),
        };
        navigator = { goTo: jest.fn(), goToNotFoundPage: jest.fn() };
        notifications = { push: jest.fn(), error: jest.fn() };
        await TestBed.configureTestingModule({
            imports: [FormsModule, NgSelectModule, ItemLinkRulesComponent],
            declarations: [EditItemComponent],
            providers: [
                { provide: ActivatedRoute, useValue: { paramMap: params } },
                { provide: CoinageDataService, useValue: data },
                { provide: NavigatorService, useValue: navigator },
                { provide: NotificationService, useValue: notifications },
            ],
            schemas: [NO_ERRORS_SCHEMA],
        }).compileComponents();
        fixture = TestBed.createComponent(EditItemComponent);
        component = fixture.componentInstance;
    });

    async function load(): Promise<void> {
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
    }

    function inputs(): CreateEditItemDTO {
        const inputs = component.selectedItemInputs;
        if (!inputs) throw new Error('Item form has not loaded');
        return inputs;
    }

    it('loads the existing item into an independent editable form', async () => {
        await load();
        expect(data.getItemDetails).toHaveBeenCalledWith(12);
        expect(component.selectedItemInputs).toEqual(new CreateEditItemDTO(12, 'Brand', 'Milk', 5, [2], false, 'PRODUCT', null));
        expect(component.categories).toEqual([{ id: 5, name: 'Groceries' }]);
        expect(fixture.nativeElement.querySelector('#itemName').value).toBe('Milk');
        expect(fixture.nativeElement.querySelector('#itemBrand').value).toBe('Brand');
        expect(fixture.nativeElement.querySelector('button[type="submit"]').disabled).toBe(false);
    });

    it('hides the companion section when the item has no incoming rules', async () => {
        await load();
        const element: HTMLElement = fixture.nativeElement;
        const headings = Array.from(element.querySelectorAll('app-section h2'), (heading) => heading.textContent?.trim());
        expect(data.getItemLinkRules).toHaveBeenCalledWith(12, true);
        expect(headings).toContain('Linked-item rules');
        expect(headings).not.toContain('Linked-item rules (as companion)');
    });

    it('edits and deletes an incoming rule on its source item and hides the section after deletion', async () => {
        const rule: ItemLinkRuleDTO = {
            id: 8,
            sourceItemId: 20,
            sourceName: 'Cereal',
            sourcePackagingId: 5,
            sourcePackagingName: 'Breakfast pack',
            companionItemId: 12,
            companionName: 'Brand Milk',
            companionPackagingId: null,
            companionPackagingName: null,
            mode: 'auto',
            quantityBasis: 'unit',
            multiplier: 1,
            defaultUnitPrice: 3,
            currencySymbol: 'PLN',
        };
        data.getItemLinkRules.mockImplementation((_id, asCompanion) => Promise.resolve(asCompanion ? [rule] : []));
        data.getItemPackaging.mockImplementation((id) => Promise.resolve(id === 20 ? [{ id: 5, name: 'Breakfast pack', isArchived: false }] : []));
        data.saveItemLinkRule.mockResolvedValue({ ...rule, id: 9, mode: 'suggest' });

        await load();
        const companionRules: HTMLElement = fixture.nativeElement.querySelector('app-item-link-rules:last-of-type');
        expect(companionRules.textContent).toContain('Linked-item rules (as companion)');
        expect(companionRules.textContent).toMatch(/Cereal\s*·\s*Breakfast pack\s*→\s*Brand Milk/);
        companionRules.querySelector<HTMLButtonElement>('button')?.click();
        await load();
        expect(data.getItemPackaging).toHaveBeenCalledWith(20);
        expect(companionRules.querySelector('ng-select')).toBeNull();
        const mode = companionRules.querySelector<HTMLSelectElement>('select[name="mode"]')!;
        mode.value = 'suggest';
        mode.dispatchEvent(new Event('change'));
        companionRules.querySelector('form')?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
        await load();
        expect(data.saveItemLinkRule).toHaveBeenCalledWith(20, expect.objectContaining({ companionItemId: 12, mode: 'suggest' }), 8);

        companionRules.querySelectorAll<HTMLButtonElement>('button')[1].click();
        await load();
        expect(data.deleteItemLinkRule).toHaveBeenCalledWith(20, 9);
        expect(companionRules.querySelector('app-section')).toBeNull();
    });

    it('places tags in a single main-grid column like the transfer editor', async () => {
        await load();
        const grid: HTMLElement = fixture.nativeElement.querySelector('fieldset.grid');
        const selectors: NodeListOf<HTMLElement> = fixture.nativeElement.querySelectorAll('app-tag-selector');
        expect(selectors).toHaveLength(1);
        const field = selectors[0].parentElement;
        expect(field?.parentElement).toBe(grid);
        expect(field?.classList.contains('col-span-1')).toBe(true);
        expect(field?.classList.contains('min-w-0')).toBe(true);
        expect(field?.querySelector('label')?.getAttribute('for')).toBe('itemTags');
        expect(field?.textContent).toContain('All transfers containing this item inherit these tags automatically.');
    });

    it('loads and saves a multiline description separately from the name', async () => {
        item.description = 'Keep refrigerated.\nUse within three days.';
        await load();
        const textarea: HTMLTextAreaElement = fixture.nativeElement.querySelector('textarea#itemDescription');
        expect(textarea.value).toBe(item.description);
        expect(textarea.getAttribute('autocomplete')).toBe('off');
        textarea.value = 'Updated notes.\nSecond line.';
        textarea.dispatchEvent(new Event('input'));
        await fixture.whenStable();
        await component.onClickSaveItem();
        expect(data.postCreateItem).toHaveBeenCalledWith(expect.objectContaining({ name: 'Milk', description: textarea.value }));
        expect(item.description).toBe('Keep refrigerated.\nUse within three days.');
    });

    it('allows clearing a description and keeps an absent description empty', async () => {
        await load();
        const textarea: HTMLTextAreaElement = fixture.nativeElement.querySelector('textarea#itemDescription');
        expect(textarea.value).toBe('');
        inputs().description = 'Existing notes';
        fixture.detectChanges();
        await fixture.whenStable();
        textarea.value = '';
        textarea.dispatchEvent(new Event('input'));
        await fixture.whenStable();
        await component.onClickSaveItem();
        expect(data.postCreateItem).toHaveBeenCalledWith(expect.objectContaining({ description: '' }));
    });

    it('submits edits for the same item without resending retired sizes from cached responses', async () => {
        await load();
        const nameInput: HTMLInputElement = fixture.nativeElement.querySelector('#itemName');
        nameInput.value = '  Oat milk  ';
        nameInput.dispatchEvent(new Event('input'));
        inputs().brand = '  New brand  ';
        inputs().categoryId = 7;
        inputs().tagIds = [4, 4, 2];
        fixture.nativeElement.querySelector('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
        await fixture.whenStable();

        expect(data.postCreateItem).toHaveBeenCalledWith(new CreateEditItemDTO(12, 'New brand', 'Oat milk', 7, [4, 2], false, 'PRODUCT', null));
        expect(data.postCreateItem.mock.calls[0][0]).not.toHaveProperty('usedPackaging');
        expect(data.postCreateItem.mock.calls[0][0]).not.toHaveProperty('itemContainers');
        expect(notifications.push).toHaveBeenCalledWith({ title: 'Item Saved', message: 'Oat milk', linkTo: '/item/details/12' });
        expect(navigator.goTo).toHaveBeenCalledWith('/item/details/12');
        expect(component.saving).toBe(false);
    });

    it('allows clearing optional fields and all tags', async () => {
        item.brand = null;
        item.categoryId = null;
        await load();
        inputs().brand = ' ';
        inputs().tagIds = [];
        await component.onClickSaveItem();
        expect(data.postCreateItem).toHaveBeenCalledWith(new CreateEditItemDTO(12, null, 'Milk', null, [], false, 'PRODUCT', null));
    });

    it('allows changing the archived status and saves it with the item', async () => {
        await load();
        const checkbox: HTMLInputElement = fixture.nativeElement.querySelector('#itemArchived');
        expect(checkbox.checked).toBe(false);
        checkbox.checked = true;
        checkbox.dispatchEvent(new Event('change'));
        await fixture.whenStable();

        await component.onClickSaveItem();

        expect(inputs().isArchived).toBe(true);
        expect(data.postCreateItem).toHaveBeenCalledWith(new CreateEditItemDTO(12, 'Brand', 'Milk', 5, [2], true, 'PRODUCT', null));
    });

    it('loads the archived status into the edit control', async () => {
        item.isArchived = true;
        await load();

        const checkbox: HTMLInputElement = fixture.nativeElement.querySelector('#itemArchived');
        expect(checkbox.checked).toBe(true);
    });

    it('loads reference kinds, defaults to PRODUCT and allows selecting DEPOSIT', async () => {
        await load();
        expect(data.getItemKinds).toHaveBeenCalled();
        expect(inputs().kindCode).toBe('PRODUCT');
        expect(fixture.nativeElement.querySelector('#itemKind')).not.toBeNull();
        inputs().kindCode = 'DEPOSIT';
        await component.onClickSaveItem();
        expect(data.postCreateItem).toHaveBeenCalledWith(expect.objectContaining({ id: 12, kindCode: 'DEPOSIT' }));
    });

    it('preserves an existing nonproduct kind when editing unrelated fields', async () => {
        item.kindCode = 'DEPOSIT';
        await load();
        expect(inputs().kindCode).toBe('DEPOSIT');
        inputs().name = 'Kaucja';
        await component.onClickSaveItem();
        expect(data.postCreateItem).toHaveBeenCalledWith(expect.objectContaining({ kindCode: 'DEPOSIT', name: 'Kaucja' }));
    });

    it('cancels without saving or mutating the loaded item', async () => {
        await load();
        inputs().name = 'Unsaved name';
        inputs().tagIds?.push(9);
        component.onClickCancelEdit();
        expect(data.postCreateItem).not.toHaveBeenCalled();
        expect(navigator.goTo).toHaveBeenCalledWith('/item/details/12');
        expect(item.itemName).toBe('Milk');
        expect(item.tags.map((tag) => tag.id)).toEqual([2]);
    });

    it.each(['', '   ', 'a'.repeat(51)])('does not save an invalid name: %p', async (name) => {
        await load();
        inputs().name = name;
        fixture.detectChanges();
        expect(fixture.nativeElement.querySelector('button[type="submit"]').disabled).toBe(true);
        await component.onClickSaveItem();
        expect(data.postCreateItem).not.toHaveBeenCalled();
    });

    it('does not save a brand longer than the database limit', async () => {
        await load();
        inputs().brand = 'a'.repeat(51);
        await component.onClickSaveItem();
        expect(data.postCreateItem).not.toHaveBeenCalled();
    });

    it.each([{}, { error: 'Save failed' }])('keeps edits available when saving returns %p', async (response) => {
        await load();
        inputs().name = 'Edited name';
        data.postCreateItem.mockResolvedValue(response);
        await component.onClickSaveItem();
        expect(notifications.error).toHaveBeenCalled();
        expect(navigator.goTo).not.toHaveBeenCalled();
        expect(inputs().name).toBe('Edited name');
        expect(component.saving).toBe(false);
    });

    it('handles failed requests and allows a retry', async () => {
        await load();
        data.postCreateItem.mockRejectedValueOnce(new Error('Network error'));
        await component.onClickSaveItem();
        expect(notifications.error).toHaveBeenCalled();
        expect(component.saving).toBe(false);
        await component.onClickSaveItem();
        expect(navigator.goTo).toHaveBeenCalledWith('/item/details/12');
    });

    it('prevents duplicate submissions and cancellation while saving', async () => {
        await load();
        let resolveSave!: (response: BaseResponseDTO) => void;
        data.postCreateItem.mockReturnValue(new Promise<BaseResponseDTO>((resolve) => (resolveSave = resolve)));
        const save = component.onClickSaveItem();
        await component.onClickSaveItem();
        component.onClickCancelEdit();
        fixture.detectChanges();
        expect(data.postCreateItem).toHaveBeenCalledTimes(1);
        expect(fixture.nativeElement.querySelector('button[type="submit"]').disabled).toBe(true);
        expect(navigator.goTo).not.toHaveBeenCalled();
        resolveSave({ insertedId: 12 });
        await save;
        expect(component.saving).toBe(false);
    });

    it.each(['0', '-1', 'invalid', '1.5', ''])('rejects invalid route IDs: %p', async (id) => {
        params.next(convertToParamMap({ id }));
        await load();
        expect(navigator.goToNotFoundPage).toHaveBeenCalled();
        expect(data.getItemDetails).not.toHaveBeenCalled();
        expect(fixture.nativeElement.querySelector('form')).toBeNull();
    });

    it.each(['item', 'categories'])('handles failure to load %s without displaying an empty edit form', async (resource) => {
        if (resource === 'item') data.getItemDetails.mockRejectedValue(new Error('Not found'));
        else data.getCategoryList.mockReturnValue(throwError(() => new Error('Unavailable')));
        await load();
        expect(notifications.error).toHaveBeenCalledWith('Could not load item for editing.');
        expect(navigator.goTo).toHaveBeenCalledWith('/items');
        expect(fixture.nativeElement.querySelector('form')).toBeNull();
    });

    it('reloads on route changes and stops listening after destruction', async () => {
        await load();
        data.getItemDetails.mockResolvedValue({ ...item, id: 15, itemName: 'Bread' });
        params.next(convertToParamMap({ id: '15' }));
        await fixture.whenStable();
        fixture.detectChanges();
        expect(inputs().id).toBe(15);
        expect(inputs().name).toBe('Bread');
        fixture.destroy();
        params.next(convertToParamMap({ id: '16' }));
        expect(data.getItemDetails).toHaveBeenCalledTimes(2);
    });
});
