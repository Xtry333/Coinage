import { ChangeDetectionStrategy, Component, EventEmitter, Input, OnInit, Output, ViewChild, inject } from '@angular/core';
import { Router } from '@angular/router';
import { faBars, faBell, faUser, faXmark } from '@fortawesome/free-solid-svg-icons';
import { CoinageRoutes } from '../../app-routing/app-routes';
import { AppearanceService } from '../appearance.service';

import { CurrentUserDataService } from '../../services/current-user.service';
import { DropdownMenuComponent } from '../dropdown-menu/dropdown-menu.component';

@Component({
    selector: 'app-top-nav-bar',
    templateUrl: './top-nav-bar.component.html',
    styleUrls: ['./top-nav-bar.component.scss'],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false,
})
export class TopNavBarComponent implements OnInit {
    public title = 'Coinage';

    public userIcon = faUser;
    public menuIcon = faBars;
    public closeIcon = faXmark;
    public bellIcon = faBell;
    public username = 'User';
    public dateTime = new Date().toLocaleString();
    public logo = 'assets/images/coin.png';

    public isMobileNavMenuOpen = false;
    public isUserMenuOpen = false;
    public readonly appearance = inject(AppearanceService);
    public readonly router = inject(Router);
    public readonly add = CoinageRoutes.CreateTransferPage.getUrl({});
    public readonly themes = [
        { mode: 'light', icon: 'M7 12a5 5 0 1 0 10 0a5 5 0 1 0-10 0M12 2V4M12 20V22M2 12H4M20 12H22M5 5L6 6M18 18L19 19M5 19L6 18M18 6L19 5', name: 'Light' },
        { mode: 'auto', icon: 'M2 4H22V17H2ZM12 17V21M8 21H16', name: 'Auto' },
        { mode: 'dark', icon: 'M21 14A9 9 0 0 1 10 3A9 9 0 1 0 21 14Z', name: 'Dark' },
    ] as const;
    @Input() public isSidebarOpen = false;

    @Output() public toggleOpenSidebar = new EventEmitter<boolean>(false);

    @ViewChild('dropdownUserMenuComponent')
    private dropdownUserMenuComponent?: DropdownMenuComponent;

    public constructor(private readonly userDataService: CurrentUserDataService) {}

    public ngOnInit(): void {
        this.userDataService.userData$.subscribe((user) => {
            this.username = user['username'];
            this.dateTime = user['date'] != null ? new Date(user['date']).toLocaleString() : new Date().toLocaleString();
            //console.log(user['date']);
        });
    }

    public onToggleOpenSidebar(): void {
        this.toggleOpenSidebar.emit(!this.isSidebarOpen);
    }

    public openUserMenuDropdown(): void {
        setTimeout(() => this.dropdownUserMenuComponent?.openDropdown());
    }
}
