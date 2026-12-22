import { HTTP_INTERCEPTORS, HttpClientModule } from '@angular/common/http';
import { inject, NgModule, provideEnvironmentInitializer, provideZoneChangeDetection } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { BrowserModule } from '@angular/platform-browser';
import { BrowserAnimationsModule } from '@angular/platform-browser/animations';
import { RouterModule } from '@angular/router';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import { NgSelectModule } from '@ng-select/ng-select';
import { Chart } from 'chart.js';
import zoomPlugin from 'chartjs-plugin-zoom';
import { BaseChartDirective, provideCharts, withDefaultRegisterables } from 'ng2-charts';
import { SocketIoConfig, SocketIoModule } from 'ngx-socket-io';
import type { ManagerOptions, SocketOptions } from 'socket.io-client';

import { AppRoutingModule } from './app-routing/app-routing.module';
import { AppComponent } from './app.component';
import { AuthModule } from './auth/auth.module';
import { CategoryListItemComponent } from './category-manager/category-list-item/category-list-item.component';
import { CategoryManagerComponent } from './category-manager/category-manager.component';
import { CreateEditCategoryComponent } from './category-manager/create-edit-category/create-edit-category.component';
import { CommonComponentsModule } from './components/common-components.module';
import { LinkedItemOptionsComponent } from './components/linked-items/linked-item-options.component';
import { AppInstallService } from './core/app-install.service';
import { CoreModule } from './core/core.module';
import { DialogNgSelectDirective } from './core/directives/dialog-ng-select.directive';
import { NumberInputDirective } from './core/directives/number-input.directive';
import { CreateEditTransferComponent } from './create-edit-transfer/create-edit-transfer.component';
import { ItemShoppingListComponent } from './create-edit-transfer/item-shopping-list/item-shopping-list.component';
import { QuickAddTransferComponent } from './create-edit-transfer/quick-add-transfer/quick-add-transfer.component';
import { ItemizedTransfersModule } from './create-multiple-transfers/itemized-transfer.module';
import { ChatComponent } from './demo/chat/chat.component';
import { EditItemComponent } from './edit-item/edit-item.component';
import { ItemLinkRulesComponent } from './edit-item/item-link-rules.component';
import { ItemsListTableComponent } from './items-list-table/items-list-table.component';
import { NetworkInterceptor } from './loaderGadget/network.interceptor';
import { SpinnerComponent } from './loaderGadget/spinner/spinner.component';
import { MonthSummaryComponent } from './month-summary/month-summary.component';
import { NotificationComponent } from './notifications-container/notification/notification.component';
import { NotificationsContainerComponent } from './notifications-container/notifications-container.component';
import { AccountDetailsPage } from './pages/account-details-page/account-details-page.component';
import { AccountSettingsPageComponent } from './pages/account-settings-page/account-settings-page.component';
import { DashboardCountersComponent } from './pages/dashboard/dashboard-counters/dashboard-counters.component';
import { DashboardComponent } from './pages/dashboard/dashboard.component';
import { ItemsListPageComponent } from './pages/items-list-page/items-list-page.component';
import { ReceiptAiReviewComponent } from './receipt-details/receipt-ai-review/receipt-ai-review.component';
import { ReceiptDetailsComponent } from './receipt-details/receipt-details.component';
import { ReceiptUploadPageComponent } from './receipt-upload/receipt-upload.component';
import { StatisticsComponent } from './statistics/statistics.component';
import { ItemsTableComponent } from './transfer-details/items-table/items-table.component';
import { TransferDetailsComponent } from './transfer-details/transfer-details.component';
import { TransferItemDetailsComponent } from './transfer-item-details/transfer-item-details.component';
import { TransferItemsTableComponent } from './transfer-item-details/transfer-items-table/transfer-items-table.component';
import { TransfersListComponent } from './transfers-list/transfers-list.component';
import { TableFilterComponent } from './transfers-table/table-filter/table-filter.component';
import { TransfersTableComponent } from './transfers-table/transfers-table.component';

const socketIoOptions: Partial<ManagerOptions & SocketOptions> = {
    path: '/ws/',
    transports: ['websocket'],
    auth: {
        key: 'Key',
    },
};
const socketIoConfig: SocketIoConfig = {
    url: '/',
    options: socketIoOptions,
};
Chart.register(zoomPlugin);

@NgModule({
    imports: [
        CoreModule,
        CommonComponentsModule,
        AuthModule,
        ItemizedTransfersModule,
        BrowserModule,
        HttpClientModule,
        BrowserAnimationsModule,
        RouterModule,
        AppRoutingModule,
        NgSelectModule,
        FormsModule,
        DialogNgSelectDirective,
        NumberInputDirective,
        LinkedItemOptionsComponent,
        ItemLinkRulesComponent,
        FontAwesomeModule,
        BaseChartDirective,
        SocketIoModule.forRoot(socketIoConfig),
    ],
    declarations: [
        AppComponent,
        DashboardComponent,
        MonthSummaryComponent,
        TransferDetailsComponent,
        ReceiptDetailsComponent,
        ReceiptAiReviewComponent,
        ReceiptUploadPageComponent,
        SpinnerComponent,
        CategoryManagerComponent,
        CreateEditTransferComponent,
        QuickAddTransferComponent,
        EditItemComponent,
        CategoryListItemComponent,
        TransfersTableComponent,
        TransfersListComponent,
        TableFilterComponent,
        NotificationsContainerComponent,
        NotificationComponent,
        DashboardCountersComponent,
        StatisticsComponent,
        CreateEditCategoryComponent,
        ItemsTableComponent,
        ItemShoppingListComponent,
        AccountSettingsPageComponent,
        TransferItemDetailsComponent,
        TransferItemsTableComponent,
        ItemsListPageComponent,
        ItemsListTableComponent,
        ChatComponent,
        AccountDetailsPage,
    ],
    providers: [
        // Capture the browser prompt even when the settings page hasn't opened yet.
        provideEnvironmentInitializer(() => inject(AppInstallService)),
        provideZoneChangeDetection(),
        provideCharts(withDefaultRegisterables()),
        {
            provide: HTTP_INTERCEPTORS,
            useClass: NetworkInterceptor,
            multi: true,
        },
    ],
    bootstrap: [AppComponent],
})
export class AppModule {}
