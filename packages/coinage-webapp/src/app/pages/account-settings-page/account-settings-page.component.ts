import { ChangeDetectionStrategy, Component, inject, OnInit } from '@angular/core';

import { AccountDTO } from '@app/interfaces';

import { AppInstallService } from '../../core/app-install.service';
import { CoinageDataService } from '../../services/coinage.data-service';

@Component({
    selector: 'app-account-settings-page',
    templateUrl: './account-settings-page.component.html',
    styleUrls: ['./account-settings-page.component.scss'],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false,
})
export class AccountSettingsPageComponent implements OnInit {
    public readonly appInstall = inject(AppInstallService);
    public accounts: AccountDTO[] = [];

    public constructor(private readonly dataService: CoinageDataService) {}

    public ngOnInit(): void {
        this.dataService.getUserAccounts().then((accounts) => {
            this.accounts = accounts;
        });
    }
}
