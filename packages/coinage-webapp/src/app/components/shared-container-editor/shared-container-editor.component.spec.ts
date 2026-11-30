import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FormsModule } from '@angular/forms';

import { ContainerDTO } from '@app/interfaces';

import { CoinageDataService } from '../../services/coinage.data-service';
import { NotificationService } from '../../services/notification.service';
import { SharedContainerEditorComponent } from './shared-container-editor.component';

describe('SharedContainerEditorComponent', () => {
    let fixture: ComponentFixture<SharedContainerEditorComponent>;
    let component: SharedContainerEditorComponent;
    let container: ContainerDTO;
    let data: { updateSharedContainer: jest.Mock };

    beforeEach(async () => {
        container = { id: 7, name: 'Can', weight: null, weightUnit: null, volume: 330, volumeUnit: 'ml', itemCount: 1 };
        data = { updateSharedContainer: jest.fn().mockResolvedValue({ insertedId: 7 }) };
        await TestBed.configureTestingModule({
            imports: [FormsModule],
            declarations: [SharedContainerEditorComponent],
            providers: [
                { provide: CoinageDataService, useValue: data },
                { provide: NotificationService, useValue: { push: jest.fn() } },
            ],
        }).compileComponents();
        fixture = TestBed.createComponent(SharedContainerEditorComponent);
        component = fixture.componentInstance;
        component.container = container;
        component.ngOnChanges();
        fixture.detectChanges();
        await fixture.whenStable();
    });

    it('offers a name-only editor without measurements or shared-size corrections', async () => {
        expect(fixture.nativeElement.textContent).toContain('Product packaging names and measurements stay unchanged');
        expect(fixture.nativeElement.querySelector('input[name="volume"]')).toBeNull();
        expect(fixture.nativeElement.querySelector('input[name="correctHistoricalSizes"]')).toBeNull();
        await component.save();
        expect(data.updateSharedContainer).not.toHaveBeenCalled();
    });

    it('copies only the name for editing and discards cached legacy size fields', async () => {
        if (!component.draft) throw new Error('Missing draft');
        component.draft.name = 'Tin';
        component.acknowledged = true;
        await component.save();
        expect(data.updateSharedContainer).toHaveBeenCalledWith(expect.objectContaining({ id: 7, name: 'Tin', volume: null, itemCount: null }));
        expect(container.name).toBe('Can');
        expect(container.volume).toBe(330);
    });

    it('requires fresh acknowledgement when switching formats', () => {
        component.acknowledged = true;
        component.container = { ...container, id: 8 };
        component.ngOnChanges();
        expect(component.acknowledged).toBe(false);
    });

    it('cancels without saving or mutating the shared format', () => {
        const cancelled = jest.spyOn(component.cancelled, 'emit');
        if (component.draft) component.draft.name = 'Unsaved';
        component.cancel();
        expect(cancelled).toHaveBeenCalled();
        expect(data.updateSharedContainer).not.toHaveBeenCalled();
        expect(container.name).toBe('Can');
    });

    it('keeps Enter local to the editor', () => {
        const save = jest.spyOn(component, 'save').mockResolvedValue();
        const event = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
        fixture.nativeElement.querySelector('input[name="name"]').dispatchEvent(event);
        expect(event.defaultPrevented).toBe(true);
        expect(save).toHaveBeenCalledTimes(1);
    });

    it('retains the draft and releases busy state on failure', async () => {
        data.updateSharedContainer.mockRejectedValue(new Error('Unavailable'));
        component.acknowledged = true;
        await component.save();
        expect(component.error).toBeTruthy();
        expect(component.draft?.name).toBe('Can');
        expect(component.saving).toBe(false);
    });

    it.each([{}, { error: 'Not saved' }])('retains edits and acknowledgement on an unsuccessful response: %p', async (response) => {
        data.updateSharedContainer.mockResolvedValue(response);
        component.acknowledged = true;
        await component.save();
        expect(component.error).toBeTruthy();
        expect(component.draft).toBeDefined();
        expect(component.saving).toBe(false);
        expect(component.acknowledged).toBe(true);
    });

    it('prevents duplicate submissions and cancellation while saving', async () => {
        let finish: (result: { insertedId: number }) => void = () => undefined;
        data.updateSharedContainer.mockReturnValue(new Promise((resolve) => (finish = resolve)));
        component.acknowledged = true;
        const busy = jest.spyOn(component.busyChange, 'emit');
        const cancelled = jest.spyOn(component.cancelled, 'emit');
        const first = component.save();
        await component.save();
        component.cancel();
        expect(data.updateSharedContainer).toHaveBeenCalledTimes(1);
        expect(cancelled).not.toHaveBeenCalled();
        expect(busy).toHaveBeenCalledWith(true);
        finish({ insertedId: 7 });
        await first;
        expect(busy).toHaveBeenLastCalledWith(false);
    });

    it('blocks an invalid format name', async () => {
        if (component.draft) component.draft.name = 'a'.repeat(65);
        component.acknowledged = true;
        await component.save();
        expect(data.updateSharedContainer).not.toHaveBeenCalled();
    });
});
