import { ChangeDetectionStrategy, Component, EventEmitter, Input, OnChanges, OnDestroy, Output, SimpleChanges, ViewChild } from '@angular/core';
import { NgSelectComponent } from '@ng-select/ng-select';

import { convertPackagingPurchase, ItemPackagingDTO, packagingLabel, PackagingPurchase, packagingQuantityConversion } from '@app/interfaces';

import { CoinageDataService } from '../../services/coinage.data-service';

@Component({
    selector: 'app-packaging-selector',
    templateUrl: './packaging-selector.component.html',
    host: { class: 'block min-w-0' },
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false,
})
export class PackagingSelectorComponent implements OnChanges, OnDestroy {
    @Input() public itemId?: number;
    @Input() public packagingId?: number | null;
    @Input() public autoSelectPreferred = false;
    /** Receipt quantity basis: only compatible variable packages may be offered. */
    @Input() public quantityUnit?: string | null;
    /** Used to reject lossy conversions before changing the displayed selection. */
    @Input() public purchase?: PackagingPurchase;
    @Output() public packagingChange = new EventEmitter<ItemPackagingDTO | null>();
    @ViewChild(NgSelectComponent) private selectControl?: NgSelectComponent;
    public variants: (ItemPackagingDTO & { displayName: string })[] = [];
    public loading = false;
    public error = '';
    public selectionError = '';
    public adding = false;
    private generation = 0;
    private deletedSelectionId?: number;

    public constructor(private readonly data: CoinageDataService) {}

    public ngOnChanges(changes: SimpleChanges): void {
        // Editing a quantity/rate should neither reload options nor close the editor.
        const contextChanged = ['itemId', 'quantityUnit', 'autoSelectPreferred'].some((key) => changes[key]);
        const selectionChange = changes['packagingId'];
        if (!contextChanged && !selectionChange) return;
        const reflectsDeletedSelection =
            !contextChanged &&
            this.deletedSelectionId !== undefined &&
            selectionChange?.previousValue === this.deletedSelectionId &&
            selectionChange?.currentValue === null;
        this.deletedSelectionId = undefined;
        // The deleted option is already removed; reloading would destroy the editor's draft.
        if (reflectsDeletedSelection) return;
        this.adding = false;
        this.selectionError = '';
        void this.load();
    }

    public ngOnDestroy(): void {
        this.generation++;
    }

    public async load(): Promise<void> {
        const generation = ++this.generation;
        this.variants = [];
        this.error = '';
        this.loading = false;
        if (!this.itemId) return;
        this.loading = true;
        try {
            const variants = await this.data.getItemPackaging(this.itemId);
            if (generation !== this.generation) return;
            this.variants = variants
                .filter((p) => !p.isArchived || p.id === this.packagingId)
                .filter((p) => this.isCompatible(p))
                .map((p) => ({ ...p, displayName: `${packagingLabel(p)}${p.isArchived ? ' (archived)' : p.isPreferred ? ' (preferred)' : ''}` }));
            if (this.packagingId === undefined) {
                const selected = this.autoSelectPreferred ? this.variants.find((p) => p.isPreferred) : undefined;
                if (selected) this.select(selected.id);
            }
        } catch {
            if (generation === this.generation) this.error = 'Could not load packaging.';
        } finally {
            if (generation === this.generation) this.loading = false;
        }
    }

    public select(id: number | null | undefined): void {
        const packaging = id == null ? null : this.variants.find((p) => p.id === id);
        if (packaging === undefined || !this.canSelect(packaging)) return;
        this.packagingId = packaging?.id ?? null;
        this.packagingChange.emit(packaging);
    }

    public onCreated(packaging: ItemPackagingDTO): void {
        if (packaging.itemId !== this.itemId) return;
        if (!this.canSelect(packaging)) return;
        this.packagingId = packaging.id;
        this.packagingChange.emit(packaging);
        this.adding = false;
        void this.load();
    }

    public onDeleted(packaging: ItemPackagingDTO): void {
        if (packaging.itemId !== this.itemId) return;
        this.variants = this.variants.filter((variant) => variant.id !== packaging.id);
        if (this.packagingId === packaging.id) {
            this.deletedSelectionId = packaging.id;
            this.select(null);
        }
    }

    private isCompatible(packaging: ItemPackagingDTO): boolean {
        return !this.quantityUnit || (!!packaging.quantityUnit && packagingQuantityConversion(this.quantityUnit, packaging.quantityUnit) != null);
    }

    private canSelect(packaging: ItemPackagingDTO | null): boolean {
        this.selectionError = '';
        if (packaging && !this.isCompatible(packaging)) {
            this.selectionError = 'Select variable-quantity packaging with a compatible quantity unit.';
        } else if (
            packaging?.quantityUnit &&
            this.purchase?.quantityUnit &&
            packaging.quantityUnit !== this.purchase.quantityUnit &&
            packagingQuantityConversion(this.purchase.quantityUnit, packaging.quantityUnit) != null &&
            !convertPackagingPurchase(this.purchase, packaging.quantityUnit)
        ) {
            this.selectionError = 'Cannot convert this rate with six-decimal precision without changing the rate or total. Keep the current unit.';
        }
        if (!this.selectionError) return true;
        // ng-select has already updated its internal value for a user selection.
        this.selectControl?.writeValue(this.packagingId ?? null);
        return false;
    }
}
