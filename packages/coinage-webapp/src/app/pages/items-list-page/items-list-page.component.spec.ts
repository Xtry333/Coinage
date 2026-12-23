import { NO_ERRORS_SCHEMA } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FormsModule } from '@angular/forms';
import { RouterTestingModule } from '@angular/router/testing';
import { NgSelectModule } from '@ng-select/ng-select';
import { of } from 'rxjs';

import { CreateEditItemDTO } from '@app/interfaces';

import { TagSelectorComponent } from '../../components/tag-selector/tag-selector.component';
import { DialogNgSelectDirective } from '../../core/directives/dialog-ng-select.directive';
import { ItemsListTableComponent } from '../../items-list-table/items-list-table.component';
import { CoinageDataService } from '../../services/coinage.data-service';
import { ItemsListPageComponent } from './items-list-page.component';

describe('Items page creation', () => {
    let fixture: ComponentFixture<ItemsListPageComponent>;
    let page: ItemsListPageComponent;
    let dialog: HTMLDialogElement;
    let data: { postCreateItem: jest.Mock; getItemsWithPackaging: jest.Mock };

    beforeEach(async () => {
        data = {
            postCreateItem: jest.fn().mockResolvedValue({ insertedId: 12 }),
            getItemsWithPackaging: jest.fn().mockReturnValue(of([])),
        };
        await TestBed.configureTestingModule({
            imports: [FormsModule, RouterTestingModule, NgSelectModule, DialogNgSelectDirective],
            declarations: [ItemsListPageComponent, ItemsListTableComponent, TagSelectorComponent],
            providers: [{ provide: CoinageDataService, useValue: { ...data, getCategoryList: () => of([]), getTags: () => of([]) } }],
            schemas: [NO_ERRORS_SCHEMA],
        }).compileComponents();
        fixture = TestBed.createComponent(ItemsListPageComponent);
        page = fixture.componentInstance;
        fixture.detectChanges();
        dialog = fixture.nativeElement.querySelector('dialog');
        dialog.showModal = jest.fn();
        dialog.close = jest.fn();
        fixture.nativeElement.querySelector('.page-header button').click();
        fixture.detectChanges();
        await fixture.whenStable();
    });

    it('creates an item from just its name, refreshes the list and links to the item', async () => {
        expect(dialog.showModal).toHaveBeenCalled();
        const input = dialog.querySelector<HTMLInputElement>('#new-item-name')!;
        input.value = ' Milk ';
        input.dispatchEvent(new Event('input'));
        fixture.detectChanges();
        data.getItemsWithPackaging.mockReturnValue(of([{ id: 12, name: 'Milk', categoryId: 0, tags: [] }]));
        dialog.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
        await fixture.whenStable();
        fixture.detectChanges();
        expect(data.postCreateItem).toHaveBeenCalledWith(new CreateEditItemDTO(null, null, 'Milk', null, []));
        expect(dialog.close).toHaveBeenCalled();
        expect(fixture.nativeElement.querySelector('tbody').textContent).toContain('Milk');
        expect(fixture.nativeElement.querySelector('.page-header a').getAttribute('href')).toBe('/item/details/12');
    });

    it('blocks blank names and duplicate submissions, and retains tags after an error', async () => {
        page.name = '   ';
        await page.createItem();
        expect(data.postCreateItem).not.toHaveBeenCalled();
        page.name = 'Coffee';
        page.tagIds = [3];
        data.postCreateItem.mockRejectedValueOnce(new Error());
        await Promise.all([page.createItem(), page.createItem()]);
        expect(data.postCreateItem).toHaveBeenCalledTimes(1);
        expect(page.error).toContain('Could not create');
        expect(dialog.close).not.toHaveBeenCalled();
        await page.createItem();
        expect(data.postCreateItem).toHaveBeenLastCalledWith(new CreateEditItemDTO(null, null, 'Coffee', null, [3]));
        expect(dialog.close).toHaveBeenCalled();
    });
});
