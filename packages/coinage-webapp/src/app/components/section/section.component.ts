import { NgClass } from '@angular/common';
import { ChangeDetectionStrategy, Component, Input } from '@angular/core';

@Component({
    selector: 'app-section',
    templateUrl: './section.component.html',
    styleUrls: ['./section.component.scss'],
    changeDetection: ChangeDetectionStrategy.Eager,
    imports: [NgClass],
})
export class SectionComponent {
    @Input() public class?: string;
    @Input() public header?: string;
}
