import {
    calculatePackagingContents,
    getPackagingMeasurements,
    ItemPackagingInput,
    packagingLabel,
    packagingPerItemLabel,
    packagingStandardRates,
    validatePackagingMeasurements,
} from '@app/interfaces';

describe('shared package measurements', () => {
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
