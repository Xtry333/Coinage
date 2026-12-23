import { ChangeDetectionStrategy, Component, ElementRef, EventEmitter, OnInit, Output, ViewChild } from '@angular/core';
import { faUser } from '@fortawesome/free-solid-svg-icons';

import { CoinageRoutes } from '../../app-routing/app-routes';
import { CurrentUserDataService } from '../../services/current-user.service';
import { DropdownMenuComponent } from '../dropdown-menu/dropdown-menu.component';

interface UiNavLink {
    text: string;
    icon: string;
    url: string;
}

@Component({
    selector: 'app-sidebar-nav',
    templateUrl: './sidebar-nav.component.html',
    styleUrls: ['./sidebar-nav.component.scss'],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false,
})
export class SidebarNavComponent implements OnInit {
    public avatarUnavailable = false;
    public title = 'Coinage';

    public userIcon = faUser;
    public username = 'User';
    public dateTime = new Date().toLocaleString();
    public logo = 'assets/images/coin.png';

    private avatarHash = '8ca90535394f0044abe3fdc86e950431';

    public isSidebarOpen = true;
    public isUserMenuOpen = false;

    @Output() public linkClicked = new EventEmitter<void>();

    public links: UiNavLink[] = [
        { text: 'Dashboard', icon: 'M2 11L12 3L22 11M5 9V21H19V9', url: CoinageRoutes.DashboardPage.getUrl({}) },
        { text: 'Transfers', icon: 'M3 8H21L16 3M21 16H3L8 21', url: CoinageRoutes.TransfersListPage.getUrl({}) },
        { text: 'Items', icon: 'M3 7L12 2L21 7V17L12 22L3 17ZM3 7L12 12L21 7M12 12V22', url: CoinageRoutes.ItemsListPage.getUrl({}) },
        { text: 'Contractors', icon: 'M4 10V21H20V10M2 10L5 3H19L22 10H2ZM9 21V14H15V21M9 3L8 10M15 3L16 10', url: CoinageRoutes.ContractorsPage.getUrl({}) },
        { text: 'Tags', icon: 'M3 3H12L22 13L13 22L3 12ZM8 8H9', url: CoinageRoutes.TagManagerPage.getUrl({}) },
        { text: 'Categories (deprecated)', icon: 'M3 3H10V10H3ZM14 3H21V10H14ZM3 14H10V21H3ZM14 14H21V21H14Z', url: CoinageRoutes.CategoryManagerPage.getUrl({}) },
        { text: 'Account 1', icon: 'M3 6H21V20H3ZM3 6L17 2V6M21 11H15V15H21', url: CoinageRoutes.AccountDetailsPage.getUrl({ id: 1 }) },
        { text: 'Add Transfer', icon: 'M12 4V20M4 12H20', url: CoinageRoutes.CreateTransferPage.getUrl({}) },
        { text: 'Add Receipt', icon: 'M5 3H19V21L15 19L12 21L9 19L5 21ZM8 8H16M8 12H16', url: CoinageRoutes.CreateMultipleTransfersPage.getUrl({}) },
        { text: 'Upload Receipt', icon: 'M3 16V21H21V16M12 16V3L6 9M12 3L18 9', url: CoinageRoutes.ReceiptUploadPage.getUrl({}) },
        { text: 'Account Settings', icon: 'M8 7a4 4 0 1 0 8 0a4 4 0 1 0-8 0M4 21a8 7 0 0 1 16 0', url: CoinageRoutes.ManageAccountsPage.getUrl({}) },
    ];

    @ViewChild('dropdownUserMenuComponent')
    private dropdownUserMenuComponent?: DropdownMenuComponent;

    public constructor(
        private eRef: ElementRef,
        private readonly userDataService: CurrentUserDataService,
    ) {}

    public ngOnInit(): void {
        this.userDataService.userData$.subscribe((user) => {
            this.username = user['username'];
            this.dateTime = new Date(user['date'] ?? 0).toLocaleString();
        });
    }

    public onLinkClicked(): void {
        this.linkClicked.emit();
    }

    public openUserMenuDropdown(): void {
        setTimeout(() => this.dropdownUserMenuComponent?.openDropdown());
    }

    public get avatarLink(): string {
        return `https://www.gravatar.com/avatar/${this.avatarHash}`;
    }
}
