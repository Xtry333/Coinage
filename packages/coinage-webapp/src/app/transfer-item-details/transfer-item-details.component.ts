import { ChangeDetectionStrategy, Component, OnDestroy, OnInit } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import * as Rx from 'rxjs';

import { formatPackagingMeasurement, ItemDetailsDTO, packagingQuantityLabel, TransferWithItemDetailsDTO } from '@app/interfaces';

import { CoinageRoutes } from '../app-routing/app-routes';
import { NavigatorService } from '../app-routing/navigator.service';
import { QuickAddTransferContext } from '../create-edit-transfer/quick-add-transfer/quick-add-transfer.component';
import { CoinageDataService } from '../services/coinage.data-service';
import { NotificationService } from '../services/notification.service';

@Component({
    selector: 'app-transfer-item-details',
    templateUrl: './transfer-item-details.component.html',
    styleUrls: ['./transfer-item-details.component.scss'],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false,
})
export class TransferItemDetailsComponent implements OnInit, OnDestroy {
    public showPage = false;

    public item!: ItemDetailsDTO;
    public quickAdd?: QuickAddTransferContext;
    public lastPurchases: Record<number, TransferWithItemDetailsDTO> = {};
    public CoinageRoutes = CoinageRoutes;
    public readonly measurementLabel = formatPackagingMeasurement;
    public readonly quantityLabel = packagingQuantityLabel;

    public routeSubscription!: Rx.Subscription;
    private loadVersion = 0;

    public constructor(
        private readonly route: ActivatedRoute,
        private readonly navigator: NavigatorService,
        private readonly coinageData: CoinageDataService,
        private readonly notificationService: NotificationService,
    ) {}

    public ngOnInit(): void {
        this.routeSubscription = this.route.paramMap.subscribe((params) => {
            this.showPage = false;
            this.quickAdd = undefined;
            const itemId = parseInt(params.get('id') ?? '');
            if (itemId) {
                this.loadItemDetails(itemId);
            } else {
                this.navigator.goToNotFoundPage();
            }
        });
    }

    public ngOnDestroy(): void {
        this.loadVersion++;
        this.routeSubscription.unsubscribe();
    }

    public openQuickAdd(packagingId?: number, sourceTransferItemId?: number): void {
        if (!this.item.isArchived) this.quickAdd = { itemId: this.item.id, packagingId, sourceTransferItemId };
    }

    public refreshAfterPurchase(): void {
        this.quickAdd = undefined;
        void this.loadItemDetails(this.item.id, true);
    }

    private async loadItemDetails(id: number, refresh = false): Promise<void> {
        const version = ++this.loadVersion;
        try {
            const item = await this.coinageData.getItemDetails(id);
            if (version !== this.loadVersion) return;
            this.item = item;
            this.lastPurchases = {};
            for (const line of item.transfersWithItems) {
                if (line.isPurchase && line.currencySymbol && line.packagingId != null) this.lastPurchases[line.packagingId] ??= line;
            }
            this.showPage = true;
        } catch {
            if (version !== this.loadVersion) return;
            this.notificationService.push({ title: 'Error', message: refresh ? 'Could not refresh item history' : 'Item not found' });
            if (!refresh) this.navigator.goTo(CoinageRoutes.DashboardPage.getUrl({}));
        }
    }
}
