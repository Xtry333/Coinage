import { ChangeDetectionStrategy, Component, ElementRef, OnInit, ViewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { lastValueFrom } from 'rxjs';

import { ContractorUsageDTO } from '@app/interfaces';

import { ButtonComponent } from '../../core/button/button.component';
import { CoinageDataService } from '../../services/coinage.data-service';

@Component({
    selector: 'app-contractors',
    imports: [FormsModule, ButtonComponent],
    templateUrl: './contractors.component.html',
    styleUrl: './contractors.component.scss',
    changeDetection: ChangeDetectionStrategy.Eager,
})
export class ContractorsComponent implements OnInit {
    @ViewChild('confirmation') private confirmation!: ElementRef<HTMLDialogElement>;

    public contractors: ContractorUsageDTO[] = [];
    public query = '';
    public showArchived = false;
    public loading = true;
    public loadFailed = false;
    public busy = false;
    public pending?: ContractorUsageDTO;
    public error = '';
    public message = '';

    public constructor(private readonly data: CoinageDataService) {}

    public ngOnInit(): void {
        void this.load();
    }

    public async load(): Promise<void> {
        this.loading = true;
        this.loadFailed = false;
        try {
            this.contractors = await lastValueFrom(this.data.getContractorUsage());
        } catch {
            this.loadFailed = true;
        } finally {
            this.loading = false;
        }
    }

    public get matches(): ContractorUsageDTO[] {
        const term = this.query.trim().toLowerCase();
        return this.contractors.filter((row) => (this.showArchived || !row.isArchived) && row.name.toLowerCase().includes(term));
    }

    public requestDelete(row: ContractorUsageDTO): void {
        if (row.transferCount !== 0 || this.busy) return;
        this.pending = row;
        this.message = '';
        this.error = '';
        this.confirmation.nativeElement.showModal();
    }

    public async confirmDelete(): Promise<void> {
        const row = this.pending;
        if (!row || row.transferCount !== 0 || this.busy) return;
        this.busy = true;
        this.error = '';
        try {
            const result = await this.data.deleteContractor(row.id);
            if (result.error) throw new Error('Delete failed');
            this.contractors = this.contractors.filter((item) => item.id !== row.id);
            this.message = `Deleted ${row.name}.`;
        } catch (error) {
            const status = (error as { status?: number })?.status;
            if (status !== 409 && status !== 404) {
                this.error = 'Could not delete the contractor. Please try again.';
                return;
            }
            this.message = status === 409 ? `${row.name} is in use and cannot be deleted.` : 'This contractor no longer exists.';
            await this.load();
        } finally {
            this.busy = false;
        }
        this.confirmation.nativeElement.close();
        this.pending = undefined;
    }

    public async toggleArchive(row: ContractorUsageDTO): Promise<void> {
        if (this.busy || row.transferCount === 0) return;
        this.busy = true;
        this.message = '';
        try {
            const result = await this.data.postCreateContractor({ id: row.id, name: row.name, isArchived: !row.isArchived });
            if (result.error || !result.insertedId) throw new Error('Archive change failed');
            row.isArchived = !row.isArchived;
            this.message = row.isArchived ? `Archived ${row.name}. Show archived contractors to restore it.` : `Restored ${row.name}.`;
        } catch {
            this.message = 'Could not update the contractor. Please try again.';
        } finally {
            this.busy = false;
        }
    }
}
