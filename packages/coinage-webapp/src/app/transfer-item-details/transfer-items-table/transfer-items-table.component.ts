import { ChangeDetectionStrategy, Component, Input } from '@angular/core';
import { faReceipt, IconDefinition } from '@fortawesome/free-solid-svg-icons';

import { toKg, toLiters, Unit } from '@app/common-units';
import { formatPackagingMeasurement, ItemDetailsDTO, measurementUnitLabel, packagingStandardRates, TransferWithItemDetailsDTO } from '@app/interfaces';

import { CoinageRoutes } from '../../app-routing/app-routes';
import { CoinageStorageService } from '../../core/services/storage-service/coinage-storage.service';
import { CoinageDataService } from '../../services/coinage.data-service';

export enum TableColumn {
    Transfer = 'Transfer',
    Contractor = 'Contractor',
    UnitPrice = 'Unit Price',
    StandardPrice = 'StandardPrice',
    Quantity = 'Quantity',
    Account = 'Account',
    Date = 'Date',
}

@Component({
    selector: 'app-transfer-items-table',
    templateUrl: './transfer-items-table.component.html',
    styleUrls: ['./transfer-items-table.component.scss'],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false,
})
export class TransferItemsTableComponent {
    public static readonly EMPTY_CONTRACTOR = '−';
    public static readonly EMPTY_DESCRIPTION = '−';

    public readonly EMPTY_CONTRACTOR = TransferItemsTableComponent.EMPTY_CONTRACTOR;
    public readonly TableColumn = TableColumn;
    public readonly CoinageRoutes = CoinageRoutes;

    public receiptIcon: IconDefinition = faReceipt;

    public outcomesSum = 0;
    public outcomesCount = 0;
    public incomesSum = 0;
    public incomesCount = 0;

    @Input() public header?: string;
    @Input() public transfersWithItem: TransferWithItemDetailsDTO[] = [];
    @Input() public item?: ItemDetailsDTO;
    @Input() public showFilters?: boolean = false;
    @Input() public showSummary?: boolean = true;
    @Input() public showReceiptIcon?: boolean = true;
    @Input() public showTodayMarker?: boolean = true;
    @Input() public filterCachePath?: string;
    @Input() public lastPageNumber?: number;

    public constructor(
        private readonly dataService: CoinageDataService,
        private readonly localStorage: CoinageStorageService,
    ) {}

    public transferWithItemIdTracker(index: number, item: TransferWithItemDetailsDTO): string {
        if (item.transferItemId) return item.transferItemId.toString();
        const parts = [item.transferId?.toString() ?? '', item.unitPrice?.toString() ?? '', index.toString()];
        if (item.containerName) parts.push(item.containerName ?? '');
        return parts.join('|');
    }

    public formatContainer(details: TransferWithItemDetailsDTO): string {
        if (details.packagingMeasurements !== undefined) {
            return (
                [details.containerName, ...details.packagingMeasurements.map(formatPackagingMeasurement)].filter(Boolean).join(' · ') ||
                TransferItemsTableComponent.EMPTY_DESCRIPTION
            );
        }
        const name = details.containerName ?? null;
        const weight = details.containerWeight ?? null;
        const weightUnit = details.containerWeightUnit ?? null;
        const volume = details.containerVolume ?? null;
        const volumeUnit = details.containerVolumeUnit ?? null;
        const itemCount = details.containerItemCount ?? null;

        if (!name && !weight && !volume) return TransferItemsTableComponent.EMPTY_DESCRIPTION;

        const pieces: string[] = [];
        if (name) pieces.push(name);
        if (weight) pieces.push(`${weight}${weightUnit ? ' ' + weightUnit : ''}`);
        if (volume) pieces.push(`${volume}${volumeUnit ? ' ' + volumeUnit : ''}`);
        if (itemCount) {
            const perItemStr = this.formatPerItemWeight(weight, weightUnit, itemCount);
            pieces.push(`${itemCount}× items${perItemStr ? ` (${perItemStr})` : ''}`);
        }

        return pieces.join(' · ');
    }

    public formatPerItemWeight(weight: number | null, weightUnit: string | null, itemCount: number): string | null {
        if (!weight || !itemCount || itemCount <= 0) return null;
        const perItem = weight / itemCount;
        // Choose a sensible unit: if result >= 1 kg keep kg, otherwise show grams
        if (weightUnit === Unit.KG) {
            if (perItem >= 1) return `${perItem.toFixed(3)} kg`;
            return `${(perItem * 1000).toFixed(0)} g`;
        }
        if (weightUnit === Unit.G) {
            if (perItem >= 1000) return `${(perItem / 1000).toFixed(3)} kg`;
            return `${perItem.toFixed(0)} g`;
        }
        return `${perItem.toFixed(3)} ${weightUnit ?? ''}`.trim();
    }

    public getStandardPrice(details: TransferWithItemDetailsDTO): string {
        if (details.packagingMeasurements !== undefined) {
            return (
                packagingStandardRates(details.unitPrice, details.packagingMeasurements)
                    .map((rate) => `${rate.value.toFixed(3)} zł/${rate.unit === 'l' ? 'L' : measurementUnitLabel(rate.unit)}`)
                    .join(' · ') || '—'
            );
        }
        // Compute standardized prices per L and per KG where possible using shared Unit enum.
        let volumeSize = details.containerVolume ?? null;
        let volumeUnit: Unit | null = details.containerVolumeUnit ?? null;
        let weightSize = details.containerWeight ?? null;
        let weightUnit: Unit | null = details.containerWeightUnit ?? null;

        // Only older responses without packaging information may use the legacy size.
        // Explicitly loose purchases and variants with unknown contents must stay unknown.
        if (details.packagingId === undefined && !volumeSize && !weightSize && this.item?.container) {
            const u = this.item.container.unit ?? null;
            const s = this.item.container.size ?? null;
            if (s && u) {
                if (u === Unit.ML || u === Unit.L || u === Unit.CL) {
                    volumeSize = s;
                    volumeUnit = u;
                } else if (u === Unit.G || u === Unit.KG) {
                    weightSize = s;
                    weightUnit = u;
                }
            }
        }

        const parts: string[] = [];

        if (volumeSize && volumeUnit) {
            const liters = toLiters(volumeSize, volumeUnit);
            if (liters && liters > 0) parts.push(`${(details.unitPrice / liters).toFixed(3)} zł/L`);
        }

        if (weightSize && weightUnit) {
            const kgs = toKg(weightSize, weightUnit);
            if (kgs && kgs > 0) parts.push(`${(details.unitPrice / kgs).toFixed(3)} zł/kg`);
        }

        if (parts.length > 0) return parts.join(' · ');
        if (details.packagingId !== undefined) return '—';

        // fallback to raw container unit if nothing else
        const fallbackUnit = this.item?.container?.unit ?? details.containerVolumeUnit ?? details.containerWeightUnit ?? null;
        const fallbackSize = this.item?.container?.size ?? details.containerVolume ?? details.containerWeight ?? 1;
        const eff = fallbackSize && fallbackSize > 0 ? fallbackSize : 1;
        const fallbackLabel = fallbackUnit ? fallbackUnit : '';
        return `${(details.unitPrice / eff).toFixed(3)} zł/${fallbackLabel}`;
    }

    public get isHeaderDisplayed(): boolean {
        return this.header !== undefined;
    }

    public get hasAnyRows(): boolean {
        return this.transfersWithItem.length > 0;
    }

    public get totalQuantity(): number {
        return this.transfersWithItem.reduce((acc, transferItem) => (acc += transferItem.quantity), 0);
    }

    public get totalItems(): number {
        return this.transfersWithItem.length;
    }

    public get totalPrice(): number {
        return this.transfersWithItem.reduce(
            (acc, transferItem) => acc + (transferItem.totalPrice ?? transferItem.quantity * transferItem.unitPrice) - (transferItem.setDiscount ?? 0),
            0,
        );
    }
}
