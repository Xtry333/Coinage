import { Directive, ElementRef, forwardRef, HostListener, inject, Input, OnChanges } from '@angular/core';
import { ControlValueAccessor, NG_VALIDATORS, NG_VALUE_ACCESSOR, ValidationErrors, Validator } from '@angular/forms';

/** Expand scientific notation without rounding or adding trailing zeroes. */
function decimalText(value: number): string {
    const [coefficient, exponent] = String(value).split('e');
    if (exponent === undefined) return coefficient;
    const sign = coefficient.startsWith('-') ? '-' : '';
    const [integer, fraction = ''] = coefficient.replace('-', '').split('.');
    const digits = integer + fraction;
    const point = integer.length + Number(exponent);
    if (point <= 0) return `${sign}0.${'0'.repeat(-point)}${digits}`;
    if (point >= digits.length) return sign + digits + '0'.repeat(point - digits.length);
    return `${sign}${digits.slice(0, point)}.${digits.slice(point)}`;
}

/** Also used at draft/calculator boundaries, where null must never become zero. */
export function isValidNumber(value: unknown, precision: number, min = -Infinity, max = Infinity): value is number {
    return (
        typeof value === 'number' &&
        Number.isFinite(value) &&
        value >= min &&
        value <= max &&
        (decimalText(value).split('.')[1]?.replace(/0+$/, '').length ?? 0) <= precision
    );
}

@Directive({
    // eslint-disable-next-line @angular-eslint/directive-selector -- Keep the public selector specified by the numerical-input requirement.
    selector: 'input[coinageNumber]',
    standalone: true,
    providers: [
        { provide: NG_VALUE_ACCESSOR, useExisting: forwardRef(() => NumberInputDirective), multi: true },
        { provide: NG_VALIDATORS, useExisting: forwardRef(() => NumberInputDirective), multi: true },
    ],
})
export class NumberInputDirective implements ControlValueAccessor, Validator, OnChanges {
    @Input() public min: number | string | null = null;
    @Input() public max: number | string | null = null;
    @Input() public numberPrecision: number | string | null = null;

    private readonly input = inject(ElementRef<HTMLInputElement>).nativeElement;
    private text = '';
    private composing = false;
    private onChange: (value: number | null) => void = () => {};
    private onTouched: () => void = () => {};
    private onValidatorChange: () => void = () => {};

    public ngOnChanges(): void {
        this.onValidatorChange();
    }

    @HostListener('compositionstart')
    public onCompositionStart(): void {
        this.composing = true;
    }

    @HostListener('compositionend')
    public onCompositionEnd(): void {
        this.composing = false;
        this.onInput();
    }

    @HostListener('input')
    public onInput(): void {
        if (this.composing) return;
        const { selectionStart, selectionEnd, selectionDirection } = this.input;
        this.text = this.input.value.replace(/[.]/g, ',');
        if (this.input.value !== this.text) {
            this.input.value = this.text;
            this.input.setSelectionRange(selectionStart, selectionEnd, selectionDirection ?? undefined);
        }
        const canonical = this.text.replace(',', '.');
        const value = Number(canonical);
        this.onChange(this.hasValidSyntax && Number.isFinite(value) ? value : null);
    }

    @HostListener('blur')
    public onBlur(): void {
        this.onTouched();
    }

    public writeValue(value: number | null): void {
        this.text = value == null ? '' : decimalText(value).replace('.', ',');
        this.input.value = this.text;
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

    public registerOnValidatorChange(fn: () => void): void {
        this.onValidatorChange = fn;
    }

    public validate(): ValidationErrors | null {
        return this.errors;
    }

    /** Required is handled by Angular forms and the editor's nullable model guards. */
    public get valid(): boolean {
        return this.input.disabled || this.errors === null;
    }

    private get hasValidSyntax(): boolean {
        return /^-?(?:\d+(?:,\d*)?|,\d+)$/.test(this.text);
    }

    private get errors(): ValidationErrors | null {
        if (this.text === '') return null;
        const value = Number(this.text.replace(',', '.'));
        if (!this.hasValidSyntax || !Number.isFinite(value)) return { numberSyntax: true };
        if (this.min != null && this.min !== '' && value < Number(this.min)) return { min: { min: Number(this.min), actual: value } };
        if (this.max != null && this.max !== '' && value > Number(this.max)) return { max: { max: Number(this.max), actual: value } };
        const decimals = this.text.split(',')[1]?.replace(/0+$/, '').length ?? 0;
        if (this.numberPrecision != null && decimals > Number(this.numberPrecision)) {
            return { numberPrecision: { requiredPrecision: Number(this.numberPrecision), actualPrecision: decimals } };
        }
        return null;
    }
}
