import { roundMoney } from '../utils/money';

export type PackagingMeasurementKind = 'mass' | 'volume' | 'count' | 'coverage' | 'length' | 'energy';

/** Units that can describe a variable purchase quantity rather than fixed package contents. */
export const PACKAGING_QUANTITY_UNITS = ['g', 'kg', 'ml', 'cl', 'l', 'm3', 'm2', 'mm', 'cm', 'm', 'wh', 'kwh'] as const;
export type PackagingQuantityUnit = (typeof PACKAGING_QUANTITY_UNITS)[number];

export interface PackagingMeasurement {
    kind: PackagingMeasurementKind;
    value: number;
    unit: string;
}

export interface PackagingMeasurementDefinition {
    kind: PackagingMeasurementKind;
    label: string;
    units: readonly string[];
}

/** Optional, additive net contents of one package, not its physical container dimensions. */
export const PACKAGING_MEASUREMENTS: readonly PackagingMeasurementDefinition[] = [
    { kind: 'mass', label: 'Net mass', units: ['g', 'kg'] },
    { kind: 'volume', label: 'Net volume', units: ['ml', 'cl', 'l', 'm3'] },
    { kind: 'count', label: 'Pieces', units: ['pcs'] },
    { kind: 'coverage', label: 'Coverage', units: ['m2'] },
    { kind: 'length', label: 'Length', units: ['mm', 'cm', 'm'] },
    { kind: 'energy', label: 'Energy', units: ['wh', 'kwh'] },
];

export function normalizeMeasurementUnit(unit: string): string {
    const normalized = unit.trim().toLowerCase().replace('²', '2').replace('³', '3');
    return ['ks', 'szt', 'szt.', 'piece', 'pieces'].includes(normalized) ? 'pcs' : normalized;
}

export function measurementUnitLabel(unit: string): string {
    switch (unit) {
        case 'm2':
            return 'm²';
        case 'm3':
            return 'm³';
        case 'wh':
            return 'Wh';
        case 'kwh':
            return 'kWh';
        default:
            return unit;
    }
}

export function packagingQuantityLabel(unit: string): string {
    return `variable quantity · ${measurementUnitLabel(unit)}`;
}

export function validatePackagingMeasurements(measurements: unknown): asserts measurements is PackagingMeasurement[] {
    if (!Array.isArray(measurements) || measurements.length > PACKAGING_MEASUREMENTS.length) {
        throw new Error('Measurements must be a list with at most one value of each kind.');
    }
    const kinds = new Set<string>();
    for (const measurement of measurements) {
        if (!measurement || typeof measurement !== 'object' || Array.isArray(measurement)) throw new Error('Invalid package measurement.');
        const definition = PACKAGING_MEASUREMENTS.find((entry) => entry.kind === measurement.kind);
        if (!definition || kinds.has(measurement.kind)) throw new Error('Select a unique, supported measurement kind.');
        if (
            typeof measurement.value !== 'number' ||
            !Number.isFinite(measurement.value) ||
            measurement.value <= 0 ||
            typeof measurement.unit !== 'string' ||
            !definition.units.includes(normalizeMeasurementUnit(measurement.unit))
        ) {
            throw new Error('Measurements must be positive and have a compatible unit.');
        }
        if (measurement.kind === 'count' && (!Number.isSafeInteger(measurement.value) || measurement.value > 2147483647)) {
            throw new Error('Pieces per package must be an integer between 1 and 2147483647.');
        }
        kinds.add(measurement.kind);
    }
}

export interface LegacyPackagingMeasurements {
    measurements?: PackagingMeasurement[];
    weight?: number | null;
    weightUnit?: string | null;
    volume?: number | null;
    volumeUnit?: string | null;
    itemCount?: number | null;
}

/** An explicitly supplied list, including [], is authoritative over deprecated fields. */
export function getPackagingMeasurements(packaging: LegacyPackagingMeasurements): PackagingMeasurement[] {
    if (packaging.measurements !== undefined) {
        return packaging.measurements
            .map(({ kind, value, unit }) => ({ kind, value, unit: normalizeMeasurementUnit(unit) }))
            .sort(
                (a, b) =>
                    PACKAGING_MEASUREMENTS.findIndex((definition) => definition.kind === a.kind) -
                    PACKAGING_MEASUREMENTS.findIndex((definition) => definition.kind === b.kind),
            );
    }
    const measurements: PackagingMeasurement[] = [];
    if (packaging.weight != null || packaging.weightUnit != null) {
        measurements.push({ kind: 'mass', value: packaging.weight ?? NaN, unit: normalizeMeasurementUnit(packaging.weightUnit ?? '') });
    }
    if (packaging.volume != null || packaging.volumeUnit != null) {
        measurements.push({ kind: 'volume', value: packaging.volume ?? NaN, unit: normalizeMeasurementUnit(packaging.volumeUnit ?? '') });
    }
    if (packaging.itemCount != null) measurements.push({ kind: 'count', value: packaging.itemCount, unit: 'pcs' });
    return measurements;
}

export function legacyPackagingContents(measurements: readonly PackagingMeasurement[]) {
    const mass = measurements.find((measurement) => measurement.kind === 'mass');
    const volume = measurements.find((measurement) => measurement.kind === 'volume');
    return {
        weight: mass?.value ?? null,
        weightUnit: mass?.unit ?? null,
        volume: volume?.value ?? null,
        volumeUnit: volume?.unit ?? null,
        itemCount: measurements.find((measurement) => measurement.kind === 'count')?.value ?? null,
    };
}

export function formatPackagingMeasurement(measurement: PackagingMeasurement): string {
    return `${measurement.value} ${measurementUnitLabel(measurement.unit)}`;
}

/** Standardized package rates; purchase quantities and quoted pricing bases are separate. */
export function packagingStandardRates(price: number, measurements: readonly PackagingMeasurement[]): PackagingMeasurement[] {
    if (!Number.isFinite(price)) return [];
    return measurements.flatMap((measurement) => {
        if (!Number.isFinite(measurement.value) || measurement.value <= 0) return [];
        const scales: Record<string, [string, number]> = {
            g: ['kg', 0.001],
            kg: ['kg', 1],
            ml: ['l', 0.001],
            cl: ['l', 0.01],
            l: ['l', 1],
            m3: ['m3', 1],
            pcs: ['pcs', 1],
            m2: ['m2', 1],
            mm: ['m', 0.001],
            cm: ['m', 0.01],
            m: ['m', 1],
            wh: ['kwh', 0.001],
            kwh: ['kwh', 1],
        };
        const scale = scales[normalizeMeasurementUnit(measurement.unit)];
        if (!scale) return [];
        const amount = measurement.value * scale[1];
        const value = price / amount;
        return amount > 0 && Number.isFinite(amount) && Number.isFinite(value) ? [{ kind: measurement.kind, value, unit: scale[0] }] : [];
    });
}

/** Convert a price per variable purchase unit to the same canonical rates as fixed package contents. */
export function packagingQuantityStandardRates(price: number, unit: string): PackagingMeasurement[] {
    if (!Number.isFinite(price)) return [];
    const normalized = normalizeMeasurementUnit(unit);
    const definition = PACKAGING_MEASUREMENTS.find((entry) => entry.kind !== 'count' && entry.units.includes(normalized));
    if (!definition) return [];
    return packagingStandardRates(price, [{ kind: definition.kind, value: 1, unit: normalized }]);
}

/** Number of target units in one source unit, or null for incompatible dimensions. */
export function packagingQuantityConversion(from: string, to: string): number | null {
    const source = packagingQuantityStandardRates(1, from)[0];
    const target = packagingQuantityStandardRates(1, to)[0];
    if (!source || !target || source.kind !== target.kind) return null;
    // Price comparisons intentionally display m³ separately, but volume units
    // are physically compatible: normalize their rates to litres for conversion.
    const sourceRate = source.value / (source.unit === 'm3' ? 1000 : 1);
    const targetRate = target.value / (target.unit === 'm3' ? 1000 : 1);
    return targetRate / sourceRate;
}

export interface PackagingPurchase {
    quantity: number;
    price: number;
    /** Basis of the numeric quantity and rate, independent of the current package selection. */
    quantityUnit?: string | null;
}

/** Reject conversions that cannot be stored at six-decimal rate precision without loss. */
export function convertPackagingPurchase(purchase: PackagingPurchase, to: string): Pick<PackagingPurchase, 'quantity' | 'price'> | null {
    if (!purchase.quantityUnit || !Number.isFinite(purchase.quantity) || purchase.quantity < 0 || !Number.isFinite(purchase.price)) return null;
    const factor = packagingQuantityConversion(purchase.quantityUnit, to);
    if (factor == null) return null;
    const quantity = Number((purchase.quantity * factor).toPrecision(15));
    const exactPrice = purchase.price / factor;
    const price = Number(exactPrice.toFixed(6));
    const originalTotal = purchase.quantity * purchase.price;
    const convertedTotal = quantity * price;
    if (![quantity, exactPrice, price, originalTotal, convertedTotal].every(Number.isFinite)) return null;
    if ((purchase.quantity !== 0 && quantity === 0) || (purchase.price !== 0 && exactPrice === 0)) return null;
    // Ignore binary floating-point noise, not meaningful decimal digits.
    if (Math.abs(price - exactPrice) > Math.abs(exactPrice) * Number.EPSILON * 8) return null;
    if (roundMoney(originalTotal) !== roundMoney(convertedTotal)) return null;
    return { quantity, price };
}

export function purchaseStandardRates(
    price: number,
    packaging: { quantityUnit?: string | null; measurements?: PackagingMeasurement[] },
): PackagingMeasurement[] {
    return packaging.quantityUnit ? packagingQuantityStandardRates(price, packaging.quantityUnit) : packagingStandardRates(price, packaging.measurements ?? []);
}

/** Quantities with different bases must not be added together. */
export function packagingQuantitySummary(lines: readonly { quantity: number; quantityUnit?: string | null }[]): string {
    const totals = new Map<string, number>();
    for (const line of lines) {
        const unit = line.quantityUnit ?? '';
        totals.set(unit, (totals.get(unit) ?? 0) + line.quantity);
    }
    return [...totals].map(([unit, quantity]) => `${Number(quantity.toFixed(6))}${unit ? ` ${measurementUnitLabel(unit)}` : ''}`).join(' · ');
}
