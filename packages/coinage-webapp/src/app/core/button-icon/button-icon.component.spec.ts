import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import { faCoffee } from '@fortawesome/free-solid-svg-icons';

import { ButtonComponent } from '../button/button.component';
import { ButtonIconComponent } from './button-icon.component';

describe('ButtonIconComponent', () => {
    let component: ButtonIconComponent;
    let fixture: ComponentFixture<ButtonIconComponent>;

    beforeEach(() => {
        TestBed.configureTestingModule({
            declarations: [ButtonIconComponent],
            imports: [ButtonComponent, FontAwesomeModule],
        });
        fixture = TestBed.createComponent(ButtonIconComponent);
        component = fixture.componentInstance;
        component.icon = faCoffee; // Set required icon for testing
        fixture.detectChanges();
    });

    it('should create', () => {
        expect(component).toBeTruthy();
    });

    it('should emit clicked event when not disabled', () => {
        spyOn(component.clicked, 'emit');
        component.onClick();
        expect(component.clicked.emit).toHaveBeenCalled();
    });

    it('should not emit clicked event when disabled', () => {
        component.disabled = true;
        spyOn(component.clicked, 'emit');
        component.onClick();
        expect(component.clicked.emit).not.toHaveBeenCalled();
    });

    it('keeps the accessible label and disabled state on the native icon button', () => {
        const clicked = jest.spyOn(component.clicked, 'emit');
        fixture.componentRef.setInput('ariaLabel', 'Notifications');
        fixture.componentRef.setInput('variant', 'ghost');
        fixture.detectChanges();

        const button: HTMLButtonElement = fixture.nativeElement.querySelector('button');
        expect(button.getAttribute('aria-label')).toBe('Notifications');
        expect(button.getAttribute('data-variant')).toBe('icon');
        expect(button.classList.contains('ghost')).toBe(true);
        button.click();
        expect(clicked).toHaveBeenCalledTimes(1);

        fixture.componentRef.setInput('disabled', true);
        fixture.detectChanges();
        expect(button.disabled).toBe(true);
        button.click();
        expect(clicked).toHaveBeenCalledTimes(1);
    });

    it('should apply correct size classes', () => {
        component.size = 'lg';
        expect(component.buttonClasses).toContain('h-10 w-10');
        expect(component.iconSize).toBe('lg');
    });
});
