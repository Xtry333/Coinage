import { ComponentFixture, TestBed } from '@angular/core/testing';

import { NotificationsContainerComponent } from './notifications-container.component';
import { NotificationService } from '../services/notification.service';

describe('NotificationsContainerComponent', () => {
    let component: NotificationsContainerComponent;
    let fixture: ComponentFixture<NotificationsContainerComponent>;

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            declarations: [NotificationsContainerComponent],
        }).compileComponents();
    });

    beforeEach(() => {
        fixture = TestBed.createComponent(NotificationsContainerComponent);
        component = fixture.componentInstance;
        fixture.detectChanges();
    });

    it('should create', () => {
        expect(component).toBeTruthy();
    });

    it('receives only new notifications after pop-ups are turned off and on again', () => {
        const service = TestBed.inject(NotificationService);
        fixture.destroy();
        service.push({ title: 'Hidden', message: 'While disabled' });
        const reopened = TestBed.createComponent(NotificationsContainerComponent);
        service.push({ title: 'Visible', message: 'After enabling' });

        expect(component.notificationsList).toHaveLength(0);
        expect(reopened.componentInstance.notificationsList.map((item) => item.title)).toEqual(['Visible']);
    });
});
