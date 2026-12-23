import { ChangeDetectionStrategy, Component, ElementRef, OnInit, ViewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { lastValueFrom } from 'rxjs';

import { TagUsageDTO } from '@app/interfaces';

import { ButtonComponent } from '../../core/button/button.component';
import { CoinageDataService } from '../../services/coinage.data-service';

@Component({
    selector: 'app-tag-manager',
    imports: [FormsModule, ButtonComponent],
    templateUrl: './tag-manager.component.html',
    styleUrl: './tag-manager.component.scss',
    changeDetection: ChangeDetectionStrategy.Eager,
})
export class TagManagerComponent implements OnInit {
    @ViewChild('editor') private editor!: ElementRef<HTMLDialogElement>;

    public readonly colors = ['#2563eb', '#8b5cf6', '#db2777', '#ef4444', '#f59e0b', '#16a34a', '#0891b2'];
    public tags: TagUsageDTO[] = [];
    public showArchived = false;
    public message = '';
    public query = '';
    public loading = true;
    public loadFailed = false;
    public selected?: TagUsageDTO;
    public name = '';
    public color: string | null = null;
    public confirming = false;
    public busy = false;
    public error = '';

    public constructor(private readonly data: CoinageDataService) {}

    public ngOnInit(): void {
        void this.load();
    }

    public async load(): Promise<void> {
        this.loading = true;
        this.loadFailed = false;
        try {
            this.tags = await lastValueFrom(this.data.getTagUsage());
        } catch {
            this.loadFailed = true;
        } finally {
            this.loading = false;
        }
    }

    public get matches(): TagUsageDTO[] {
        const term = this.query.trim().toLowerCase();
        return this.tags.filter((tag) => (this.showArchived || !tag.isArchived) && tag.name.toLowerCase().includes(term));
    }

    public canDelete(tag: TagUsageDTO): boolean {
        return tag.itemCount === 0 && tag.transferCount === 0;
    }

    public open(tag?: TagUsageDTO, confirmDelete = false): void {
        if (this.busy || (confirmDelete && (!tag || !this.canDelete(tag)))) return;
        this.message = '';
        this.selected = tag;
        this.name = tag?.name ?? '';
        this.color = tag?.color ?? null;
        this.confirming = confirmDelete;
        this.error = '';
        this.editor.nativeElement.showModal();
    }

    public async save(): Promise<void> {
        const name = this.name.trim();
        if (this.busy || this.confirming || !name || name.length > 64) return;
        this.busy = true;
        this.error = '';
        try {
            const result = await this.data.saveTag({ id: this.selected?.id, name, color: this.color });
            if (result.error || !result.insertedId) throw new Error('Tag not saved');
            const saved = {
                id: result.insertedId,
                name,
                color: this.color,
                itemCount: this.selected?.itemCount ?? 0,
                transferCount: this.selected?.transferCount ?? 0,
                isArchived: this.selected?.isArchived ?? false,
            };
            this.tags = [...this.tags.filter((tag) => tag.id !== saved.id), saved].sort((a, b) => a.name.localeCompare(b.name));
            if (!name.toLowerCase().includes(this.query.trim().toLowerCase())) this.query = '';
            this.editor.nativeElement.close();
        } catch (error) {
            this.error = (error as { status?: number })?.status === 409 ? 'A tag with this name already exists.' : 'Could not save this tag. Try again.';
        } finally {
            this.busy = false;
        }
    }

    public async toggleArchive(tag: TagUsageDTO): Promise<void> {
        if (this.busy) return;
        this.busy = true;
        this.message = '';
        try {
            const result = await this.data.setTagArchived(tag.id, !tag.isArchived);
            if (result.error) throw new Error('Tag not updated');
            tag.isArchived = !tag.isArchived;
            this.message = tag.isArchived ? `Archived ${tag.name}. Existing assignments are unchanged.` : `Restored ${tag.name}.`;
        } catch {
            this.message = 'Could not update this tag. Try again.';
        } finally {
            this.busy = false;
        }
    }

    public async remove(): Promise<void> {
        if (this.busy || !this.confirming || !this.selected || !this.canDelete(this.selected)) return;
        const id = this.selected.id;
        this.busy = true;
        this.error = '';
        try {
            const result = await this.data.deleteTag(id);
            if (result.error) throw new Error('Tag not deleted');
            this.tags = this.tags.filter((tag) => tag.id !== id);
            this.editor.nativeElement.close();
        } catch (error) {
            const status = (error as { status?: number })?.status;
            if (status === 409 || status === 404) {
                this.editor.nativeElement.close();
                this.message = status === 409 ? 'This tag is now in use and cannot be deleted.' : 'This tag no longer exists.';
                await this.load();
            } else {
                this.error = 'Could not delete this tag. Try again.';
            }
        } finally {
            this.busy = false;
        }
    }
}
