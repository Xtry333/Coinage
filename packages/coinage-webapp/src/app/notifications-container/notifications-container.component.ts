import { ChangeDetectionStrategy, Component } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';

import { CoinageNotification, NotificationService } from '../services/notification.service';

@Component({
    selector: 'app-notifications-container',
    templateUrl: './notifications-container.component.html',
    styleUrls: ['./notifications-container.component.scss'],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false,
})
export class NotificationsContainerComponent {
    public notificationsList: CoinageNotification[] = [];

    public constructor(notificationService: NotificationService) {
        notificationService.notifications$.pipe(takeUntilDestroyed()).subscribe((notification) => {
            this.notificationsList.push(notification);
        });
    }

    public onNotificationDismiss(id: number) {
        const index = this.notificationsList.findIndex((n) => n.id === id);
        if (index >= 0) {
            this.notificationsList.splice(index, 1);
        }
    }
}
