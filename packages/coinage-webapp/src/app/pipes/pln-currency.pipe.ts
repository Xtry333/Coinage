import { Pipe, PipeTransform } from '@angular/core';

@Pipe({
    name: 'plnCurrency',
    standalone: false,
})
export class PlnCurrencyPipe implements PipeTransform {
    public readonly CURRENCY_SYMBOL = 'zł';

    public transform(value: number | null | undefined, showCurrencySymbol = true, fractionDigits = 2): string {
        const suffix = showCurrencySymbol ? ' ' + this.CURRENCY_SYMBOL : '';
        if (value === null || value === undefined) {
            return '-' + suffix;
        }
        if (typeof value === 'string') {
            value = Number(value);
        }
        const formatted = fractionDigits === 2 ? value.toFixed(2) : value.toFixed(fractionDigits).replace(/(\.\d*?[1-9])0+$|\.0+$/, '$1');
        return formatted.replace('.', ',') + suffix;
    }
}
