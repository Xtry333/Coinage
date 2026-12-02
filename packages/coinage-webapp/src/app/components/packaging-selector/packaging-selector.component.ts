import { ChangeDetectionStrategy, Component, EventEmitter, Input, OnChanges, OnDestroy, Output, SimpleChanges, ViewChild } from '@angular/core';
import { NgSelectComponent } from '@ng-select/ng-select';

import { convertPackagingPurchase, ItemPackagingDTO, packagingLabel, PackagingPurchase, packagingQuantityConversion } from '@app/interfaces';

import { isValidNumber } from '../../core/directives/number-input.directive';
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
    @Input() public allowArchivedSelection = true;
    /** Receipt quantity basis: only compatible variable packages may be offered. */
    @Input() public quantityUnit?: string | null;
    /** Used to reject lossy conversions before changing the displayed selection. */
    @Input() public purchase?: PackagingPurchase;
    @Output() public packagingChange = new EventEmitter<ItemPackagingDTO | null>();
    @Output() public variantsLoaded = new EventEmitter<ItemPackagingDTO[]>();
    @ViewChild(NgSelectComponent) private selectControl?: NgSelectComponent;
    public variants: (ItemPackagingDTO & { displayName: string })[] = [];
    public loading = false;
    public error = '';
    public selectionError = '';
    public adding = false;
    private generation = 0;
    private emittedSelection?: { id: number | null };

    public constructor(private readonly data: CoinageDataService) {}

    public ngOnChanges(changes: SimpleChanges): void {
        // Editing a quantity/rate should neither reload options nor close the editor.
        const contextChanged = ['itemId', 'quantityUnit', 'autoSelectPreferred', 'allowArchivedSelection'].some((key) => changes[key]);
        const selectionChange = changes['packagingId'];
        if (!contextChanged && !selectionChange) return;
        const reflectsSelection = !contextChanged && this.emittedSelection && selectionChange?.currentValue === this.emittedSelection.id;
        this.emittedSelection = undefined;
        if (reflectsSelection) return;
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
            this.variants = this.packagingOptions(variants);
            if (this.packagingId === undefined) {
                const selected = this.autoSelectPreferred ? this.variants.find((p) => p.isPreferred) : undefined;
                if (selected) this.select(selected.id);
            }
            this.variantsLoaded.emit(this.variants);
        } catch {
            if (generation === this.generation) this.error = 'Could not load packaging.';
        } finally {
            if (generation === this.generation) this.loading = false;
        }
    }

    public onEditorOptionsRefreshed(variants: ItemPackagingDTO[]): void {
        this.variants = this.packagingOptions(variants);
        this.variantsLoaded.emit(this.variants);
    }

    public select(id: number | null | undefined): void {
        const packaging = id == null ? null : this.variants.find((p) => p.id === id);
        if (packaging === undefined || !this.canSelect(packaging)) return;
        this.packagingId = packaging?.id ?? null;
        this.variants = this.variants.filter((variant) => !variant.isArchived || variant.id === this.packagingId);
        this.emittedSelection = { id: this.packagingId };
        this.packagingChange.emit(packaging);
    }

    public onCreated(packaging: ItemPackagingDTO): void {
        if (packaging.itemId !== this.itemId) return;
        if (!this.canSelect(packaging)) return;
        this.packagingId = packaging.id;
        this.emittedSelection = { id: packaging.id };
        this.packagingChange.emit(packaging);
        this.adding = false;
        void this.load();
    }

    public onDeleted(packaging: ItemPackagingDTO): void {
        if (packaging.itemId !== this.itemId) return;
        this.variants = this.variants.filter((variant) => variant.id !== packaging.id);
        if (this.packagingId === packaging.id) this.select(null);
    }

    private packagingOptions(variants: ItemPackagingDTO[]) {
        return variants
            .filter((p) => !p.isArchived || (this.allowArchivedSelection && p.id === this.packagingId))
            .filter((p) => this.isCompatible(p))
            .map((p) => ({ ...p, displayName: `${packagingLabel(p)}${p.isArchived ? ' (archived)' : p.isPreferred ? ' (preferred)' : ''}` }));
    }

    private isCompatible(packaging: ItemPackagingDTO): boolean {
        return !this.quantityUnit || (!!packaging.quantityUnit && packagingQuantityConversion(this.quantityUnit, packaging.quantityUnit) != null);
    }

    private canSelect(packaging: ItemPackagingDTO | null): boolean {
        this.selectionError = '';
        if (packaging?.isArchived && (!this.allowArchivedSelection || packaging.id !== this.packagingId)) {
            this.selectionError = 'Select active packaging or explicitly choose no packaging.';
        } else if (packaging && !this.isCompatible(packaging)) {
            this.selectionError = 'Select variable-quantity packaging with a compatible quantity unit.';
        } else if (
            packaging?.quantityUnit &&
            this.purchase?.quantityUnit &&
            packaging.quantityUnit !== this.purchase.quantityUnit &&
            packagingQuantityConversion(this.purchase.quantityUnit, packaging.quantityUnit) != null
        ) {
            const converted = convertPackagingPurchase(this.purchase, packaging.quantityUnit);
            if (!converted || !isValidNumber(converted.quantity, 6, 0)) {
                this.selectionError = 'Cannot convert this purchase with six-decimal precision without changing the quantity, rate or total.';
            }
        }
        if (!this.selectionError) return true;
        // ng-select has already updated its internal value for a user selection.
        this.selectControl?.writeValue(this.packagingId ?? null);
        return false;
    }
}
