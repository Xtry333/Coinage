import { SimpleChange } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { NgSelectComponent, NgSelectModule } from '@ng-select/ng-select';

import { ItemPackagingDTO } from '@app/interfaces';

import { CoinageDataService } from '../../services/coinage.data-service';
import { PackagingSelectorComponent } from './packaging-selector.component';

const variant: ItemPackagingDTO = {
    id: 3,
    itemId: 10,
    name: 'Can',
    volume: 330,
    volumeUnit: 'ml',
    weight: null,
    weightUnit: null,
    itemCount: 1,
    barcode: null,
    isPreferred: true,
    isArchived: false,
};

describe('PackagingSelectorComponent', () => {
    let component: PackagingSelectorComponent;
    let getItemPackaging: jest.Mock;
    let emit: jest.SpyInstance;

    beforeEach(() => {
        getItemPackaging = jest.fn().mockResolvedValue([variant, { ...variant, id: 4, volume: 500, isPreferred: false }]);
        component = new PackagingSelectorComponent({ getItemPackaging } as unknown as CoinageDataService);
        component.itemId = 10;
        emit = jest.spyOn(component.packagingChange, 'emit');
    });

    it('offers all sizes for this product with their own package names', async () => {
        await component.load();
        expect(getItemPackaging).toHaveBeenCalledWith(10);
        expect(component.variants.map((p) => p.displayName)).toEqual(['Can · 330 ml · 1 per pack (preferred)', 'Can · 500 ml · 1 per pack']);
        expect(emit).not.toHaveBeenCalled();
    });

    it('offers only compatible variable packages when a receipt has an explicit quantity unit', async () => {
        component.quantityUnit = 'g';
        getItemPackaging.mockResolvedValue([
            variant,
            { ...variant, id: 5, quantityUnit: 'kg', measurements: [] },
            { ...variant, id: 6, quantityUnit: 'l', measurements: [] },
        ]);
        await component.load();
        expect(component.variants.map((entry) => entry.id)).toEqual([5]);
        expect(component.variants[0].displayName).toContain('variable quantity · kg');
    });

    it.each([null, 'l'])('does not auto-select incompatible inline-created packaging: %p', (quantityUnit) => {
        component.quantityUnit = 'g';
        component.packagingId = 5;
        component.adding = true;
        component.onCreated({ ...variant, id: 9, quantityUnit });
        expect(component.packagingId).toBe(5);
        expect(emit).not.toHaveBeenCalled();
        expect(component.selectionError).toContain('compatible quantity unit');
        expect(component.adding).toBe(true);
    });

    it('can select a compatible inline-created package after rejecting an incompatible one', () => {
        component.quantityUnit = 'g';
        component.purchase = { quantity: 420, price: 0.018, quantityUnit: 'g' };
        component.onCreated({ ...variant, id: 9, quantityUnit: null });
        component.onCreated({ ...variant, id: 10, quantityUnit: 'kg', measurements: [] });
        expect(component.packagingId).toBe(10);
        expect(component.selectionError).toBe('');
        expect(emit).toHaveBeenCalledTimes(1);
        expect(emit).toHaveBeenCalledWith(expect.objectContaining({ id: 10, quantityUnit: 'kg' }));
    });

    it.each(['existing', 'created'])('rejects a lossy conversion for %s packaging', (source) => {
        component.packagingId = 7;
        component.purchase = { quantity: 1, price: 10.12, quantityUnit: 'm3' };
        const target = { ...variant, id: 8, quantityUnit: 'ml', measurements: [] };
        if (source === 'created') component.onCreated(target);
        else {
            component.variants = [{ ...target, displayName: 'Measured ml' }];
            component.select(target.id);
        }
        expect(component.packagingId).toBe(7);
        expect(component.selectionError).toContain('six-decimal precision');
        expect(emit).not.toHaveBeenCalled();
    });

    it('does not treat an unknown option as an explicit no-packaging choice', () => {
        component.packagingId = 7;
        component.select(999);
        expect(component.packagingId).toBe(7);
        expect(emit).not.toHaveBeenCalled();
    });

    it('does not reload options or close the inline editor when only purchase numbers change', () => {
        component.adding = true;
        component.ngOnChanges({ purchase: new SimpleChange(undefined, { quantity: 420, price: 0.018, quantityUnit: 'g' }, false) });
        expect(component.adding).toBe(true);
        expect(getItemPackaging).not.toHaveBeenCalled();
    });

    it('selects the preferred variant only for new purchases, never for explicitly loose items', async () => {
        component.autoSelectPreferred = true;
        await component.load();
        expect(emit).toHaveBeenCalledWith(expect.objectContaining({ id: 3 }));
        emit.mockClear();
        component.packagingId = null;
        await component.load();
        expect(emit).not.toHaveBeenCalled();
    });

    it('keeps a historical archived selection available without offering other archived sizes', async () => {
        component.packagingId = 3;
        getItemPackaging.mockResolvedValue([
            { ...variant, isArchived: true },
            { ...variant, id: 4, isArchived: true },
        ]);
        await component.load();
        expect(component.variants.map((p) => p.id)).toEqual([3]);
        expect(component.variants[0].displayName).toContain('archived');
        expect(emit).not.toHaveBeenCalled();
    });

    it('does not select an archived correction for a new purchase', () => {
        component.allowArchivedSelection = false;
        component.onCreated({ ...variant, isArchived: true });

        expect(component.selectionError).toContain('active packaging');
        expect(emit).not.toHaveBeenCalled();
    });

    it('does not guess between two sizes without preferred auto-selection', async () => {
        await component.load();
        expect(emit).not.toHaveBeenCalled();
    });

    it('does not replace a historical size just because only its newer replacement is active', async () => {
        component.packagingId = 3;
        getItemPackaging.mockResolvedValue([
            { ...variant, isArchived: true },
            { ...variant, id: 4, volume: 500 },
        ]);
        component.autoSelectPreferred = true;
        await component.load();
        expect(emit).not.toHaveBeenCalled();
    });

    it('clears packaging explicitly and selects newly created variants', async () => {
        await component.load();
        component.select(null);
        expect(emit).toHaveBeenLastCalledWith(null);
        component.onCreated({ ...variant, id: 9 });
        expect(emit).toHaveBeenLastCalledWith(expect.objectContaining({ id: 9 }));
        expect(component.packagingId).toBe(9);
    });

    it('clears a deleted draft selection without choosing another package or closing the editor', async () => {
        await component.load();
        component.packagingId = variant.id;
        component.autoSelectPreferred = true;
        component.adding = true;
        component.onDeleted(variant);
        expect(component.variants.map((entry) => entry.id)).toEqual([4]);
        expect(component.packagingId).toBeNull();
        expect(emit).toHaveBeenCalledWith(null);
        expect(component.adding).toBe(true);
    });

    it('removes a deleted option without changing a different selection', async () => {
        await component.load();
        component.packagingId = 4;
        component.onDeleted(variant);
        expect(component.variants.map((entry) => entry.id)).toEqual([4]);
        expect(component.packagingId).toBe(4);
        expect(emit).not.toHaveBeenCalled();
    });

    it('ignores deletion events for a previous product', async () => {
        await component.load();
        component.itemId = 20;
        component.onDeleted(variant);
        expect(component.variants).toHaveLength(2);
        expect(emit).not.toHaveBeenCalled();
    });

    it('ignores stale responses when switching products', async () => {
        let resolveFirst: (value: ItemPackagingDTO[]) => void = () => undefined;
        getItemPackaging.mockReturnValueOnce(new Promise<ItemPackagingDTO[]>((resolve) => (resolveFirst = resolve)));
        const first = component.load();
        component.itemId = 20;
        getItemPackaging.mockResolvedValue([{ ...variant, id: 20, itemId: 20 }]);
        await component.load();
        resolveFirst([variant]);
        await first;
        expect(component.variants.map((p) => p.itemId)).toEqual([20]);
    });

    it('does not select a package created for a previous product', () => {
        component.itemId = 20;
        component.onCreated(variant);
        expect(emit).not.toHaveBeenCalled();
        expect(component.packagingId).toBeUndefined();
    });

    it('reports load failures without overwriting the current selection', async () => {
        component.packagingId = 3;
        getItemPackaging.mockRejectedValue(new Error('Offline'));
        await component.load();
        expect(component.error).toBeTruthy();
        expect(component.packagingId).toBe(3);
        expect(emit).not.toHaveBeenCalled();
    });
});

describe('PackagingSelectorComponent template', () => {
    let fixture: ComponentFixture<PackagingSelectorComponent>;
    let component: PackagingSelectorComponent;

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [NgSelectModule],
            declarations: [PackagingSelectorComponent],
            providers: [{ provide: CoinageDataService, useValue: { getItemPackaging: jest.fn().mockResolvedValue([variant]) } }],
        }).compileComponents();
        fixture = TestBed.createComponent(PackagingSelectorComponent);
        component = fixture.componentInstance;
        fixture.componentRef.setInput('itemId', 10);
        fixture.componentRef.setInput('packagingId', variant.id);
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
    });

    it('keeps the add-size action beside the dropdown and toggles a separate editor without changing the selection', () => {
        const emit = jest.spyOn(component.packagingChange, 'emit');
        const button: HTMLButtonElement = fixture.nativeElement.querySelector('button');
        const select: HTMLElement = fixture.nativeElement.querySelector('ng-select');
        expect(button.parentElement).toBe(select.parentElement);
        expect(button.textContent).toContain('Add another size');
        expect(button.type).toBe('button');
        expect(button.getAttribute('aria-expanded')).toBe('false');
        expect(fixture.nativeElement.querySelector('[role="region"]')).toBeNull();

        button.click();
        fixture.detectChanges();

        const editor: HTMLElement = fixture.nativeElement.querySelector('[aria-label="Packaging editor"]');
        expect(button.getAttribute('aria-expanded')).toBe('true');
        expect(button.textContent).toContain('Close packaging editor');
        expect(editor.querySelector('app-item-packaging')).not.toBeNull();
        expect(editor.parentElement).toBe(select.parentElement?.parentElement);

        button.click();
        fixture.detectChanges();

        expect(fixture.nativeElement.querySelector('[role="region"]')).toBeNull();
        expect(component.packagingId).toBe(variant.id);
        expect(emit).not.toHaveBeenCalled();
    });

    it('closes the editor and selects a newly saved size', async () => {
        fixture.nativeElement.querySelector('button').click();
        fixture.detectChanges();

        const created = { ...variant, id: 9 };
        const emit = jest.spyOn(component.packagingChange, 'emit');
        component.onCreated(created);
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();

        expect(component.packagingId).toBe(created.id);
        expect(emit).toHaveBeenCalledWith(created);
        expect(fixture.nativeElement.querySelector('[role="region"]')).toBeNull();
        expect(fixture.nativeElement.querySelector('button').getAttribute('aria-expanded')).toBe('false');
    });

    it('handles deletion events from the inline package editor', () => {
        fixture.nativeElement.querySelector('button').click();
        fixture.detectChanges();
        const emitted = jest.spyOn(component.packagingChange, 'emit');
        fixture.debugElement.query(By.css('app-item-packaging')).triggerEventHandler('deleted', variant);
        fixture.detectChanges();
        expect(component.packagingId).toBeNull();
        expect(component.variants).toEqual([]);
        expect(emitted).toHaveBeenCalledWith(null);
    });

    it('offers a newly unarchived size without changing the selection or closing the inline editor', () => {
        fixture.nativeElement.querySelector('button').click();
        fixture.detectChanges();
        const editor = fixture.debugElement.query(By.css('app-item-packaging'));
        const selection = jest.spyOn(component.packagingChange, 'emit');
        const variantsLoaded = jest.spyOn(component.variantsLoaded, 'emit');
        const restored = { ...variant, id: 9, name: 'Restored size', isPreferred: false };

        editor.triggerEventHandler('optionsRefreshed', [variant, restored]);
        fixture.detectChanges();

        expect(component.variants.map((option) => option.id)).toEqual([variant.id, restored.id]);
        expect(variantsLoaded).toHaveBeenCalledWith(component.variants);
        expect(component.packagingId).toBe(variant.id);
        expect(selection).not.toHaveBeenCalled();
        expect(fixture.nativeElement.querySelector('app-item-packaging')).toBe(editor.nativeElement);
    });

    it('keeps the editor mounted when the parent reflects a deleted selection', async () => {
        fixture.nativeElement.querySelector('button').click();
        fixture.detectChanges();
        const editor = fixture.nativeElement.querySelector('app-item-packaging');
        const data = TestBed.inject(CoinageDataService);
        (data.getItemPackaging as jest.Mock).mockClear();

        fixture.debugElement.query(By.css('app-item-packaging')).triggerEventHandler('deleted', variant);
        fixture.componentRef.setInput('packagingId', null);
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();

        expect(component.adding).toBe(true);
        expect(fixture.nativeElement.querySelector('app-item-packaging')).toBe(editor);
        expect(data.getItemPackaging).not.toHaveBeenCalled();
    });

    it('still closes the editor when deletion coincides with a product change', async () => {
        fixture.nativeElement.querySelector('button').click();
        fixture.detectChanges();
        component.onDeleted(variant);
        fixture.componentRef.setInput('packagingId', null);
        fixture.componentRef.setInput('itemId', 20);
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();

        expect(component.adding).toBe(false);
        expect(fixture.nativeElement.querySelector('app-item-packaging')).toBeNull();
        expect(TestBed.inject(CoinageDataService).getItemPackaging).toHaveBeenLastCalledWith(20);
    });

    it('still reloads when the parent clears a selection without deletion', async () => {
        fixture.nativeElement.querySelector('button').click();
        fixture.detectChanges();
        const data = TestBed.inject(CoinageDataService);
        (data.getItemPackaging as jest.Mock).mockClear();
        fixture.componentRef.setInput('packagingId', null);
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();

        expect(component.adding).toBe(false);
        expect(data.getItemPackaging).toHaveBeenCalledWith(10);
    });

    it('restores the visible dropdown value after a rejected conversion and permits a lossless retry', async () => {
        const data = TestBed.inject(CoinageDataService);
        (data.getItemPackaging as jest.Mock).mockResolvedValue([
            { ...variant, id: 7, name: 'Metered', quantityUnit: 'm3', measurements: [] },
            { ...variant, id: 8, name: 'Metered', quantityUnit: 'ml', measurements: [] },
        ]);
        fixture.componentRef.setInput('packagingId', 7);
        fixture.componentRef.setInput('purchase', { quantity: 1, price: 10.12, quantityUnit: 'm3' });
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
        const select = fixture.debugElement.query(By.directive(NgSelectComponent)).componentInstance as NgSelectComponent;
        const writeValue = jest.spyOn(select, 'writeValue');
        const emit = jest.spyOn(component.packagingChange, 'emit');
        select.writeValue(8);
        component.select(8);
        fixture.detectChanges();
        expect(component.packagingId).toBe(7);
        expect(writeValue).toHaveBeenLastCalledWith(7);
        expect(fixture.nativeElement.querySelector('.ng-value-label').textContent).toContain('m³');
        expect(fixture.nativeElement.querySelector('[role="alert"]').textContent).toContain('six-decimal precision');
        expect(emit).not.toHaveBeenCalled();

        fixture.componentRef.setInput('purchase', { quantity: 1, price: 10, quantityUnit: 'm3' });
        fixture.detectChanges();
        component.select(8);
        fixture.detectChanges();
        expect(component.packagingId).toBe(8);
        expect(component.selectionError).toBe('');
        expect(emit).toHaveBeenCalledWith(expect.objectContaining({ id: 8 }));
    });
});
