import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { NgSelectComponent, NgSelectModule } from '@ng-select/ng-select';

import { MobileDropdownDirective } from './mobile-dropdown.directive';

@Component({
    imports: [NgSelectModule, MobileDropdownDirective],
    template: '<ng-select appMobileDropdown [items]="items" />',
})
class DropdownHost {
    public items = ['A', 'B', 'C', 'D', 'E', 'F', 'G'];
}

describe('MobileDropdownDirective', () => {
    const width = window.innerWidth;
    const height = window.innerHeight;

    afterEach(() => {
        Object.assign(window, { innerWidth: width, innerHeight: height });
    });

    function setup(top: number, count = 7) {
        Object.assign(window, { innerWidth: 450, innerHeight: 880 });
        const fixture = TestBed.createComponent(DropdownHost);
        fixture.componentInstance.items.length = count;
        fixture.detectChanges();
        const select = fixture.debugElement.query(By.directive(NgSelectComponent)).injector.get(NgSelectComponent);
        const rect = jest.spyOn(select.element, 'getBoundingClientRect').mockReturnValue({ top, bottom: top + 44 } as DOMRect);
        select.open();
        fixture.detectChanges();
        return { fixture, select, rect };
    }

    it('prefers the bottom when a short menu fits on either side', () => {
        expect(setup(350, 2).select.dropdownPosition()).toBe('auto');
    });

    it('leaves placement to ng-select when neither side fits the whole menu', () => {
        expect(setup(295).select.dropdownPosition()).toBe('auto');
    });

    it('uses the measured keyboard height on subsequent openings', () => {
        const { select } = setup(330);
        expect(select.dropdownPosition()).toBe('top');
        select.focus();
        for (const innerHeight of [680, 650, 680, 880]) {
            Object.assign(window, { innerHeight });
            window.dispatchEvent(new Event('resize'));
        }
        select.close();
        select.open();
        expect(select.dropdownPosition()).toBe('auto');
    });

    it('keeps the menu above the field through keyboard resizing and rechecks on the next opening', () => {
        const { select, fixture, rect } = setup(475);
        expect(select.dropdownPosition()).toBe('top');

        for (const innerHeight of [565, 880]) {
            Object.assign(window, { innerHeight });
            window.dispatchEvent(new Event('resize'));
            fixture.detectChanges();
            expect(select.dropdownPosition()).toBe('top');
        }

        select.close();
        rect.mockReturnValue({ top: 100, bottom: 144 } as DOMRect);
        select.open();
        fixture.detectChanges();
        expect(select.dropdownPosition()).toBe('auto');
    });
});
