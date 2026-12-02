import { ChangeDetectionStrategy, Component, EventEmitter, Input, Output } from '@angular/core';
import { faReceipt, IconDefinition } from '@fortawesome/free-solid-svg-icons';

import {
    formatPackagingMeasurement,
    ItemDetailsDTO,
    measurementUnitLabel,
    packagingQuantityLabel,
    packagingQuantitySummary,
    purchaseStandardRates,
    roundMoney,
    TransferWithItemDetailsDTO,
} from '@app/interfaces';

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
    public readonly unitLabel = measurementUnitLabel;

    public receiptIcon: IconDefinition = faReceipt;

    public outcomesSum = 0;
    public outcomesCount = 0;
    public incomesSum = 0;
    public incomesCount = 0;

    @Input() public header?: string;
    @Input() public transfersWithItem: TransferWithItemDetailsDTO[] = [];
    @Input() public item?: ItemDetailsDTO;
    @Input() public allowRepeat = false;
    @Output() public repeatPurchase = new EventEmitter<number>();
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
        if (item.packagingName) parts.push(item.packagingName);
        return parts.join('|');
    }

    public formatPackaging(details: TransferWithItemDetailsDTO): string {
        return (
            [
                details.packagingName,
                details.packagingQuantityUnit ? packagingQuantityLabel(details.packagingQuantityUnit) : null,
                ...(details.packagingMeasurements ?? []).map(formatPackagingMeasurement),
            ]
                .filter(Boolean)
                .join(' · ') || TransferItemsTableComponent.EMPTY_DESCRIPTION
        );
    }

    public getStandardPrice(details: TransferWithItemDetailsDTO): string {
        const currency = details.currencySymbol && details.currencySymbol !== 'PLN' ? details.currencySymbol : 'zł';
        return (
            purchaseStandardRates(details.unitPrice, { quantityUnit: details.packagingQuantityUnit, measurements: details.packagingMeasurements })
                .map((rate) => `${rate.value.toFixed(3)} ${currency}/${rate.unit === 'l' ? 'L' : measurementUnitLabel(rate.unit)}`)
                .join(' · ') || '—'
        );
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

    public get quantitySummary(): string {
        return packagingQuantitySummary(this.transfersWithItem.map((line) => ({ quantity: line.quantity, quantityUnit: line.packagingQuantityUnit })));
    }

    public get averageQuantity(): string {
        const units = new Set(this.transfersWithItem.map((line) => line.packagingQuantityUnit ?? ''));
        if (units.size !== 1 || !this.totalItems) return '—';
        const unit = this.transfersWithItem[0].packagingQuantityUnit;
        return `${(this.totalQuantity / this.totalItems).toFixed(3)}${unit ? ` ${measurementUnitLabel(unit)}` : ''}/T`;
    }

    public get totalItems(): number {
        return this.transfersWithItem.length;
    }

    public get totalsByCurrency(): [string, number][] {
        const totals = new Map<string, number>();
        for (const line of this.transfersWithItem) {
            const currency = line.currencySymbol ?? 'PLN';
            const net = roundMoney((line.totalPrice ?? roundMoney(line.quantity * line.unitPrice)) - (line.setDiscount ?? 0));
            totals.set(currency, roundMoney((totals.get(currency) ?? 0) + net));
        }
        return [...totals];
    }
}
