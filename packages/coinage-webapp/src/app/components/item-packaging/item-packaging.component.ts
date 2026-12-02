import { ChangeDetectionStrategy, Component, EventEmitter, Input, OnChanges, OnDestroy, Output, ViewChild } from '@angular/core';
import { NgForm } from '@angular/forms';

import {
    calculatePackagingContents,
    getPackagingMeasurements,
    ItemPackagingDTO,
    ItemPackagingInput,
    measurementUnitLabel,
    PACKAGING_MEASUREMENTS,
    PACKAGING_QUANTITY_UNITS,
    PackagingContents,
    packagingLabel,
    PackagingMeasurement,
    PackagingMeasurementKind,
    packagingPerItemLabel,
    TransferWithItemDetailsDTO,
    validatePackagingMeasurements,
} from '@app/interfaces';

import { isValidNumber } from '../../core/directives/number-input.directive';
import { CoinageDataService } from '../../services/coinage.data-service';
import { NotificationService } from '../../services/notification.service';

let nextFormId = 0;
type PackagingDraft = Omit<ItemPackagingInput, 'measurements'> & {
    measurements?: (Omit<PackagingMeasurement, 'value'> & { value: number | null })[];
};

@Component({
    selector: 'app-item-packaging',
    templateUrl: './item-packaging.component.html',
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false,
})
export class ItemPackagingComponent implements OnChanges, OnDestroy {
    @Input() public itemId!: number;
    @Input() public readonly = false;
    @Input() public startAdding = false;
    @Input() public allowPurchases = false;
    @Input() public lastPurchases: Record<number, TransferWithItemDetailsDTO> = {};
    @Output() public purchase = new EventEmitter<number>();
    @Output() public saved = new EventEmitter<ItemPackagingDTO>();
    @Output() public deleted = new EventEmitter<ItemPackagingDTO>();
    @Output() public optionsRefreshed = new EventEmitter<ItemPackagingDTO[]>();

    public variants: ItemPackagingDTO[] = [];
    public loading = true;
    public saving = false;
    public error = '';
    public showArchived = false;
    public draft?: PackagingDraft;
    @ViewChild('packagingForm') private packagingForm?: NgForm;
    public replacedId?: number;
    public correctExistingPackaging = false;
    public measurementToAdd: PackagingMeasurementKind | '' = '';
    public readonly unitLabel = measurementUnitLabel;
    public readonly quantityUnits = PACKAGING_QUANTITY_UNITS;
    public readonly formId = `packaging-form-${nextFormId++}`;
    public readonly label = packagingLabel;
    public readonly perItemLabel = packagingPerItemLabel;
    private generation = 0;
    private context = 0;

    public constructor(
        private readonly data: CoinageDataService,
        private readonly notifications: NotificationService,
    ) {}

    public ngOnChanges(): void {
        this.context++;
        this.draft = undefined;
        this.replacedId = undefined;
        this.correctExistingPackaging = false;
        this.measurementToAdd = '';
        this.variants = [];
        void this.load();
        if (this.startAdding) this.start();
    }

    public ngOnDestroy(): void {
        this.generation++;
        this.context++;
    }

    public async load(notifyOptions = false): Promise<void> {
        const generation = ++this.generation;
        this.loading = true;
        this.error = '';
        try {
            const variants = await this.data.getItemPackaging(this.itemId);
            if (generation !== this.generation) return;
            this.variants = variants;
            if (notifyOptions) this.optionsRefreshed.emit(variants);
        } catch {
            if (generation === this.generation) this.error = 'Could not load packaging. Please retry.';
        } finally {
            if (generation === this.generation) this.loading = false;
        }
    }

    public start(variant?: ItemPackagingDTO, replace = false): void {
        if (this.saving) return;
        this.replacedId = replace ? variant?.id : undefined;
        this.correctExistingPackaging = replace && variant?.isArchived === true;
        this.measurementToAdd = '';
        this.draft = {
            name: variant?.name || '',
            quantityUnit: variant?.quantityUnit ?? null,
            containedPackagingId: variant?.containedPackagingId ?? null,
            containedCount: variant?.containedCount ?? null,
            measurements: variant && !variant.containedPackagingId ? getPackagingMeasurements(variant) : [],
            weight: null,
            weightUnit: null,
            volume: null,
            volumeUnit: null,
            itemCount: null,
            barcode: replace ? (variant?.barcode ?? null) : null,
            isPreferred: replace ? (variant?.isPreferred ?? false) : false,
        };
    }

    public get editingArchived(): boolean {
        return this.variants.some((variant) => variant.id === this.replacedId && variant.isArchived);
    }

    public get containedOptions(): (ItemPackagingDTO & { displayName: string })[] {
        const byId = new Map(this.variants.map((p) => [p.id, p]));
        return this.variants
            .filter((p) => {
                if (p.quantityUnit) return false;
                if (p.isArchived && p.id !== this.draft?.containedPackagingId) return false;
                if ((p.nestingDepth ?? 1) >= 32) return false;
                const seen = new Set<number>();
                let current: ItemPackagingDTO | undefined = p;
                while (current) {
                    if (current.id === this.replacedId || seen.has(current.id)) return false;
                    seen.add(current.id);
                    current = current.containedPackagingId != null ? byId.get(current.containedPackagingId) : undefined;
                }
                return true;
            })
            .map((p) => ({ ...p, displayName: `${packagingLabel(p)}${p.isArchived ? ' (archived version)' : ''}` }));
    }

    public onContainedPackagingChanged(id: number | null): void {
        if (!this.draft) return;
        Object.assign(this.draft, {
            containedPackagingId: id ?? null,
            quantityUnit: null,
            containedCount: id == null ? null : 1,
            measurements: [],
            weight: null,
            weightUnit: null,
            volume: null,
            volumeUnit: null,
            itemCount: null,
        });
    }

    public onQuantityUnitChanged(unit: string | null): void {
        if (!this.draft) return;
        this.draft.quantityUnit = unit;
        if (unit) {
            Object.assign(this.draft, {
                measurements: [],
                weight: null,
                weightUnit: null,
                volume: null,
                volumeUnit: null,
                itemCount: null,
                containedPackagingId: null,
                containedCount: null,
            });
        }
    }

    public get availableMeasurements() {
        return PACKAGING_MEASUREMENTS.filter((definition) => !this.draft?.measurements?.some((measurement) => measurement.kind === definition.kind));
    }

    public addMeasurement(): void {
        if (!this.draft || this.draft.containedPackagingId != null || this.draft.quantityUnit) return;
        const definition = this.availableMeasurements.find((entry) => entry.kind === this.measurementToAdd);
        if (!definition) return;
        this.draft.measurements = [...(this.draft.measurements ?? []), { kind: definition.kind, value: 0, unit: definition.units[0] }];
        this.measurementToAdd = '';
    }

    public removeMeasurement(kind: PackagingMeasurementKind): void {
        if (this.draft) this.draft.measurements = this.draft.measurements?.filter((measurement) => measurement.kind !== kind) ?? [];
    }

    public measurementDefinition(kind: PackagingMeasurementKind) {
        const definition = PACKAGING_MEASUREMENTS.find((entry) => entry.kind === kind);
        if (!definition) throw new Error('Unsupported measurement kind.');
        return definition;
    }

    public get calculatedContents(): PackagingContents | undefined {
        const draft = this.validatedDraft;
        if (!draft) return undefined;
        try {
            return calculatePackagingContents(draft, new Map(this.variants.map((p) => [p.id, p])));
        } catch {
            return undefined;
        }
    }

    public get draftSummary(): string {
        const draft = this.validatedDraft;
        if (!draft || !this.calculatedContents) return '';
        const contained = this.variants.find((p) => p.id === this.draft?.containedPackagingId);
        return packagingLabel({ ...draft, ...this.calculatedContents, containedPackagingName: contained?.name });
    }

    public get draftPerItem(): string {
        const draft = this.validatedDraft;
        return draft && this.calculatedContents ? packagingPerItemLabel({ ...draft, ...this.calculatedContents }) : '';
    }

    private get validatedDraft(): ItemPackagingInput | undefined {
        const draft = this.draft;
        if (!draft) return undefined;
        if (draft.containedCount != null && !isValidNumber(draft.containedCount, 0, 1, 2147483647)) return undefined;
        const measurements: PackagingMeasurement[] = [];
        for (const measurement of draft.measurements ?? []) {
            const { value, kind } = measurement;
            if (!isValidNumber(value, kind === 'count' ? 0 : 6, 0, kind === 'count' ? 2147483647 : Infinity) || value === 0) return undefined;
            measurements.push({ ...measurement, value });
        }
        return { ...draft, measurements };
    }

    public get valid(): boolean {
        const p = this.validatedDraft;
        if (!p) return false;
        if (!p.name?.trim() || p.name.trim().length > 64 || (p.barcode?.length ?? 0) > 64) return false;
        const previous = this.variants.find((variant) => variant.id === this.replacedId);
        if (this.correctExistingPackaging && (previous?.quantityUnit ?? null) !== (p.quantityUnit ?? null)) return false;
        if (p.quantityUnit) {
            return (
                (this.quantityUnits as readonly string[]).includes(p.quantityUnit) &&
                (p.measurements?.length ?? 0) === 0 &&
                p.containedPackagingId == null &&
                p.containedCount == null
            );
        }
        try {
            validatePackagingMeasurements(p.measurements ?? []);
        } catch {
            return false;
        }
        if (p.containedPackagingId != null) {
            return (
                this.containedOptions.some((child) => child.id === p.containedPackagingId) &&
                this.calculatedContents != null &&
                (p.measurements?.length ?? 0) === 0
            );
        }
        if (p.containedCount != null) return false;
        return true;
    }

    public async save(): Promise<void> {
        const draft = this.validatedDraft;
        if (this.saving || this.loading || this.error || this.packagingForm?.invalid || !this.valid || !draft) return;
        if (this.correctExistingPackaging && !this.replacedId) return;
        const context = this.context;
        const correcting = this.correctExistingPackaging;
        this.saving = true;
        try {
            const saved = await this.data.saveItemPackaging(
                this.itemId,
                { ...draft, ...(correcting ? { correctExistingPackaging: true, acknowledgeHistoricalImpact: true } : {}) },
                this.replacedId,
            );
            if (context !== this.context) return;
            this.draft = undefined;
            this.replacedId = undefined;
            this.correctExistingPackaging = false;
            await this.load();
            if (context !== this.context) return;
            this.notifications.push({
                title: 'Packaging Saved',
                message: correcting
                    ? 'Existing purchases and containing packages now use the corrected packaging.'
                    : 'Existing purchases retain their original sizes.',
            });
            this.saved.emit(saved);
        } catch {
            if (context === this.context) this.notifications.error('Could not save packaging. Please try again.');
        } finally {
            this.saving = false;
        }
    }

    public async setState(variant: ItemPackagingDTO, action: 'prefer' | 'archive' | 'unarchive'): Promise<void> {
        if (this.readonly || this.saving || this.loading || this.error || variant.itemId !== this.itemId) return;
        const context = this.context;
        this.saving = true;
        try {
            await this.data.setItemPackagingState(this.itemId, variant.id, action);
            if (context !== this.context) return;
            await this.load(action === 'unarchive');
        } catch {
            if (context === this.context) this.notifications.error('Could not update packaging.');
        } finally {
            this.saving = false;
        }
    }

    public async deleteVariant(variant: ItemPackagingDTO): Promise<void> {
        if (this.readonly || this.saving || this.loading || this.error || variant.itemId !== this.itemId || variant.canDelete !== true) return;
        if (!confirm(`Delete packaging "${packagingLabel(variant)}"? This cannot be undone.`)) return;
        const context = this.context;
        this.saving = true;
        try {
            const result = await this.data.deleteItemPackaging(this.itemId, variant.id);
            if (result.error) throw new Error(result.error);
            if (context !== this.context) return;
            if (this.replacedId === variant.id) {
                this.draft = undefined;
                this.replacedId = undefined;
                this.correctExistingPackaging = false;
                this.measurementToAdd = '';
            } else if (this.draft?.containedPackagingId === variant.id) {
                this.onContainedPackagingChanged(null);
            }
            await this.load();
            if (context !== this.context) return;
            this.notifications.push({ title: 'Packaging Deleted', message: packagingLabel(variant) });
            this.deleted.emit(variant);
        } catch {
            if (context !== this.context) return;
            this.notifications.error('Could not delete packaging. It may now be in use.');
            await this.load();
        } finally {
            this.saving = false;
        }
    }

    public onEnter(event: Event): void {
        if (!(event.target instanceof HTMLInputElement)) return;
        event.preventDefault();
        event.stopPropagation();
        void this.save();
    }
}
