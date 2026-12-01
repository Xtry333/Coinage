import { PlnCurrencyPipe } from './pln-currency.pipe';

describe('PlnCurrencyPipe', () => {
    let pipe: PlnCurrencyPipe;

    beforeEach(() => {
        pipe = new PlnCurrencyPipe();
    });

    it('transforms number into currency', () => {
        expect(pipe.transform(100.0)).toEqual('100,00 ' + pipe.CURRENCY_SYMBOL);
        expect(pipe.transform(0)).toEqual('0,00 ' + pipe.CURRENCY_SYMBOL);
    });

    it('can show precise variable-unit rates without rounding fractional cents away', () => {
        expect(pipe.transform(0.018, true, 6)).toBe('0,018 zł');
        expect(pipe.transform(18, true, 6)).toBe('18 zł');
        expect(pipe.transform(-0.018, false, 6)).toBe('-0,018');
    });

    it('formats negative values with a minus sign', () => {
        expect(pipe.transform(-100.5)).toEqual('-100,50 ' + pipe.CURRENCY_SYMBOL);
    });

    it('formats decimal values correctly with comma separator', () => {
        expect(pipe.transform(1234.56)).toEqual('1234,56 ' + pipe.CURRENCY_SYMBOL);
    });

    it('returns fallback string when value is null', () => {
        expect(pipe.transform(null)).toEqual('- ' + pipe.CURRENCY_SYMBOL);
    });

    it('returns fallback string when value is undefined', () => {
        expect(pipe.transform(undefined)).toEqual('- ' + pipe.CURRENCY_SYMBOL);
    });

    it('coerces string numbers to numeric values', () => {
        expect(pipe.transform('123.45' as any)).toEqual('123,45 ' + pipe.CURRENCY_SYMBOL);
    });

    it('formats zero correctly', () => {
        expect(pipe.transform(0)).toEqual('0,00 ' + pipe.CURRENCY_SYMBOL);
    });

    it('can omit the currency symbol while keeping the usual number formatting', () => {
        expect(pipe.transform(11.5, false)).toBe('11,50');
        expect(pipe.transform(0, false)).toBe('0,00');
        expect(pipe.transform(null, false)).toBe('-');
        expect(pipe.transform(undefined, false)).toBe('-');
    });
});
