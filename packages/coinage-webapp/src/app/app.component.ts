import { ChangeDetectionStrategy, Component, HostListener, inject, OnDestroy, OnInit, ViewChild } from '@angular/core';
import { faUser } from '@fortawesome/free-solid-svg-icons';
import { Socket } from 'ngx-socket-io';

import { AppUpdateService } from './core/app-update.service';
import { CoinageStorageService } from './core/services/storage-service/coinage-storage.service';
import { StorageScope } from './core/services/storage-service/storage-scope.enum';
import { CreateEditTransferComponent } from './create-edit-transfer/create-edit-transfer.component';
import { LoadingService } from './loaderGadget/loading.service';
import { DashboardComponent } from './pages/dashboard/dashboard.component';
import { CurrentUserDataService } from './services/current-user.service';
import { LangService } from './services/lang-service.service';
import { NotificationService } from './services/notification.service';
import { WebSocketService } from './services/web-socket.service';
import { TransfersListComponent } from './transfers-list/transfers-list.component';

@Component({
    selector: 'app-root',
    templateUrl: './app.component.html',
    styleUrls: ['./app.component.scss'],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false,
})
export class AppComponent implements OnInit, OnDestroy {
    public static readonly KEY_LAST_USER_VISIT_DATE = 'last-visit-date';
    public static readonly KEY_FORCE_MOCK_USER = 'debug-user-id';
    public static readonly WELCOME_DELAY = 1000 * 60 * 60 * 12; // 1000ms * 60s * 60m * 12h;

    public userIcon = faUser;
    public readonly updates = inject(AppUpdateService);

    public isPageLoading = true;
    public title = 'Coinage';
    public username = 'User';
    public dateTime = new Date().toLocaleString();
    public logo = 'assets/images/coin.png';
    public refreshInterval?: ReturnType<typeof setInterval>;

    @ViewChild(CreateEditTransferComponent)
    public createEditTransferComponent!: CreateEditTransferComponent;

    public dashboardComponent?: DashboardComponent;
    public transfersListComponent?: TransfersListComponent;

    public isTrinketDisplayed = false;
    public isSidebarDisplayed = true; // Default to open on desktop
    public isMobileView = false;
    public ambientHeight = 0;
    private ambientWidth = 0;

    public constructor(
        private readonly loader: LoadingService,
        private readonly localStorageService: CoinageStorageService,
        private readonly notificationService: NotificationService,
        private readonly socket: Socket,
        private readonly userDataService: CurrentUserDataService,
        private readonly webSocketService: WebSocketService,
        private readonly langService: LangService,
    ) {}

    public ngOnInit(): void {
        console.log(this.langService);
        console.log(this);
        this.checkScreenSize();
        this.socket.on('connect', () => {
            this.notificationService.push({ message: 'Connection estabilished.', title: 'Server' });

            this.socket.emit('login', { userId: 1 }, (data: any) => console.log(data));
            this.socket.emit('events', { test: 'test' });
            this.socket.emit('identity', 0, (response: any) => console.log('Identity:', response));
        });

        this.socket.on('disconnect', () => {
            this.notificationService.push({ message: 'Disconnected. Server is down.', title: 'Server' });
        });

        this.socket.on('ping', (msg: any) => {
            console.log(msg);
        });

        this.loader.loading$.subscribe((loading) => {
            this.isPageLoading = loading;
        });

        this.refreshInterval = setInterval(() => {
            //this.dateTime = new Date().toLocaleString();
        }, 1000);

        const lastVisit = this.localStorageService.getObject(AppComponent.KEY_LAST_USER_VISIT_DATE, StorageScope.Persistent, (d) => new Date(d));
        this.localStorageService.setObject(AppComponent.KEY_LAST_USER_VISIT_DATE, new Date());
        setTimeout(() => {
            if (lastVisit && lastVisit.getTime() < new Date().getTime() - AppComponent.WELCOME_DELAY) {
                this.notificationService.push({ title: 'Welcome back!', message: `\nLast visit: ${(lastVisit ?? new Date()).toLocaleString()}` });
            } else if (!lastVisit) {
                this.notificationService.push({ title: 'Welcome!', message: `...` });
            }
        }, 1000);

        const mockUser = this.localStorageService.getNumber(AppComponent.KEY_FORCE_MOCK_USER);
        this.localStorageService.setNumber(AppComponent.KEY_FORCE_MOCK_USER, mockUser ?? 1);
        this.userDataService.userData$.subscribe((user) => {
            this.username = user['username'];
            this.dateTime = new Date(user['date'] ?? 0).toLocaleString();
            //console.log(user['date']);
        });
    }

    public loginAs(id: number) {
        this.socket.emit('login', { userId: id }, (data: any) => console.log(data));
    }

    public onActivateRoute(component: Component): void {
        this.dashboardComponent = component instanceof DashboardComponent ? component : undefined;
        this.transfersListComponent = component instanceof TransfersListComponent ? component : undefined;
    }

    public ngOnDestroy(): void {
        if (this.refreshInterval) {
            clearInterval(this.refreshInterval);
            this.refreshInterval = undefined;
        }
    }

    public toggleTrinketModal(): void {
        if (this.isTrinketDisplayed) {
            this.hideTrinketModal();
        } else {
            this.showTrinketModal();
        }
        console.log(this);
    }

    public showTrinketModal(): void {
        this.isTrinketDisplayed = true;
    }

    public hideTrinketModal(): void {
        this.createEditTransferComponent.clearInputData();
        this.isTrinketDisplayed = false;
    }

    public forceDashboardRefresh(): void {
        this.dashboardComponent?.refreshData();
        this.transfersListComponent?.refreshData();
    }

    public onToggleOpenSidebar() {
        this.isSidebarDisplayed = !this.isSidebarDisplayed;
        if (this.isMobileView && this.isSidebarDisplayed) requestAnimationFrame(() => document.querySelector<HTMLElement>('#sidebarMenu a')?.focus());
    }

    @HostListener('window:resize')
    public onResize() {
        this.checkScreenSize();
    }

    private checkScreenSize() {
        const mobile = window.innerWidth <= 720;
        // Some mobile browsers resize even the layout viewport for the keyboard.
        // Keep the largest height at this width until rotation or a window resize.
        this.ambientHeight = mobile && this.ambientWidth === window.innerWidth ? Math.max(this.ambientHeight, window.innerHeight) : window.innerHeight;
        this.ambientWidth = window.innerWidth;
        if (mobile !== this.isMobileView) this.isSidebarDisplayed = !mobile;
        this.isMobileView = mobile;
    }

    public get sidebarClasses(): { [key: string]: boolean } {
        return {};
    }

    @HostListener('window:keydown.escape')
    public dismissMenu() {
        if (this.isMobileView && this.isSidebarDisplayed) {
            this.closeSidebar();
            document.getElementById('menuToggle')?.focus();
        }
    }

    public closeSidebar(): void {
        if (this.isMobileView) {
            this.isSidebarDisplayed = false;
        }
    }

    // Removed contentMarginLeft - now using flex layout instead of fixed positioning
}
