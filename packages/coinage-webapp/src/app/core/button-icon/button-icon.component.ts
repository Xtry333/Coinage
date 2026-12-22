import { ChangeDetectionStrategy, Component, EventEmitter, Input, Output } from '@angular/core';
import { IconDefinition, SizeProp } from '@fortawesome/fontawesome-svg-core';

export type ButtonSize = 'sm' | 'md' | 'lg';

@Component({
    selector: 'app-button-icon',
    templateUrl: './button-icon.component.html',
    styleUrls: ['./button-icon.component.scss'],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false,
})
export class ButtonIconComponent {
    @Input() icon!: IconDefinition;
    @Input() size: ButtonSize = 'md';
    @Input() disabled = false;
    @Input() ariaLabel?: string;
    @Input() type: 'button' | 'submit' | 'reset' = 'button';
    @Input() variant: 'default' | 'ghost' = 'default';

    @Output() clicked = new EventEmitter<void>();

    private static readonly SIZE_CLASSES: Record<ButtonSize, string> = {
        sm: 'h-6 w-6 text-xs',
        md: 'h-8 w-8 text-sm',
        lg: 'h-10 w-10 text-base',
    };

    get buttonClasses(): string {
        return ButtonIconComponent.SIZE_CLASSES[this.size];
    }

    get iconSize(): SizeProp {
        return this.size === 'lg' ? 'lg' : 'sm';
    }

    onClick(): void {
        if (!this.disabled) {
            this.clicked.emit();
        }
    }
}
