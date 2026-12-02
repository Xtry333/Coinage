# Coinage — Minimal locale-aware numerical input change

## Objective

Accept both `,` and `.` as decimal separators across browsers, display a consistent separator, and preserve numerical Angular form models.

## Proposed approach

Implement a single standalone Angular directive using `ControlValueAccessor`. Replace native `type="number"` inputs with `type="text"` and `inputmode="decimal"`.

For now, use a comma as the display separator to match Coinage's existing currency pipes. Configurable application localization and a shared formatting service can be introduced later.

### Scope

| Area | Required change |
|---|---|
| Angular templates | Replace numerical input type and apply directive |
| Shared frontend code | Add one numerical input directive and its tests |
| Angular modules | Import the standalone directive into the relevant module scopes |
| Existing `ngModel` bindings | Preserve numerical bindings; account for nullable editing states |
| Automatic price calculations | Verify null handling and event ordering |
| Currency pipes | No immediate change |
| Shared DTOs, NestJS API, PostgreSQL | No changes planned |
| npm dependencies | None |

## 1. Minimal directive

Create `packages/coinage-webapp/src/app/core/directives/number-input.directive.ts`:

```typescript
import {
    Directive,
    ElementRef,
    HostListener,
    forwardRef,
    inject,
} from '@angular/core';
import {
    ControlValueAccessor,
    NG_VALUE_ACCESSOR,
} from '@angular/forms';

@Directive({
    selector: 'input[coinageNumber]',
    standalone: true,
    providers: [{
        provide: NG_VALUE_ACCESSOR,
        useExisting: forwardRef(() => NumberInputDirective),
        multi: true,
    }],
})
export class NumberInputDirective implements ControlValueAccessor {
    private readonly input =
        inject(ElementRef<HTMLInputElement>).nativeElement;

    private readonly separator = ',';

    private onChange: (value: number | null) => void = () => {};
    private onTouched: () => void = () => {};

    @HostListener('input')
    public onInput(): void {
        const caret = this.input.selectionStart;
        const text = this.input.value.replace(/[.,]/g, this.separator);

        this.input.value = text;
        this.input.setSelectionRange(caret, caret);

        const canonical = text.replace(',', '.');
        const valid = /^-?(?:\d+(?:\.\d*)?|\.\d+)$/.test(canonical);
        const value = Number(canonical);

        this.onChange(
            valid && Number.isFinite(value) ? value : null
        );
    }

    @HostListener('blur')
    public onBlur(): void {
        this.onTouched();
    }

    public writeValue(value: number | null): void {
        this.input.value = value == null
            ? ''
            : String(value).replace('.', this.separator);
    }

    public registerOnChange(fn: (value: number | null) => void): void {
        this.onChange = fn;
    }

    public registerOnTouched(fn: () => void): void {
        this.onTouched = fn;
    }

    public setDisabledState(disabled: boolean): void {
        this.input.disabled = disabled;
    }
}
```

This is a baseline implementation, not a production-ready replacement for every numerical input. It does not yet implement range, step or precision validation.

## 2. Template migration

Before:

```html
<input
    [(ngModel)]="amount"
    type="number"
    step="0.01"
/>
```

After:

```html
<input
    [(ngModel)]="amount"
    type="text"
    inputmode="decimal"
    coinageNumber
/>
```

Preserve existing styling, names, labels, accessibility attributes, and relevant event handlers. Restore numerical validation before migrating fields that rely on native number input constraints.

### Affected components

- `create-edit-transfer`: transfer amount.
- `item-details-for-transfer`: discount, unit price, quantity and total price.
- `receipt-ai-review`: quantity, price and total.
- `item-packaging`: contained count and measurement values.

Start with the transfer amount before migrating the other fields.

## 3. Expected behavior

| User input | Display | Angular model |
|---|---|---|
| `12.50` | `12,50` | `12.5` |
| `12,50` | `12,50` | `12.5` |
| `0.001` | `0,001` | `0.001` |
| `1234.56` | `1234,56` | `1234.56` |
| `-5.50` | `-5,50` | `-5.5` |
| `.5` | `,5` | `0.5` |
| `12,` | `12,` | `12` |
| Empty | Empty | `null` |
| `12,3.4` | `12,3,4` | `null` |

These examples describe the baseline parser, before applying field-specific precision and range validation. No thousands grouping or automatic trailing-zero formatting is included.

## 4. Localization

The existing Coinage currency pipes hardcode commas. The immediate change deliberately uses the same display convention to avoid introducing another source of formatting inconsistency.

When application localization becomes configurable, replace the hardcoded separator with a locale-derived value:

```typescript
// Add LOCALE_ID to the @angular/core imports.
private readonly separator =
    new Intl.NumberFormat(inject(LOCALE_ID))
        .formatToParts(1.1)
        .find(part => part.type === 'decimal')
        ?.value ?? '.';
```

This assumes a locale using `.` or `,` and Latin digits, and a consistently configured application `LOCALE_ID`. A reactive settings service would be needed if the locale can change at runtime. Other decimal symbols require corresponding parsing changes.

## 5. Implementation priorities

| Functionality | When |
|---|---|
| Accept both separators | Now |
| Normalize displayed separator immediately | Now |
| Preserve numerical `ngModel` | Now |
| Handle programmatic model updates | Now |
| Syntax and min/max validation | Now |
| Preserve field-specific precision restrictions | Now |
| Shared formatting service | Later |
| Configurable application locale | Later |
| Thousands separators | Later |
| Currency pipe refactoring | Later |
| Automatic trailing zeros | Later |

### Important integration considerations

- Changing to `type="text"` removes native numerical range and step constraints. Implement Angular validators for syntax, min/max and precision where needed; returning `null` alone does not make an optional malformed field invalid.
- Do not silently round excessive decimal precision. Receipt rates and variable-quantity measurements may need up to six decimal places, while packaging counts must be integers.
- Guard the existing manual item and receipt calculators against `null` and invalid inputs. Avoid accidentally converting empty values to zero through `Number(null)`.
- Verify `(change)`, `(focus)` and `(ngModelChange)` interactions so existing automatic calculation priorities remain intact.
- Block saving invalid forms and invalid receipt/item drafts.
- Test caret behavior, paste, deletion, programmatic updates, disabled state, and browser differences. The baseline uses `String(value)`, which does not preserve trailing zeros and may produce scientific notation for very small or large values; test or improve this where relevant.

## 6. Migration checklist

- [ ] Implement the standalone CVA directive.
- [ ] Import it into the relevant Angular module scopes.
- [ ] Add numerical syntax, range and precision validation.
- [ ] Migrate and test the transfer amount input first.
- [ ] Migrate manual item and multiple-transfer inputs.
- [ ] Migrate receipt AI review inputs.
- [ ] Migrate packaging and measurement inputs.
- [ ] Verify null handling and calculator event ordering.
- [ ] Add unit tests for parsing and model updates.
- [ ] Verify behavior in Chromium, Firefox, WebKit and mobile keyboards.

## 7. Indicative implementation effort

| Task | Estimate |
|---|---|
| Directive implementation | 30–60 min |
| Validation | 30–60 min |
| Existing input migration | 30–60 min |
| Calculation integration | 30–60 min |
| Cross-browser testing | 30–60 min |
| Total | 2.5–5 hours |

These are planning estimates, not measured implementation times.

## Recommendation

Keep the change within one directive and its unit test file, plus the necessary template, module and validation integration. Do not introduce a formatting service, third-party masking dependency or backend changes solely to address decimal separator compatibility.

This document captures the smaller approach proposed in the repository review. The example has not been committed or browser-tested; the additional validation and calculator integration must be completed before broad rollout.
