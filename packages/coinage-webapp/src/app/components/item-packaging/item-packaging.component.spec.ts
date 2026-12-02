import { NO_ERRORS_SCHEMA } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FormsModule } from '@angular/forms';
import { NgSelectModule } from '@ng-select/ng-select';

import { ItemPackagingDTO, PackagingMeasurement, PackagingMeasurementKind } from '@app/interfaces';

import { NumberInputDirective } from '../../core/directives/number-input.directive';
import { CoinageDataService } from '../../services/coinage.data-service';
import { NotificationService } from '../../services/notification.service';
import { ItemPackagingComponent } from './item-packaging.component';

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
    canDelete: true,
};

describe('ItemPackagingComponent', () => {
    let component: ItemPackagingComponent;
    let fixture: ComponentFixture<ItemPackagingComponent>;
    let data: {
        getItemPackaging: jest.Mock;
        saveItemPackaging: jest.Mock;
        setItemPackagingState: jest.Mock;
        deleteItemPackaging: jest.Mock;
    };
    let notifications: { push: jest.Mock; error: jest.Mock };

    function currentDraft() {
        if (!component.draft) throw new Error('Missing draft');
        return component.draft;
    }

    function measurement(kind: PackagingMeasurementKind) {
        const result = currentDraft().measurements?.find((entry) => entry.kind === kind);
        if (!result) throw new Error(`Missing ${kind} measurement`);
        return result;
    }

    beforeEach(async () => {
        data = {
            getItemPackaging: jest.fn().mockResolvedValue([variant]),
            saveItemPackaging: jest.fn().mockResolvedValue({ ...variant, id: 4, volume: 500 }),
            setItemPackagingState: jest.fn().mockResolvedValue({ insertedId: 3 }),
            deleteItemPackaging: jest.fn().mockResolvedValue({ message: 'Packaging deleted.' }),
        };
        notifications = { push: jest.fn(), error: jest.fn() };
        await TestBed.configureTestingModule({
            imports: [FormsModule, NgSelectModule, NumberInputDirective],
            declarations: [ItemPackagingComponent],
            providers: [
                { provide: CoinageDataService, useValue: data },
                { provide: NotificationService, useValue: notifications },
            ],
            schemas: [NO_ERRORS_SCHEMA],
        }).compileComponents();
        fixture = TestBed.createComponent(ItemPackagingComponent);
        component = fixture.componentInstance;
        component.itemId = 10;
        await component.load();
        fixture.detectChanges();
    });

    afterEach(() => jest.restoreAllMocks());

    it('accepts comma measurements and blocks over-precision even when saving through Enter', async () => {
        component.start(variant, true);
        fixture.detectChanges();
        await fixture.whenStable();
        const volume: HTMLInputElement = fixture.nativeElement.querySelector('input[name="measurement-volume"]');
        volume.value = '0,000001';
        volume.dispatchEvent(new Event('input'));
        await fixture.whenStable();
        expect(measurement('volume').value).toBe(0.000001);
        expect(component.valid).toBe(true);
        volume.value = '0.0000001';
        volume.dispatchEvent(new Event('input'));
        await fixture.whenStable();
        expect(measurement('volume').value).toBe(0.0000001);
        expect(component.valid).toBe(false);
        component.onEnter({ target: volume, preventDefault: jest.fn(), stopPropagation: jest.fn() } as unknown as Event);
        await fixture.whenStable();
        expect(data.saveItemPackaging).not.toHaveBeenCalled();
    });

    it.each(['1,5', '2147483648', '', 'abc'])('rejects invalid integer packaging counts: %s', async (text) => {
        component.start(variant, true);
        fixture.detectChanges();
        await fixture.whenStable();
        const count: HTMLInputElement = fixture.nativeElement.querySelector('input[name="measurement-count"]');
        count.value = text;
        count.dispatchEvent(new Event('input'));
        await fixture.whenStable();
        expect(component.valid).toBe(false);
        await component.save();
        expect(data.saveItemPackaging).not.toHaveBeenCalled();
    });

    it('shows available sizes without relying on any purchase history', () => {
        expect(fixture.nativeElement.textContent).toContain('Can · 330 ml · 1 per pack');
        expect(fixture.nativeElement.textContent).toContain('Preferred');
    });

    it('loads packaging without depending on the legacy container endpoint', async () => {
        await component.load();
        expect(data.getItemPackaging).toHaveBeenCalledWith(10);
        expect(component.variants).toEqual([variant]);
        expect(component.loading).toBe(false);
        expect(component.error).toBe('');
    });

    it.each([false, true])('never exposes legacy container controls (editing an existing package: %s)', async (editing) => {
        const listing = fixture.nativeElement.textContent;
        expect(listing).not.toContain('Edit shared container');
        expect(listing).not.toContain('Manage shared / legacy containers');
        component.start(editing ? variant : undefined, editing);
        fixture.detectChanges();
        await fixture.whenStable();
        expect(fixture.nativeElement.textContent).not.toContain('Legacy container reference');
        expect(fixture.nativeElement.textContent).not.toContain('Create container format');
        expect(fixture.nativeElement.querySelector('ng-select[name="container"]')).toBeNull();
        expect(fixture.nativeElement.querySelector('app-shared-container-editor')).toBeNull();
    });

    it('shows per-item contents for a multipack without confusing pack count with purchased quantity', () => {
        expect(component.perItemLabel({ ...variant, volume: 1980, itemCount: 6 })).toBe('330 ml');
        expect(component.perItemLabel(variant)).toBe('');
    });

    it('edits an independent draft and sends the old ID for a history-safe replacement', async () => {
        component.start(variant, true);
        const draft = component.draft;
        if (!draft) throw new Error('Missing draft');
        measurement('volume').value = 500;
        const emitted = jest.spyOn(component.saved, 'emit');
        await component.save();
        expect(data.saveItemPackaging).toHaveBeenCalledWith(
            10,
            expect.objectContaining({
                measurements: expect.arrayContaining([{ kind: 'volume', value: 500, unit: 'ml' }]),
            }),
            3,
        );
        expect(variant.volume).toBe(330);
        expect(component.draft).toBeUndefined();
        expect(emitted).toHaveBeenCalledWith(expect.objectContaining({ id: 4 }));
        expect(notifications.push).toHaveBeenCalledWith(expect.objectContaining({ message: 'Existing purchases retain their original sizes.' }));
    });

    it('uses one yellow correction option to acknowledge historical impact without a second checkbox', async () => {
        component.start(variant, true);
        expect(component.correctExistingPackaging).toBe(false);
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
        const option: HTMLInputElement = fixture.nativeElement.querySelector('input[name="correctExistingPackaging"]');
        expect(option.checked).toBe(false);
        expect(option.closest('label')?.textContent?.trim()).toBe('Correct existing package. This will affect historical purchases.');
        expect(option.closest('label')?.classList.contains('bg-amber-50')).toBe(true);
        expect(fixture.nativeElement.querySelector('input[name="correctionAcknowledged"]')).toBeNull();
        expect(fixture.nativeElement.textContent).not.toContain('I understand this changes past purchases');
        option.click();
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
        expect(component.correctExistingPackaging).toBe(true);
        const save = Array.from(fixture.nativeElement.querySelectorAll('button') as NodeListOf<HTMLButtonElement>).find(
            (button) => button.textContent?.trim() === 'Save correction',
        );
        expect(save?.disabled).toBe(false);
        if (component.draft) {
            component.draft.name = 'Corrected can';
            measurement('volume').value = 350;
        }
        await component.save();
        expect(data.saveItemPackaging).toHaveBeenCalledWith(
            10,
            expect.objectContaining({
                name: 'Corrected can',
                measurements: expect.arrayContaining([{ kind: 'volume', value: 350, unit: 'ml' }]),
                correctExistingPackaging: true,
                acknowledgeHistoricalImpact: true,
            }),
            3,
        );
        expect(notifications.push).toHaveBeenCalledWith(
            expect.objectContaining({ message: 'Existing purchases and containing packages now use the corrected packaging.' }),
        );
    });

    it('shows the same yellow notice for archived corrections without a second confirmation or reactivation', async () => {
        const archived = { ...variant, isPreferred: false, isArchived: true };
        component.variants = [archived];
        component.showArchived = true;
        fixture.detectChanges();
        const edit = Array.from(fixture.nativeElement.querySelectorAll('button') as NodeListOf<HTMLButtonElement>).find(
            (button) => button.textContent?.trim() === 'Correct archived package',
        );
        expect(edit).toBeDefined();
        edit?.click();
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
        expect(component.correctExistingPackaging).toBe(true);
        expect(fixture.nativeElement.textContent).toContain('remain archived');
        const option: HTMLInputElement = fixture.nativeElement.querySelector('input[name="correctExistingPackaging"]');
        expect(option.checked).toBe(true);
        expect(option.disabled).toBe(true);
        expect(option.closest('label')?.textContent?.trim()).toBe('Correct existing package. This will affect historical purchases.');
        expect(option.closest('label')?.classList.contains('bg-amber-50')).toBe(true);
        expect(fixture.nativeElement.querySelector('input[name="correctionAcknowledged"]')).toBeNull();
        expect(fixture.nativeElement.querySelector('input[name="preferred"]')).toBeNull();
        await component.save();
        expect(data.saveItemPackaging).toHaveBeenCalledWith(
            10,
            expect.objectContaining({ correctExistingPackaging: true, acknowledgeHistoricalImpact: true, isPreferred: false }),
            3,
        );
    });

    it('does not send correction consent after the correction option is unchecked', async () => {
        component.start(variant, true);
        component.correctExistingPackaging = true;
        fixture.detectChanges();
        await fixture.whenStable();
        const option: HTMLInputElement = fixture.nativeElement.querySelector('input[name="correctExistingPackaging"]');
        option.click();
        fixture.detectChanges();
        await fixture.whenStable();
        expect(component.correctExistingPackaging).toBe(false);
        await component.save();
        const request = data.saveItemPackaging.mock.calls[0][1];
        expect(request).not.toHaveProperty('correctExistingPackaging');
        expect(request).not.toHaveProperty('acknowledgeHistoricalImpact');
        expect(data.saveItemPackaging.mock.calls[0][2]).toBe(variant.id);
    });

    it('does not allow correction mode without an existing package to correct', async () => {
        component.start();
        currentDraft().name = 'New package';
        component.correctExistingPackaging = true;
        await component.save();
        expect(data.saveItemPackaging).not.toHaveBeenCalled();
    });

    it('resets correction mode when starting another edit or changing products', () => {
        component.start(variant, true);
        component.correctExistingPackaging = true;
        component.start(variant, true);
        expect(component.correctExistingPackaging).toBe(false);
        component.correctExistingPackaging = true;
        component.itemId = 20;
        component.ngOnChanges();
        expect(component.correctExistingPackaging).toBe(false);
    });

    it('duplicates without copying preference or barcode, or replacing the original', async () => {
        component.start({ ...variant, barcode: '1234' });
        expect(component.draft).toMatchObject({
            measurements: [
                { kind: 'volume', value: 330, unit: 'ml' },
                { kind: 'count', value: 1, unit: 'pcs' },
            ],
            isPreferred: false,
            barcode: null,
        });
        await component.save();
        expect(data.saveItemPackaging.mock.calls[0][2]).toBeUndefined();
        expect(data.saveItemPackaging.mock.calls[0][1]).not.toHaveProperty('containerId');
    });

    it('renders only the selected measurements in an independent editor', async () => {
        component.start(variant, true);
        fixture.detectChanges();
        await fixture.whenStable();
        expect(fixture.nativeElement.textContent).toContain('Measurements (optional)');
        expect(fixture.nativeElement.querySelector('input[name="measurement-volume"]').value).toBe('330');
        expect(fixture.nativeElement.querySelector('input[name="measurement-mass"]')).toBeNull();
        expect(fixture.nativeElement.querySelector('form')).toBeNull();
        const saveButton = Array.from(fixture.nativeElement.querySelectorAll('button') as NodeListOf<HTMLButtonElement>).find(
            (button) => button.textContent?.trim() === 'Save packaging',
        );
        expect(saveButton?.type).toBe('button');
        expect(saveButton?.disabled).toBe(false);
    });

    it.each([
        { kind: 'volume', value: 0, unit: 'ml' },
        { kind: 'volume', value: 330, unit: '' },
        { kind: 'mass', value: 100, unit: 'ml' },
        { kind: 'count', value: 0.5, unit: 'pcs' },
        { kind: 'count', value: 2147483648, unit: 'pcs' },
    ])('does not submit invalid packaging: %p', async (patch) => {
        component.start(variant);
        if (component.draft) component.draft.measurements = [patch as PackagingMeasurement];
        expect(component.valid).toBe(false);
        await component.save();
        expect(data.saveItemPackaging).not.toHaveBeenCalled();
    });

    it('retains the draft on save failure for retry', async () => {
        component.start(variant, true);
        data.saveItemPackaging.mockRejectedValue(new Error('Unavailable'));
        await component.save();
        expect(component.draft).toBeDefined();
        expect(component.saving).toBe(false);
        expect(notifications.error).toHaveBeenCalled();
    });

    it('ignores a completed save after switching products', async () => {
        let finish!: (value: ItemPackagingDTO) => void;
        data.saveItemPackaging.mockReturnValue(new Promise<ItemPackagingDTO>((resolve) => (finish = resolve)));
        component.start(variant);
        const emitted = jest.spyOn(component.saved, 'emit');
        const pending = component.save();
        component.itemId = 20;
        component.ngOnChanges();
        component.draft = { ...variant, name: 'New product draft' };
        finish(variant);
        await pending;
        expect(emitted).not.toHaveBeenCalled();
        expect(component.draft?.name).toBe('New product draft');
    });

    it('handles Enter locally without submitting the surrounding transfer form', async () => {
        component.start(variant);
        fixture.detectChanges();
        await fixture.whenStable();
        const save = jest.spyOn(component, 'save').mockResolvedValue();
        const event = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
        fixture.nativeElement.querySelector('input[name="measurement-volume"]').dispatchEvent(event);
        expect(event.defaultPrevented).toBe(true);
        expect(save).toHaveBeenCalledTimes(1);
    });

    it('changes preference and archives without editing shared container contents', async () => {
        await component.setState(variant, 'prefer');
        await component.setState(variant, 'archive');
        expect(data.setItemPackagingState.mock.calls).toEqual([
            [10, 3, 'prefer'],
            [10, 3, 'archive'],
        ]);
    });

    it('shows Unarchive between Correct archived package and Delete and returns the package to the active list', async () => {
        const restored = { ...variant, isPreferred: false };
        component.variants = [{ ...restored, isArchived: true }];
        data.getItemPackaging.mockResolvedValue([restored]);
        const changeState = jest.spyOn(component, 'setState');
        const options = jest.spyOn(component.optionsRefreshed, 'emit');
        fixture.detectChanges();

        expect(fixture.nativeElement.textContent).not.toContain('Unarchive');
        fixture.nativeElement.querySelector('input[type="checkbox"]').click();
        fixture.detectChanges();
        const row: HTMLElement = fixture.nativeElement.querySelector('li');
        const actions = Array.from(row.querySelectorAll('button'));
        expect(actions.map((button) => button.textContent?.trim())).toEqual(['Correct archived package', 'Unarchive', 'Delete']);
        actions[1].click();
        await changeState.mock.results[0].value;
        fixture.detectChanges();

        expect(data.setItemPackagingState).toHaveBeenCalledWith(10, variant.id, 'unarchive');
        expect(options).toHaveBeenCalledWith([restored]);
        expect(fixture.nativeElement.textContent).not.toContain('Unarchive');
        expect(fixture.nativeElement.textContent).not.toContain('Archived · kept for past purchases');
        expect(fixture.nativeElement.textContent).toContain('Can · 330 ml · 1 per pack');
    });

    it('offers Delete for unused packages and Archive for other active packages', () => {
        component.variants = [
            variant,
            { ...variant, id: 4, name: 'Used', canDelete: false },
            { ...variant, id: 5, name: 'Unknown usage', canDelete: undefined },
            { ...variant, id: 6, name: 'Unused archived', isArchived: true },
        ];
        component.showArchived = true;
        fixture.detectChanges();
        const rows: NodeListOf<HTMLLIElement> = fixture.nativeElement.querySelectorAll('li');
        const removalActions = Array.from(rows, (row) =>
            Array.from(row.querySelectorAll('button'), (button) => button.textContent?.trim()).filter((text) => text === 'Archive' || text === 'Delete'),
        );
        expect(removalActions).toEqual([['Delete'], ['Archive'], ['Archive'], ['Delete']]);

        const buttons: NodeListOf<HTMLButtonElement> = fixture.nativeElement.querySelectorAll('button[aria-label^="Delete packaging "]');
        expect(buttons).toHaveLength(2);
        expect(Array.from(buttons).every((button) => button.textContent?.trim() === 'Delete' && button.type === 'button')).toBe(true);
        expect(buttons[0].getAttribute('aria-label')).toContain('Can');
        expect(buttons[1].getAttribute('aria-label')).toContain('Unused archived');
    });

    it('confirms deletion, removes the package from the list and notifies the parent', async () => {
        const confirmation = jest.spyOn(window, 'confirm').mockReturnValue(true);
        const emitted = jest.spyOn(component.deleted, 'emit');
        const deletion = jest.spyOn(component, 'deleteVariant');
        data.getItemPackaging.mockResolvedValue([]);

        fixture.nativeElement.querySelector('button[aria-label^="Delete packaging "]').click();
        await deletion.mock.results[0].value;
        fixture.detectChanges();

        expect(confirmation).toHaveBeenCalledWith(expect.stringContaining('This cannot be undone.'));
        expect(data.deleteItemPackaging).toHaveBeenCalledWith(10, 3);
        expect(component.variants).toEqual([]);
        expect(emitted).toHaveBeenCalledWith(variant);
        expect(notifications.push).toHaveBeenCalledWith(expect.objectContaining({ title: 'Packaging Deleted' }));
        expect(component.saving).toBe(false);
    });

    it('does not delete a package when confirmation is cancelled', async () => {
        jest.spyOn(window, 'confirm').mockReturnValue(false);
        const emitted = jest.spyOn(component.deleted, 'emit');
        await component.deleteVariant(variant);
        expect(data.deleteItemPackaging).not.toHaveBeenCalled();
        expect(component.variants).toEqual([variant]);
        expect(emitted).not.toHaveBeenCalled();
    });

    it.each([false, undefined])('does not request deletion when eligibility is %p', async (canDelete) => {
        const confirmation = jest.spyOn(window, 'confirm').mockReturnValue(true);
        await component.deleteVariant({ ...variant, canDelete });
        expect(confirmation).not.toHaveBeenCalled();
        expect(data.deleteItemPackaging).not.toHaveBeenCalled();
    });

    it('refreshes stale eligibility after a rejected deletion without losing the edit draft', async () => {
        jest.spyOn(window, 'confirm').mockReturnValue(true);
        component.start(variant, true);
        const draft = component.draft;
        const emitted = jest.spyOn(component.deleted, 'emit');
        data.deleteItemPackaging.mockRejectedValue(new Error('Package is now in use'));
        data.getItemPackaging.mockResolvedValue([{ ...variant, canDelete: false }]);

        await component.deleteVariant(variant);
        fixture.detectChanges();

        expect(notifications.error).toHaveBeenCalledWith(expect.stringContaining('may now be in use'));
        expect(component.draft).toBe(draft);
        expect(component.variants).toHaveLength(1);
        expect(fixture.nativeElement.querySelector('button[aria-label^="Delete packaging "]')).toBeNull();
        expect(emitted).not.toHaveBeenCalled();
        expect(component.saving).toBe(false);
    });

    it('closes the deleted package’s editor and clears draft containment references', async () => {
        jest.spyOn(window, 'confirm').mockReturnValue(true);
        component.start(variant, true);
        data.getItemPackaging.mockResolvedValue([]);
        await component.deleteVariant(variant);
        expect(component.draft).toBeUndefined();
        expect(component.replacedId).toBeUndefined();

        component.variants = [variant];
        component.start();
        currentDraft().name = 'Draft box';
        component.onContainedPackagingChanged(variant.id);
        await component.deleteVariant(variant);
        expect(currentDraft()).toMatchObject({ name: 'Draft box', containedPackagingId: null, containedCount: null });
    });

    it('blocks duplicate deletion requests while saving', async () => {
        jest.spyOn(window, 'confirm').mockReturnValue(true);
        let finish!: (value: { message: string }) => void;
        data.deleteItemPackaging.mockReturnValue(new Promise((resolve) => (finish = resolve)));
        const pending = component.deleteVariant(variant);
        fixture.detectChanges();
        expect(fixture.nativeElement.querySelector('button[aria-label^="Delete packaging "]').disabled).toBe(true);
        await component.deleteVariant(variant);
        expect(data.deleteItemPackaging).toHaveBeenCalledTimes(1);
        finish({ message: 'Packaging deleted.' });
        await pending;
        expect(component.saving).toBe(false);
    });

    it('ignores a completed deletion after switching products', async () => {
        jest.spyOn(window, 'confirm').mockReturnValue(true);
        let finish!: (value: { message: string }) => void;
        data.deleteItemPackaging.mockReturnValue(new Promise((resolve) => (finish = resolve)));
        const emitted = jest.spyOn(component.deleted, 'emit');
        const pending = component.deleteVariant(variant);
        component.itemId = 20;
        data.getItemPackaging.mockResolvedValue([]);
        component.ngOnChanges();
        component.draft = { name: 'New product draft' };
        finish({ message: 'Packaging deleted.' });
        await pending;
        expect(emitted).not.toHaveBeenCalled();
        expect(notifications.push).not.toHaveBeenCalled();
        expect(component.draft?.name).toBe('New product draft');
    });

    it('shows read-only packaging without edit actions', () => {
        component.readonly = true;
        fixture.detectChanges();
        expect(fixture.nativeElement.textContent).not.toContain('Edit package');
        expect(fixture.nativeElement.textContent).not.toContain('Correct archived package');
        expect(fixture.nativeElement.textContent).not.toContain('Add packaging variant');
        expect(fixture.nativeElement.textContent).not.toContain('Manage shared / legacy containers');
        expect(fixture.nativeElement.querySelector('button[aria-label^="Delete packaging "]')).toBeNull();
    });

    it('previews and saves a named 24-can box with no manually stored total', async () => {
        const can = { ...variant, name: 'Can', volume: 0.25, volumeUnit: 'l' };
        component.variants = [can];
        component.start();
        if (!component.draft) throw new Error('Missing draft');
        component.draft.name = 'Box';
        component.onContainedPackagingChanged(can.id);
        component.draft.containedCount = 24;
        fixture.detectChanges();
        await fixture.whenStable();
        expect(component.valid).toBe(true);
        expect(component.draftSummary).toBe('Box · 24 × Can · 6 l');
        expect(component.draftPerItem).toBe('0.25 l');
        expect(fixture.nativeElement.textContent).toContain('6 l');
        expect(fixture.nativeElement.querySelector('input[name="volume"]')).toBeNull();
        await component.save();
        expect(data.saveItemPackaging).toHaveBeenCalledWith(
            10,
            expect.objectContaining({
                name: 'Box',
                containedPackagingId: 3,
                containedCount: 24,
                volume: null,
                volumeUnit: null,
                itemCount: null,
            }),
            undefined,
        );
    });

    it('retains an archived contained version while excluding self and descendant choices', () => {
        const can = { ...variant, name: 'Can', isArchived: true };
        const box = { ...variant, id: 4, name: 'Box', containedPackagingId: 3, containedCount: 24, volume: 7920, itemCount: 24 };
        const pallet = { ...box, id: 5, name: 'Pallet', containedPackagingId: 4, containedCount: 10 };
        component.variants = [can, box, pallet];
        component.start(box, true);
        expect(component.containedOptions.map((p) => p.id)).toEqual([3]);
        expect(component.draft).toMatchObject({ name: 'Box', containedPackagingId: 3, volume: null, itemCount: null });
        expect(component.valid).toBe(true);
    });

    it('requires a packaging name without requiring a legacy container link', () => {
        component.start();
        expect(component.valid).toBe(false);
        if (component.draft) component.draft.name = 'Can';
        expect(component.valid).toBe(true);
        expect(component.draft).not.toHaveProperty('containerId');
    });

    it('saves a kg quantity basis without a fixed mass and preserves it when editing or duplicating', async () => {
        component.start(variant);
        component.onQuantityUnitChanged('kg');
        expect(component.valid).toBe(true);
        expect(currentDraft()).toMatchObject({ quantityUnit: 'kg', measurements: [], containedPackagingId: null });
        fixture.detectChanges();
        await fixture.whenStable();
        expect(fixture.nativeElement.querySelector('input[name="measurement-mass"]')).toBeNull();
        expect(fixture.nativeElement.querySelector('select[name="quantityUnit"]')).not.toBeNull();
        expect(component.draftSummary).toContain('variable quantity · kg');
        await component.save();
        expect(data.saveItemPackaging).toHaveBeenCalledWith(10, expect.objectContaining({ quantityUnit: 'kg', measurements: [] }), undefined);
        const weighed = { ...variant, quantityUnit: 'kg', measurements: [] };
        component.start(weighed);
        expect(currentDraft().quantityUnit).toBe('kg');
        component.variants = [weighed];
        component.start(weighed, true);
        component.correctExistingPackaging = true;
        component.onQuantityUnitChanged('g');
        expect(component.valid).toBe(false);
    });

    it('excludes variable packages from containment options and clears variable mode on choosing containment', () => {
        const variable = { ...variant, id: 8, quantityUnit: 'kg', measurements: [] };
        component.variants = [variant, variable];
        component.start();
        expect(component.containedOptions.map((option) => option.id)).toEqual([variant.id]);
        component.onQuantityUnitChanged('kg');
        component.onContainedPackagingChanged(variant.id);
        expect(currentDraft().quantityUnit).toBeNull();
    });

    it('adds and removes optional coverage and pieces without displaying mandatory grocery fields', async () => {
        component.start();
        currentDraft().name = 'Tile box';
        component.measurementToAdd = 'coverage';
        component.addMeasurement();
        expect(component.valid).toBe(false);
        measurement('coverage').value = 1.44;
        component.measurementToAdd = 'count';
        component.addMeasurement();
        measurement('count').value = 8;
        fixture.detectChanges();
        await fixture.whenStable();
        expect(component.valid).toBe(true);
        expect(component.draftSummary).toContain('1.44 m²');
        expect(component.draftPerItem).toBe('0.18 m²');
        expect(component.availableMeasurements.map((definition) => definition.kind)).not.toContain('coverage');
        expect(fixture.nativeElement.querySelector('input[name="measurement-mass"]')).toBeNull();
        component.removeMeasurement('coverage');
        component.removeMeasurement('count');
        fixture.detectChanges();
        expect(component.valid).toBe(true);
        expect(fixture.nativeElement.textContent).toContain('No fixed measurements.');
        await component.save();
        expect(data.saveItemPackaging).toHaveBeenCalledWith(10, expect.objectContaining({ measurements: [] }), undefined);
    });

    it('deep-copies typed measurements when duplicating or editing a package', () => {
        const typed: ItemPackagingDTO = { ...variant, measurements: [{ kind: 'coverage', value: 1.44, unit: 'm2' }] };
        component.start(typed, true);
        measurement('coverage').value = 2;
        expect(typed.measurements?.[0].value).toBe(1.44);
    });

    it('derives coverage on outer packages and clears leaf measurements when choosing containment', () => {
        const tiles: ItemPackagingDTO = { ...variant, measurements: [{ kind: 'coverage', value: 1.44, unit: 'm2' }] };
        component.variants = [tiles];
        component.start(tiles);
        currentDraft().name = 'Pallet';
        component.onContainedPackagingChanged(tiles.id);
        currentDraft().containedCount = 10;
        expect(currentDraft().measurements).toEqual([]);
        expect(component.calculatedContents?.measurements[0].value).toBeCloseTo(14.4);
        expect(component.draftPerItem).toBe('');
    });
});
