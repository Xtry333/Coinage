import { ChangeDetectionStrategy, Component, Input, OnChanges } from '@angular/core';

import { TransferItemDTO, measurementUnitLabel, packagingLabel, packagingQuantitySummary } from '@app/interfaces';

import { CoinageRoutes } from '../../app-routing/app-routes';

export class UiTransferItemDTO extends TransferItemDTO {
    public constructor(transferItem: TransferItemDTO) {
        super();

        this.id = transferItem.id;
        this.itemName = transferItem.itemName;
        this.brand = transferItem.brand;
        this.unit = transferItem.unit;
        this.unitPrice = transferItem.unitPrice;
        this.amount = transferItem.amount;
        this.totalPrice = transferItem.totalPrice;
        this.setDiscount = transferItem.setDiscount;
        this.packagingId = transferItem.packagingId;
        this.packaging = transferItem.packaging;
        this.transferItemId = transferItem.transferItemId;
        this.parentTransferItemId = transferItem.parentTransferItemId;
        this.tags = transferItem.tags ?? [];
    }

    public get displayName(): string {
        const brand = this.brand?.trim();
        return brand ? `${brand} ${this.itemName}` : this.itemName;
    }

    public get discountedUnitPrice(): number | null {
        return this.setDiscount > 0 && this.amount > 0 ? (this.totalPrice - this.setDiscount) / this.amount : null;
    }
}

@Component({
    selector: 'app-items-table',
    templateUrl: './items-table.component.html',
    styleUrls: ['./items-table.component.scss'],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false,
})
export class ItemsTableComponent implements OnChanges {
    public readonly CoinageRoutes = CoinageRoutes;
    public readonly unitLabel = measurementUnitLabel;

    @Input() public items: TransferItemDTO[] = [];

    public tableItems: UiTransferItemDTO[] = [];
    public totalSum = 0;
    public totalAmount = 0;

    public ngOnChanges(): void {
        this.tableItems = this.items.map((item) => new UiTransferItemDTO(item));
        this.totalSum = this.items.reduce((sum, item) => sum + item.totalPrice - item.setDiscount, 0);
        this.totalAmount = this.items.reduce((sum, item) => sum + item.amount, 0);
    }

    public idTracker(index: number, item: TransferItemDTO): string {
        return item.transferItemId?.toString() ?? `${item.id}:${item.packagingId ?? 'loose'}:${index}`;
    }

    public getItemLink(item: TransferItemDTO) {
        return CoinageRoutes.TransferItemDetailsPage.getUrl({ id: item.id });
    }

    public get noRowsFound(): boolean {
        return this.tableItems.length === 0;
    }

    public get quantitySummary(): string {
        return packagingQuantitySummary(this.items.map((item) => ({ quantity: item.amount, quantityUnit: item.packaging?.quantityUnit })));
    }

    public getPackagingDetails(item: TransferItemDTO): string {
        return item.packaging ? packagingLabel(item.packaging) : '';
    }
}
