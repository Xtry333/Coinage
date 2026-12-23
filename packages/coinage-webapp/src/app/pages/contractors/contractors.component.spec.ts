import { ComponentFixture, TestBed } from '@angular/core/testing';
import { of } from 'rxjs';

import { CoinageRoutes } from '../../app-routing/app-routes';
import { CoinageDataService } from '../../services/coinage.data-service';
import { ContractorsComponent } from './contractors.component';

describe('Contractors', () => {
    let fixture: ComponentFixture<ContractorsComponent>;
    let page: ContractorsComponent;
    let dialog: HTMLDialogElement;
    let data: { getContractorUsage: jest.Mock; postCreateContractor: jest.Mock; deleteContractor: jest.Mock };

    beforeEach(async () => {
        data = {
            getContractorUsage: jest.fn().mockReturnValue(
                of([
                    { id: 1, name: 'Cafe', transferCount: 0, isArchived: false },
                    { id: 2, name: 'Shop', transferCount: 1, isArchived: false },
                    { id: 3, name: 'Office', transferCount: 12, isArchived: true },
                ]),
            ),
            postCreateContractor: jest.fn().mockResolvedValue({ insertedId: 2 }),
            deleteContractor: jest.fn().mockResolvedValue({ message: 'Contractor deleted.' }),
        };
        await TestBed.configureTestingModule({
            imports: [ContractorsComponent],
            providers: [{ provide: CoinageDataService, useValue: data }],
        }).compileComponents();
        fixture = TestBed.createComponent(ContractorsComponent);
        page = fixture.componentInstance;
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
        dialog = fixture.nativeElement.querySelector('dialog');
        dialog.showModal = jest.fn();
        dialog.close = jest.fn();
    });

    it('uses the guarded contractors route', () => {
        expect(CoinageRoutes.ContractorsPage.getUrl({})).toBe('/manage/contractors');
        expect(CoinageRoutes.ContractorsPage.getRoute().canActivate).toEqual(CoinageRoutes.TagManagerPage.getRoute().canActivate);
    });

    it('shows delete exclusively for unused contractors and archive from the first transfer', () => {
        const rows: HTMLTableRowElement[] = Array.from(fixture.nativeElement.querySelectorAll('tbody tr'));
        expect(rows.map((row) => row.cells[1].textContent?.trim())).toEqual(['0', '1']);
        expect(rows.map((row) => row.cells[2].textContent?.trim())).toEqual(['Delete', 'Archive']);
        page.requestDelete(page.contractors[1]);
        expect(dialog.showModal).not.toHaveBeenCalled();
    });

    it('requires confirmation before deleting an unused contractor', async () => {
        fixture.nativeElement.querySelector('[aria-label="Delete Cafe"]').click();
        expect(dialog.showModal).toHaveBeenCalled();
        expect(data.deleteContractor).not.toHaveBeenCalled();
        await page.confirmDelete();
        expect(data.deleteContractor).toHaveBeenCalledWith(1);
        expect(page.contractors.map((row) => row.id)).toEqual([2, 3]);
        expect(dialog.close).toHaveBeenCalled();
    });

    it('refreshes the count and replaces Delete with Archive after a conflict', async () => {
        page.requestDelete(page.contractors[0]);
        data.deleteContractor.mockRejectedValueOnce({ status: 409 });
        data.getContractorUsage.mockReturnValueOnce(of([{ ...page.contractors[0], transferCount: 1 }]));
        await page.confirmDelete();
        fixture.detectChanges();
        expect(page.message).toContain('cannot be deleted');
        expect(fixture.nativeElement.querySelector('[aria-label="Archive Cafe"]')).not.toBeNull();
        expect(fixture.nativeElement.querySelector('[aria-label="Delete Cafe"]')).toBeNull();
    });

    it('archives and restores contractors without removing their transfers', async () => {
        const shop = page.contractors[1];
        await page.toggleArchive(shop);
        expect(data.postCreateContractor).toHaveBeenCalledWith({ id: 2, name: 'Shop', isArchived: true });
        expect(page.matches).not.toContain(shop);
        page.showArchived = true;
        page.query = 'SHOP';
        expect(page.matches).toEqual([shop]);
        await page.toggleArchive(shop);
        expect(data.postCreateContractor).toHaveBeenLastCalledWith({ id: 2, name: 'Shop', isArchived: false });
        expect(shop).toMatchObject({ transferCount: 1, isArchived: false });
        expect(data.deleteContractor).not.toHaveBeenCalled();
    });
});
