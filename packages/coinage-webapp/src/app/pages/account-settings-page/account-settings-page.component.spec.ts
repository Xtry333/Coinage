import { ComponentFixture, TestBed } from '@angular/core/testing';

import { AccountSettingsPageComponent } from './account-settings-page.component';
import { CoinageDataService } from '../../services/coinage.data-service';
import { NotificationService } from '../../services/notification.service';

describe('AccountSettingsPageComponent', () => {
    let component: AccountSettingsPageComponent;
    let fixture: ComponentFixture<AccountSettingsPageComponent>;

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            declarations: [AccountSettingsPageComponent],
            providers: [{ provide: CoinageDataService, useValue: { getUserAccounts: async () => [] } }],
        }).compileComponents();

        fixture = TestBed.createComponent(AccountSettingsPageComponent);
        component = fixture.componentInstance;
        fixture.detectChanges();
    });

    it('should create', () => {
        expect(component).toBeTruthy();
    });

    it('lets the user opt in and out of notification pop-ups', () => {
        const checkbox = fixture.nativeElement.querySelector('input[type="checkbox"]') as HTMLInputElement;
        const notifications = TestBed.inject(NotificationService);
        expect(checkbox.checked).toBe(false);
        checkbox.click();
        expect(notifications.popupsEnabled()).toBe(true);
        checkbox.click();
        expect(notifications.popupsEnabled()).toBe(false);
    });

    it('offers the browser prompt once and hides installation after success', async () => {
        const prompt = jest.fn().mockResolvedValue({ outcome: 'accepted' });
        window.dispatchEvent(Object.assign(new Event('beforeinstallprompt', { cancelable: true }), { prompt }));
        fixture.detectChanges();
        fixture.nativeElement.querySelector('button').click();
        await fixture.whenStable();
        fixture.detectChanges();
        expect(prompt).toHaveBeenCalledTimes(1);
        expect(fixture.nativeElement.querySelector('#install-title')).toBeNull();
    });
});
