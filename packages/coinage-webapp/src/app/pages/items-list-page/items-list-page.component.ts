import { ChangeDetectionStrategy, Component, ElementRef, ViewChild } from '@angular/core';

import { CreateEditItemDTO } from '@app/interfaces';

import { CoinageRoutes } from '../../app-routing/app-routes';
import type { ItemsListTableComponent } from '../../items-list-table/items-list-table.component';
import { CoinageDataService } from '../../services/coinage.data-service';

@Component({
    selector: 'app-items-list-page',
    templateUrl: './items-list-page.component.html',
    styleUrls: ['./items-list-page.component.css'],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false,
})
export class ItemsListPageComponent {
    @ViewChild('editor') private editor!: ElementRef<HTMLDialogElement>;
    @ViewChild('items') private table!: ItemsListTableComponent;

    public name = '';
    public tagIds: number[] = [];
    public editing = false;
    public saving = false;
    public error = '';
    public created?: { name: string; url: string };

    public constructor(private readonly data: CoinageDataService) {}

    public openEditor(): void {
        this.name = '';
        this.tagIds = [];
        this.error = '';
        this.editing = true;
        this.editor.nativeElement.showModal();
    }

    public async createItem(): Promise<void> {
        const name = this.name.trim();
        if (this.saving || !name || name.length > 50) return;
        this.saving = true;
        this.error = '';
        try {
            const result = await this.data.postCreateItem(new CreateEditItemDTO(null, null, name, null, this.tagIds));
            if (result.error || !result.insertedId) throw new Error('Item not saved');
            this.created = { name, url: CoinageRoutes.TransferItemDetailsPage.getUrl({ id: result.insertedId }) };
        } catch {
            this.error = 'Could not create the item. Please try again.';
            return;
        } finally {
            this.saving = false;
        }
        this.editor.nativeElement.close();
        this.table.loadItems();
    }
}
