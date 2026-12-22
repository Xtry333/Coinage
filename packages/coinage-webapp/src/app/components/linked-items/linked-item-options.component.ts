import { DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, Input } from '@angular/core';
import { FormsModule } from '@angular/forms';

import { LinkedItemsDraft } from './linked-items-draft';
import { ButtonComponent } from '../../core/button/button.component';
import { NumberInputDirective } from '../../core/directives/number-input.directive';

@Component({
    selector: 'app-linked-item-options',
    imports: [ButtonComponent, DecimalPipe, FormsModule, NumberInputDirective],
    templateUrl: './linked-item-options.component.html',
    changeDetection: ChangeDetectionStrategy.Eager,
})
export class LinkedItemOptionsComponent {
    @Input({ required: true }) public draft!: LinkedItemsDraft;
    @Input({ required: true }) public row!: object;
    @Input() public disabled = false;
}
