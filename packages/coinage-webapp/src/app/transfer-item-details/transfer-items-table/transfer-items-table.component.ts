import { ChangeDetectionStrategy, Component, Input } from '@angular/core';
import { faReceipt, IconDefinition } from '@fortawesome/free-solid-svg-icons';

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
        return (
            [details.containerName, ...(details.packagingMeasurements ?? []).map(formatPackagingMeasurement)].filter(Boolean).join(' · ') ||
            TransferItemsTableComponent.EMPTY_DESCRIPTION
        );
    }

    public getStandardPrice(details: TransferWithItemDetailsDTO): string {
        return (
            packagingStandardRates(details.unitPrice, details.packagingMeasurements ?? [])
                .map((rate) => `${rate.value.toFixed(3)} zł/${rate.unit === 'l' ? 'L' : measurementUnitLabel(rate.unit)}`)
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
