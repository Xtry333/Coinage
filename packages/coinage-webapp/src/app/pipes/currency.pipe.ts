import { Pipe, PipeTransform } from '@angular/core';

@Pipe({
    name: 'appCurrency',
    standalone: false,
})
export class CurrencyPipe implements PipeTransform {
    private readonly CURRENCY_SYMBOL: Record<string, string> = { EUR: '€', PLN: 'zł' };

    public transform(value: number | null | undefined, currencyCode: string, fractionDigits = 2): string {
        if (value === null || value === undefined) {
            return '- ' + this.CURRENCY_SYMBOL[currencyCode] || currencyCode;
        }
        if (typeof value === 'string') {
            value = Number(value);
        }
        const formatted = (fractionDigits === 2 ? value.toFixed(2) : value.toFixed(fractionDigits).replace(/(\.\d*?[1-9])0+$|\.0+$/, '$1')).replace('.', ',');
        switch (currencyCode) {
            case 'EUR':
                return this.CURRENCY_SYMBOL[currencyCode] + formatted;
            case 'PLN':
                return formatted + ' ' + this.CURRENCY_SYMBOL[currencyCode];
            default:
                return formatted + ' ' + currencyCode;
        }
    }
}
