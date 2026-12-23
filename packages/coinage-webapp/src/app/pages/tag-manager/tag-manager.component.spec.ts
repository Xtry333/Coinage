import { ComponentFixture, TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';

import { CoinageRoutes } from '../../app-routing/app-routes';
import { CoinageDataService } from '../../services/coinage.data-service';
import { TagManagerComponent } from './tag-manager.component';

describe('Tag manager', () => {
    const tag = { id: 8, name: 'Food', color: '#16a34a', isArchived: false, itemCount: 0, transferCount: 0 };
    let fixture: ComponentFixture<TagManagerComponent>;
    let page: TagManagerComponent;
    let dialog: HTMLDialogElement;
    let data: { getTagUsage: jest.Mock; saveTag: jest.Mock; setTagArchived: jest.Mock; deleteTag: jest.Mock };

    beforeEach(async () => {
        data = {
            getTagUsage: jest.fn().mockReturnValue(of([tag])),
            saveTag: jest.fn().mockResolvedValue({ insertedId: 12 }),
            setTagArchived: jest.fn().mockResolvedValue({ message: 'Updated' }),
            deleteTag: jest.fn().mockResolvedValue({ message: 'Tag deleted.' }),
        };
        await TestBed.configureTestingModule({
            imports: [TagManagerComponent],
            providers: [{ provide: CoinageDataService, useValue: data }],
        }).compileComponents();
        fixture = TestBed.createComponent(TagManagerComponent);
        page = fixture.componentInstance;
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
        dialog = fixture.nativeElement.querySelector('dialog');
        dialog.showModal = jest.fn();
        dialog.close = jest.fn();
    });

    it('uses the authenticated management route', () => {
        expect(CoinageRoutes.TagManagerPage.getUrl({})).toBe('/manage/tags');
        expect(CoinageRoutes.TagManagerPage.getRoute().canActivate).toEqual(CoinageRoutes.CategoryManagerPage.getRoute().canActivate);
    });

    it('searches by name and shows newly created tags even when the previous search would hide them', async () => {
        page.query = 'FOO';
        expect(page.matches).toEqual([tag]);
        page.open();
        page.name = '   ';
        await page.save();
        expect(data.saveTag).not.toHaveBeenCalled();
        page.name = '  Travel  ';
        page.color = '#2563eb';
        await page.save();
        expect(data.saveTag).toHaveBeenCalledWith({ name: 'Travel', color: '#2563eb' });
        expect(page.matches).toContainEqual({ ...tag, id: 12, name: 'Travel', color: '#2563eb' });
        expect(dialog.close).toHaveBeenCalled();
    });

    it('keeps the original tag on conflict and lets the user retry a rename and clear the color', async () => {
        fixture.nativeElement.querySelector('.entry').click();
        data.saveTag.mockRejectedValueOnce({ status: 409 }).mockResolvedValueOnce({ insertedId: 8 });
        page.name = 'Other';
        page.color = null;
        await page.save();
        expect(page.error).toContain('already exists');
        expect(page.tags).toEqual([tag]);
        expect(dialog.close).not.toHaveBeenCalled();
        page.name = 'Groceries';
        await page.save();
        expect(data.saveTag).toHaveBeenLastCalledWith({ id: 8, name: 'Groceries', color: null });
        expect(page.tags).toEqual([{ ...tag, name: 'Groceries', color: null }]);
    });

    it('requires confirmation and only removes a tag after successful deletion', async () => {
        page.open(tag);
        fixture.detectChanges();
        const click = (name: string) => {
            Array.from(dialog.querySelectorAll('button'))
                .find((button) => button.textContent?.trim() === name)!
                .click();
            fixture.detectChanges();
        };
        click('Delete');
        click('Back');
        expect(data.deleteTag).not.toHaveBeenCalled();
        click('Delete');
        data.deleteTag.mockRejectedValueOnce(new Error());
        click('Delete tag');
        await fixture.whenStable();
        fixture.detectChanges();
        expect(page.tags).toEqual([tag]);
        expect(page.error).toContain('Could not delete');
        click('Delete tag');
        await fixture.whenStable();
        expect(data.deleteTag).toHaveBeenCalledWith(8);
        expect(page.tags).toEqual([]);
    });

    it.each([
        [1, 0],
        [0, 1],
        [3, 5],
    ])('protects tags linked to %i items and %i transfers', async (itemCount, transferCount) => {
        const used = { ...tag, itemCount, transferCount };
        page.tags = [used];
        fixture.detectChanges();
        expect(fixture.nativeElement.querySelector('[aria-label="Delete Food"]')).toBeNull();
        expect(fixture.nativeElement.querySelector('[aria-label="Archive Food"]')).not.toBeNull();
        page.open(used, true);
        expect(dialog.showModal).not.toHaveBeenCalled();
        await page.toggleArchive(used);
        expect(data.setTagArchived).toHaveBeenCalledWith(8, true);
        expect(page.matches).toEqual([]);
        page.showArchived = true;
        expect(page.matches).toEqual([used]);
        await page.toggleArchive(used);
        expect(data.setTagArchived).toHaveBeenLastCalledWith(8, false);
        expect(data.deleteTag).not.toHaveBeenCalled();
    });

    it('refreshes stale usage after a deletion conflict', async () => {
        page.open(tag, true);
        data.deleteTag.mockRejectedValueOnce({ status: 409 });
        data.getTagUsage.mockReturnValueOnce(of([{ ...tag, itemCount: 1 }]));
        await page.remove();
        expect(page.canDelete(page.tags[0])).toBe(false);
        expect(page.message).toContain('cannot be deleted');
        expect(dialog.close).toHaveBeenCalled();
    });

    it('can retry loading after a network error', async () => {
        data.getTagUsage.mockReturnValueOnce(throwError(() => new Error()));
        await page.load();
        expect(page.loadFailed).toBe(true);
        await page.load();
        expect(page.loadFailed).toBe(false);
        expect(page.tags).toEqual([tag]);
    });
});
