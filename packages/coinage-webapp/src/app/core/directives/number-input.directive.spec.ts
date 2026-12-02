import { ChangeDetectionStrategy, Component, ViewChild } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FormControl, FormsModule, NgModel, ReactiveFormsModule } from '@angular/forms';

import { isValidNumber, NumberInputDirective } from './number-input.directive';

@Component({
    standalone: true,
    changeDetection: ChangeDetectionStrategy.Eager,
    imports: [FormsModule, NumberInputDirective],
    template: `<input
        [(ngModel)]="value"
        [min]="min"
        [max]="max"
        [numberPrecision]="precision"
        [required]="required"
        [disabled]="disabled"
        type="text"
        inputmode="decimal"
        coinageNumber
    />`,
})
class TestHost {
    public value: number | null = null;
    public min: number | null = null;
    public max: number | null = null;
    public precision: number | null = null;
    public required = false;
    public disabled = false;
    @ViewChild(NgModel) public model!: NgModel;
}

describe('NumberInputDirective', () => {
    let fixture: ComponentFixture<TestHost>;
    let host: TestHost;
    let input: HTMLInputElement;

    beforeEach(async () => {
        await TestBed.configureTestingModule({ imports: [TestHost] }).compileComponents();
        fixture = TestBed.createComponent(TestHost);
        host = fixture.componentInstance;
        fixture.detectChanges();
        await fixture.whenStable();
        input = fixture.nativeElement.querySelector('input');
    });

    async function enter(text: string): Promise<void> {
        input.value = text;
        input.dispatchEvent(new Event('input'));
        fixture.detectChanges();
        await fixture.whenStable();
    }

    it.each([
        ['12.50', '12,50', 12.5],
        ['12,50', '12,50', 12.5],
        ['0.001', '0,001', 0.001],
        ['1234.56', '1234,56', 1234.56],
        ['-5.50', '-5,50', -5.5],
        ['.5', ',5', 0.5],
        ['12,', '12,', 12],
        ['', '', null],
    ])('parses %s with a numeric model and comma display', async (text, display, value) => {
        await enter(text);
        expect(input.value).toBe(display);
        expect(host.value).toBe(value);
        expect(host.model.valid).toBe(true);
    });

    it.each(['12,3.4', '-', ',', 'abc', '1e3', '1 234,56', 'Infinity', '9'.repeat(310)])(
        'invalidates malformed optional input %s instead of treating it as empty',
        async (text) => {
            await enter(text);
            expect(host.value).toBeNull();
            expect(host.model.errors).toEqual({ numberSyntax: true });
        },
    );

    it('validates required, range and precision without rounding the model', async () => {
        host.required = true;
        host.min = 0;
        host.max = 10;
        host.precision = 2;
        fixture.detectChanges();
        await enter('');
        expect(host.model.hasError('required')).toBe(true);
        await enter('-1');
        expect(host.model.hasError('min')).toBe(true);
        await enter('11');
        expect(host.model.hasError('max')).toBe(true);
        await enter('1,234');
        expect(host.value).toBe(1.234);
        expect(input.value).toBe('1,234');
        expect(host.model.hasError('numberPrecision')).toBe(true);
        await enter('1.2300');
        expect(host.model.valid).toBe(true);
        host.max = 1;
        fixture.detectChanges();
        await fixture.whenStable();
        expect(host.model.hasError('max')).toBe(true);
    });

    it('supports integer counts and six-decimal measurements', async () => {
        host.precision = 0;
        fixture.detectChanges();
        await enter('1,5');
        expect(host.model.hasError('numberPrecision')).toBe(true);
        host.precision = 6;
        fixture.detectChanges();
        await enter('0.000001');
        expect(host.model.valid).toBe(true);
        await enter('0.0000001');
        expect(host.model.hasError('numberPrecision')).toBe(true);
    });

    it('preserves the caret and selected range when normalizing pasted text', async () => {
        input.value = '1234.56';
        input.setSelectionRange(2, 6, 'backward');
        input.dispatchEvent(new Event('input'));
        await fixture.whenStable();
        expect(input.value).toBe('1234,56');
        expect([input.selectionStart, input.selectionEnd, input.selectionDirection]).toEqual([2, 6, 'backward']);
        await enter('12,');
        expect(input.value).toBe('12,');
        await enter('');
        expect(host.value).toBeNull();
        expect(host.model.valid).toBe(true);
    });

    it.each([
        [12.5, '12,5'],
        [0, '0'],
        [1e-7, '0,0000001'],
        [-1e-7, '-0,0000001'],
        [1.23e21, '1230000000000000000000'],
        [null, ''],
    ])('formats programmatic value %s without scientific notation', async (value, display) => {
        host.value = value;
        fixture.detectChanges();
        await fixture.whenStable();
        expect(input.value).toBe(display);
        expect(host.model.valid).toBe(true);
    });

    it('supports touched and disabled states', async () => {
        expect(host.model.touched).toBe(false);
        input.dispatchEvent(new Event('blur'));
        expect(host.model.touched).toBe(true);
        host.disabled = true;
        fixture.detectChanges();
        await fixture.whenStable();
        expect(input.disabled).toBe(true);
        host.disabled = false;
        fixture.detectChanges();
        await fixture.whenStable();
        expect(input.disabled).toBe(false);
    });

    it('waits until composition ends before updating the model', async () => {
        input.dispatchEvent(new Event('compositionstart'));
        await enter('12.5');
        expect(host.value).toBeNull();
        input.dispatchEvent(new Event('compositionend'));
        await fixture.whenStable();
        expect(host.value).toBe(12.5);
        expect(input.value).toBe('12,5');
    });

    it('supports reactive form updates and reset', async () => {
        @Component({
            imports: [ReactiveFormsModule, NumberInputDirective],
            template: '<input type="text" coinageNumber [formControl]="control" />',
        })
        class ReactiveHost {
            public control = new FormControl<number | null>(12.5);
        }
        const reactiveFixture = TestBed.createComponent(ReactiveHost);
        reactiveFixture.detectChanges();
        const reactiveInput: HTMLInputElement = reactiveFixture.nativeElement.querySelector('input');
        expect(reactiveInput.value).toBe('12,5');
        reactiveFixture.componentInstance.control.setValue(0.001);
        expect(reactiveInput.value).toBe('0,001');
        reactiveFixture.componentInstance.control.reset();
        expect(reactiveInput.value).toBe('');
    });

    it('guards calculator boundaries against null, infinity and excessive precision', () => {
        expect(isValidNumber(null, 2)).toBe(false);
        expect(isValidNumber(Infinity, 2)).toBe(false);
        expect(isValidNumber(1.234, 2)).toBe(false);
        expect(isValidNumber(1e-6, 6)).toBe(true);
        expect(isValidNumber(-0.5, 2)).toBe(true);
    });
});
