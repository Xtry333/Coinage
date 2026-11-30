import { ChangeDetectionStrategy, Component, Input, OnChanges } from '@angular/core';

import { ContainerDTO, TransferItemDTO, packagingLabel } from '@app/interfaces';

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
        this.containerId = transferItem.containerId;
        this.packagingId = transferItem.packagingId;
        this.packaging = transferItem.packaging;
        this.transferItemId = transferItem.transferItemId;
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

    @Input() public items: TransferItemDTO[] = [];
    @Input() public containers: ContainerDTO[] = [];

    public tableItems: UiTransferItemDTO[] = [];
    public totalSum = 0;
    public totalAmount = 0;

    public ngOnChanges(): void {
        this.tableItems = this.items.map((item) => new UiTransferItemDTO(item));
        this.totalSum = this.items.reduce((sum, item) => sum + item.totalPrice - item.setDiscount, 0);
        this.totalAmount = this.items.reduce((sum, item) => sum + item.amount, 0);
    }

    public idTracker(index: number, item: TransferItemDTO): string {
        return item.transferItemId?.toString() ?? `${item.id}:${item.packagingId ?? item.containerId ?? 'loose'}:${index}`;
    }

    public getItemLink(item: TransferItemDTO) {
        return CoinageRoutes.TransferItemDetailsPage.getUrl({ id: item.id });
    }

    public get noRowsFound(): boolean {
        return this.tableItems.length === 0;
    }

    public getContainerDetails(containerId: number | null | undefined): string {
        if (!containerId) return '';

        const container = this.containers.find((c) => c.id === containerId);
        if (!container) return '';

        const parts: string[] = [];

        if (container.name) {
            parts.push(container.name);
        }

        if (container.weight && container.weightUnit) {
            parts.push(`${container.weight}${container.weightUnit}`);
        }

        if (container.volume && container.volumeUnit) {
            parts.push(`${container.volume}${container.volumeUnit}`);
        }

        return parts.length > 0 ? ` [${parts.join(', ')}]` : '';
    }

    public getPackagingDetails(item: TransferItemDTO): string {
        return item.packaging ? packagingLabel(item.packaging) : this.getContainerDetails(item.containerId);
    }
}
