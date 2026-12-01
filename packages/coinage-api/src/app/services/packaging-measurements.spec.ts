import {
    calculatePackagingContents,
    convertPackagingPurchase,
    getPackagingMeasurements,
    ItemPackagingInput,
    packagingLabel,
    packagingPerItemLabel,
    packagingQuantityConversion,
    packagingQuantitySummary,
    packagingStandardRates,
    purchaseStandardRates,
    validatePackagingMeasurements,
} from '@app/interfaces';

describe('shared package measurements', () => {
    it.each([
        { quantity: 0.42, price: 18, from: 'kg', to: 'g', convertedQuantity: 420, convertedPrice: 0.018 },
        { quantity: 420, price: 0.018, from: 'g', to: 'kg', convertedQuantity: 0.42, convertedPrice: 18 },
        { quantity: 35.4, price: 6.5, from: 'l', to: 'ml', convertedQuantity: 35400, convertedPrice: 0.0065 },
        { quantity: 1, price: 10, from: 'm3', to: 'ml', convertedQuantity: 1000000, convertedPrice: 0.00001 },
        { quantity: 0.42, price: -18, from: 'kg', to: 'g', convertedQuantity: 420, convertedPrice: -0.018 },
        { quantity: 0, price: 18, from: 'kg', to: 'g', convertedQuantity: 0, convertedPrice: 0.018 },
        { quantity: 1, price: 0, from: 'kg', to: 'g', convertedQuantity: 1000, convertedPrice: 0 },
    ])('converts storable quantities and rates together: $from → $to at $price', ({ quantity, price, from, to, convertedQuantity, convertedPrice }) => {
        expect(convertPackagingPurchase({ quantity, price, quantityUnit: from }, to)).toEqual({ quantity: convertedQuantity, price: convertedPrice });
    });

    it.each([10.12, -10.12, 0.01])('rejects a conversion that would change a rate of %s through storage rounding', (price) => {
        expect(convertPackagingPurchase({ quantity: 1, price, quantityUnit: 'm3' }, 'ml')).toBeNull();
    });

    it('does not silently lose rate digits even when the current total still rounds to the same cents', () => {
        expect(convertPackagingPurchase({ quantity: 0.001, price: 10.12, quantityUnit: 'm3' }, 'ml')).toBeNull();
        expect(convertPackagingPurchase({ quantity: 1, price: 18, quantityUnit: 'kg' }, 'l')).toBeNull();
        expect(convertPackagingPurchase({ quantity: Infinity, price: 18, quantityUnit: 'kg' }, 'g')).toBeNull();
        expect(convertPackagingPurchase({ quantity: Number.MIN_VALUE, price: 1, quantityUnit: 'g' }, 'kg')).toBeNull();
    });

    it('labels variable quantities, converts compatible bases and compares rates without fixed contents', () => {
        expect(packagingLabel({ name: 'Loose', quantityUnit: 'kg', measurements: [] })).toBe('Loose · variable quantity · kg');
        expect(purchaseStandardRates(18, { quantityUnit: 'kg' })).toEqual([{ kind: 'mass', value: 18, unit: 'kg' }]);
        expect(purchaseStandardRates(0.018, { quantityUnit: 'g' })).toEqual([{ kind: 'mass', value: 18, unit: 'kg' }]);
        expect(purchaseStandardRates(-18, { quantityUnit: 'kg' })[0].value).toBe(-18);
        expect(packagingQuantityConversion('g', 'kg')).toBe(0.001);
        expect(packagingQuantityConversion('kg', 'g')).toBe(1000);
        expect(packagingQuantityConversion('kg', 'l')).toBeNull();
        expect(packagingQuantityConversion('l', 'm3')).toBe(0.001);
        expect(packagingQuantityConversion('m3', 'ml')).toBe(1000000);
        expect(packagingQuantityConversion('cm', 'mm')).toBe(10);
        expect(packagingQuantityConversion('wh', 'kWh')).toBe(0.001);
        expect(packagingQuantitySummary([{ quantity: 2 }, { quantity: 0.42, quantityUnit: 'kg' }, { quantity: 3 }])).toBe('5 · 0.42 kg');
    });

    it('does not derive a fixed outer package from an inner variable-quantity variant', () => {
        expect(() =>
            calculatePackagingContents({ containedPackagingId: 1, containedCount: 2 }, new Map([[1, { quantityUnit: 'kg', measurements: [] }]])),
        ).toThrow('cannot be contained');
    });
    it('labels optional measurements and derives coverage per explicitly declared piece', () => {
        const tiles: ItemPackagingInput = {
            name: 'Box',
            measurements: [
                { kind: 'count', value: 8, unit: 'pcs' },
                { kind: 'coverage', value: 1.44, unit: 'm2' },
            ],
        };
        expect(packagingLabel(tiles)).toBe('Box · 8 per pack · 1.44 m²');
        expect(packagingPerItemLabel(tiles)).toBe('0.18 m²');
        expect(packagingLabel({ name: 'Luzem', measurements: [] })).toBe('Luzem');
        expect(packagingPerItemLabel({ measurements: [{ kind: 'coverage', value: 1.44, unit: 'm2' }] })).toBe('');
    });

    it('does not invent a pieces measurement from the number of contained packages', () => {
        const box: ItemPackagingInput = { name: 'Box', measurements: [{ kind: 'coverage', value: 1.44, unit: 'm2' }] };
        const pallet = calculatePackagingContents({ containedPackagingId: 1, containedCount: 10 }, new Map([[1, box]]));
        expect(pallet.measurements).toHaveLength(1);
        expect(pallet.measurements[0].value).toBeCloseTo(14.4);
        expect(packagingPerItemLabel(pallet)).toBe('');
    });

    it('retains legacy compatibility without allowing stale fields to override an explicit list', () => {
        expect(getPackagingMeasurements({ weight: 1, weightUnit: 'KG', volume: 10, volumeUnit: 'L' })).toEqual([
            { kind: 'mass', value: 1, unit: 'kg' },
            { kind: 'volume', value: 10, unit: 'l' },
        ]);
        expect(getPackagingMeasurements({ measurements: [], weight: 1, weightUnit: 'kg' })).toEqual([]);
    });

    it('supports independent kg/l measurements, coverage, energy, cubic metres and piece comparisons', () => {
        expect(
            packagingStandardRates(12, [
                { kind: 'mass', value: 6000, unit: 'g' },
                { kind: 'volume', value: 10, unit: 'l' },
                { kind: 'coverage', value: 2, unit: 'm2' },
                { kind: 'energy', value: 2000, unit: 'wh' },
                { kind: 'count', value: 8, unit: 'pcs' },
            ]),
        ).toEqual([
            { kind: 'mass', value: 2, unit: 'kg' },
            { kind: 'volume', value: 1.2, unit: 'l' },
            { kind: 'coverage', value: 6, unit: 'm2' },
            { kind: 'energy', value: 6, unit: 'kwh' },
            { kind: 'count', value: 1.5, unit: 'pcs' },
        ]);
        expect(packagingStandardRates(12, [{ kind: 'volume', value: 2, unit: 'm3' }])).toEqual([{ kind: 'volume', value: 6, unit: 'm3' }]);
        expect(packagingStandardRates(0, [{ kind: 'coverage', value: 2, unit: 'm2' }])[0].value).toBe(0);
    });

    it('rejects cross-dimension units and duplicate kinds while allowing an empty list', () => {
        expect(() => validatePackagingMeasurements([])).not.toThrow();
        expect(() => validatePackagingMeasurements([{ kind: 'coverage', value: 1, unit: 'kg' }])).toThrow('compatible unit');
        expect(() =>
            validatePackagingMeasurements([
                { kind: 'mass', value: 1, unit: 'kg' },
                { kind: 'mass', value: 1000, unit: 'g' },
            ]),
        ).toThrow('unique');
    });

    it('does not render infinite rates when conversion underflows or division overflows', () => {
        expect(packagingStandardRates(1, [{ kind: 'mass', value: Number.MIN_VALUE, unit: 'g' }])).toEqual([]);
        expect(packagingStandardRates(Number.MAX_VALUE, [{ kind: 'volume', value: 0.001, unit: 'l' }])).toEqual([]);
    });
});
