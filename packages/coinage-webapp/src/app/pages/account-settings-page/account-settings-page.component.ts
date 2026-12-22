import { ChangeDetectionStrategy, Component, inject, OnInit } from '@angular/core';

import { AccountDTO } from '@app/interfaces';

import { AppInstallService } from '../../core/app-install.service';
import { AppUpdateService } from '../../core/app-update.service';
import { CoinageDataService } from '../../services/coinage.data-service';
import { NotificationService } from '../../services/notification.service';

@Component({
    selector: 'app-account-settings-page',
    templateUrl: './account-settings-page.component.html',
    styleUrls: ['./account-settings-page.component.scss'],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false,
})
export class AccountSettingsPageComponent implements OnInit {
    protected readonly notifications = inject(NotificationService);
    public readonly appInstall = inject(AppInstallService);
    public readonly version = inject(AppUpdateService).version;
    public accounts: AccountDTO[] = [];

    public constructor(private readonly dataService: CoinageDataService) {}

    public ngOnInit(): void {
        this.dataService.getUserAccounts().then((accounts) => {
            this.accounts = accounts;
        });
    }
}
