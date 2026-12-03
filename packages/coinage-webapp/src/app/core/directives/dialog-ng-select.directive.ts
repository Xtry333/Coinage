import { Directive, HostAttributeToken, inject } from '@angular/core';
import { NgSelectConfig } from '@ng-select/ng-select';

@Directive({
    selector: 'dialog[id][appDialogNgSelect]',
    standalone: true,
    providers: [
        {
            provide: NgSelectConfig,
            useFactory: () => {
                const id = inject(new HostAttributeToken('id'));
                // Native modals make overlays attached outside the dialog inert.
                return { ...inject(NgSelectConfig, { skipSelf: true }), appendTo: `#${id}` };
            },
        },
    ],
})
export class DialogNgSelectDirective {}
