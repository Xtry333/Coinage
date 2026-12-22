import { ComponentFixture, TestBed } from '@angular/core/testing';

import { CoinageDataService } from '../../services/coinage.data-service';
import { AccountSettingsPageComponent } from './account-settings-page.component';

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
