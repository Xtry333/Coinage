import { Directive, inject, Injectable } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NgSelectComponent } from '@ng-select/ng-select';
import { fromEvent, merge } from 'rxjs';

@Injectable({ providedIn: 'root' })
class KeyboardViewport {
    private width = window.innerWidth;
    private fullHeight = this.visibleHeight;
    private keyboardHeight = 0;
    private currentReduction = 0;

    public constructor() {
        const viewport = window.visualViewport;
        const resize = fromEvent(window, 'resize');
        (viewport ? merge(resize, fromEvent(viewport, 'resize')) : resize).pipe(takeUntilDestroyed()).subscribe(() => this.measure());
    }

    private get visibleHeight(): number {
        return window.visualViewport?.height ?? window.innerHeight;
    }

    private measure(): void {
        if (window.visualViewport && window.visualViewport.scale !== 1) return;
        const height = this.visibleHeight;
        if (this.width !== window.innerWidth) {
            this.width = window.innerWidth;
            this.fullHeight = height;
            this.keyboardHeight = this.currentReduction = 0;
        }
        this.fullHeight = Math.max(this.fullHeight, height);
        const reduction = this.fullHeight - height;
        // Ignore small changes from browser toolbars and intermediate animation frames.
        if (reduction < this.fullHeight * 0.2) {
            this.currentReduction = 0;
        } else if (document.activeElement?.matches('input, textarea, [contenteditable="true"]')) {
            this.currentReduction = Math.max(this.currentReduction, reduction);
            this.keyboardHeight = this.currentReduction;
        }
    }

    public predictedHeight(): number {
        this.measure();
        return Math.min(this.visibleHeight, this.fullHeight - (this.keyboardHeight || this.fullHeight * 0.36));
    }
}

@Directive({
    selector: 'ng-select[appMobileDropdown]',
    standalone: true,
})
export class MobileDropdownDirective {
    public constructor() {
        const select = inject(NgSelectComponent);
        const viewport = inject(KeyboardViewport);
        select.openEvent.subscribe(() => {
            if (window.innerWidth > 720 || !select.searchable()) {
                select.dropdownPosition.set('auto');
                return;
            }
            // Choose once per opening, before the keyboard changes the available space below.
            const rows = Math.max(1, select.itemsList.filteredItems.length);
            const panelHeight = Math.min(240, rows * 40) + 2;
            const rect = select.element.getBoundingClientRect();
            const offset = window.visualViewport?.offsetTop ?? 0;
            const above = rect.top - offset - 64; // mobile header
            const below = viewport.predictedHeight() - (rect.bottom - offset);
            // Auto tries below first and can recover if the keyboard is taller than predicted.
            select.dropdownPosition.set(below < panelHeight && above >= panelHeight ? 'top' : 'auto');
        });
    }
}
