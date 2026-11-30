import { NO_ERRORS_SCHEMA } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FormsModule } from '@angular/forms';
import { NgSelectModule } from '@ng-select/ng-select';
import { of } from 'rxjs';

import { ItemPackagingDTO, PackagingMeasurement, PackagingMeasurementKind } from '@app/interfaces';

import { CoinageDataService } from '../../services/coinage.data-service';
import { NotificationService } from '../../services/notification.service';
import { ItemPackagingComponent } from './item-packaging.component';

const variant: ItemPackagingDTO = {
    id: 3,
    itemId: 10,
    containerId: 7,
    containerName: 'Can',
    volume: 330,
    volumeUnit: 'ml',
    weight: null,
    weightUnit: null,
    itemCount: 1,
    barcode: null,
    isPreferred: true,
    isArchived: false,
};

describe('ItemPackagingComponent', () => {
    let component: ItemPackagingComponent;
    let fixture: ComponentFixture<ItemPackagingComponent>;
    let data: {
        getItemPackaging: jest.Mock;
        getContainerList: jest.Mock;
        saveItemPackaging: jest.Mock;
        setItemPackagingState: jest.Mock;
        createContainerFormat: jest.Mock;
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
            getContainerList: jest.fn().mockReturnValue(of([{ id: 7, name: 'Can' }])),
            saveItemPackaging: jest.fn().mockResolvedValue({ ...variant, id: 4, volume: 500 }),
            setItemPackagingState: jest.fn().mockResolvedValue({ insertedId: 3 }),
            createContainerFormat: jest.fn().mockResolvedValue({ id: 8, name: 'Bottle' }),
        };
        notifications = { push: jest.fn(), error: jest.fn() };
        await TestBed.configureTestingModule({
            imports: [FormsModule, NgSelectModule],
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

    it('shows available sizes without relying on any purchase history', () => {
        expect(fixture.nativeElement.textContent).toContain('Can · 330 ml · 1 per pack');
        expect(fixture.nativeElement.textContent).toContain('Preferred');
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
                containerId: 7,
                measurements: expect.arrayContaining([{ kind: 'volume', value: 500, unit: 'ml' }]),
            }),
            3,
        );
        expect(variant.volume).toBe(330);
        expect(component.draft).toBeUndefined();
        expect(emitted).toHaveBeenCalledWith(expect.objectContaining({ id: 4 }));
        expect(notifications.push).toHaveBeenCalledWith(expect.objectContaining({ message: 'Existing purchases retain their original sizes.' }));
    });

    it('defaults to archiving and replacing a current package, with an opt-in correction requiring consent', async () => {
        component.start(variant, true);
        expect(component.correctExistingPackaging).toBe(false);
        component.correctExistingPackaging = true;
        fixture.detectChanges();
        await fixture.whenStable();
        expect(fixture.nativeElement.textContent).toContain('Past purchases and any packages containing it');
        const save = Array.from(fixture.nativeElement.querySelectorAll('button') as NodeListOf<HTMLButtonElement>).find(
            (button) => button.textContent?.trim() === 'Save correction',
        );
        expect(save?.disabled).toBe(true);
        await component.save();
        expect(data.saveItemPackaging).not.toHaveBeenCalled();
        component.correctionAcknowledged = true;
        if (component.draft) {
            component.draft.name = 'Corrected can';
            measurement('volume').value = 350;
        }
        fixture.detectChanges();
        expect(save?.disabled).toBe(false);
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

    it('offers corrections for archived packages without making them preferred or silently accepting historical impact', async () => {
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
        expect(component.correctExistingPackaging).toBe(true);
        expect(component.correctionAcknowledged).toBe(false);
        expect(fixture.nativeElement.textContent).toContain('remain archived');
        expect(fixture.nativeElement.querySelector('input[name="preferred"]')).toBeNull();
        await component.save();
        expect(data.saveItemPackaging).not.toHaveBeenCalled();
        component.correctionAcknowledged = true;
        await component.save();
        expect(data.saveItemPackaging).toHaveBeenCalledWith(
            10,
            expect.objectContaining({ correctExistingPackaging: true, acknowledgeHistoricalImpact: true, isPreferred: false }),
            3,
        );
    });

    it('resets correction mode and consent when starting another edit or changing products', () => {
        component.start(variant, true);
        component.correctExistingPackaging = true;
        component.correctionAcknowledged = true;
        component.start(variant, true);
        expect(component.correctExistingPackaging).toBe(false);
        expect(component.correctionAcknowledged).toBe(false);
        component.correctExistingPackaging = true;
        component.correctionAcknowledged = true;
        component.itemId = 20;
        component.ngOnChanges();
        expect(component.correctExistingPackaging).toBe(false);
        expect(component.correctionAcknowledged).toBe(false);
    });

    it('duplicates without replacing the original or copying its preferred flag/barcode', async () => {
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

    it('reuses container formats and only creates a new format when necessary', async () => {
        expect((await component.addContainer(' can ')).id).toBe(7);
        expect(data.createContainerFormat).not.toHaveBeenCalled();
        expect((await component.addContainer('Bottle')).id).toBe(8);
        expect(data.createContainerFormat).toHaveBeenCalledWith('Bottle');
    });

    it('shows read-only packaging without edit actions', () => {
        component.readonly = true;
        fixture.detectChanges();
        expect(fixture.nativeElement.textContent).not.toContain('Edit package');
        expect(fixture.nativeElement.textContent).not.toContain('Correct archived package');
        expect(fixture.nativeElement.textContent).not.toContain('Add packaging variant');
        expect(fixture.nativeElement.textContent).not.toContain('Manage shared / legacy containers');
    });

    it('offers old and unused shared definitions separately from history-safe product edits', () => {
        component.containers.push({ id: 99, name: 'Old unused bottle', weight: null, weightUnit: null, volume: 500, volumeUnit: 'ml', itemCount: null });
        component.editSharedContainer(7);
        fixture.detectChanges();
        expect(fixture.nativeElement.textContent).toContain('99 · Old unused bottle · 500 ml');
        expect(fixture.nativeElement.querySelector('app-shared-container-editor')).not.toBeNull();
        expect(component.draft).toBeUndefined();
        expect(component.editingContainer?.id).toBe(7);
    });

    it('refreshes product variants and shared names after a shared container edit', async () => {
        data.getItemPackaging.mockResolvedValue([{ ...variant, containerName: 'Tin', volume: 350 }]);
        await component.onSharedContainerSaved();
        expect(component.variants[0]).toMatchObject({ containerName: 'Tin', volume: 350 });
        expect(component.editingContainerId).toBeNull();
    });

    it('previews and saves a named 24-can box with no manually stored total', async () => {
        const can = { ...variant, name: 'Can', containerId: null, volume: 0.25, volumeUnit: 'l' };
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
        expect(component.draft?.containerId).toBeNull();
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
