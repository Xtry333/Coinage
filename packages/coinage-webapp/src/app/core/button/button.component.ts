import { ChangeDetectionStrategy, Component, input } from '@angular/core';

@Component({
    selector: 'button[appButton], a[appButton]',
    template: '<ng-content />',
    styleUrl: './button.component.css',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: {
        '[attr.data-variant]': 'appButton()',
    },
})
export class ButtonComponent {
    public readonly appButton = input<'primary' | 'secondary' | 'danger' | 'link' | 'remove' | 'icon' | 'row'>('primary');
}
