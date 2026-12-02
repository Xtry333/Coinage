import { ConflictException } from '@nestjs/common';
import { DataSource, QueryFailedError } from 'typeorm';

import { calculatePackagingContents, ItemPackagingInput, ItemPackagingSaveInput, packagingLabel } from '@app/interfaces';

import { Item } from '../entities/Item.entity';
import { ItemPackaging } from '../entities/ItemPackaging.entity';
import { PackagingMeasurementEntity } from '../entities/PackagingMeasurement.entity';
import { TransferItem } from '../entities/TransferItem.entity';
import { ItemPackagingContents } from '../entities/views/ItemPackagingContents.view';
import { ItemPackagingService, toPackagingDTO, validatePackaging } from './item-packaging.service';

const input: ItemPackagingInput = {
    name: 'Can',
    weight: null,
    weightUnit: null,
    volume: 330,
    volumeUnit: 'ml',
    itemCount: 1,
    barcode: null,
};

describe('packaging validation', () => {
    it.each([
        { quantityUnit: '' },
        { quantityUnit: 'stone' },
        { quantityUnit: 7 },
        { quantityUnit: false },
        { quantityUnit: 'kg', measurements: [{ kind: 'mass', value: 500, unit: 'g' }] },
        { quantityUnit: 'kg', containedPackagingId: 1, containedCount: 2, measurements: [] },
    ])('rejects invalid or conflicting variable-quantity input: %p', (patch) => {
        expect(() => validatePackaging({ name: 'Loose', measurements: [], ...patch } as ItemPackagingInput)).toThrow();
    });

    it.each([
        { weight: 0, weightUnit: 'g' },
        { weight: -1, weightUnit: 'kg' },
        { volume: Infinity },
        { volume: NaN },
        { volume: '330' },
        { volumeUnit: 'kg' },
        { weight: null, weightUnit: 'g' },
        { volume: 330, volumeUnit: null },
        { itemCount: 1.5 },
        { itemCount: 0 },
        { itemCount: 2147483648 },
        { barcode: 'x'.repeat(65) },
        { isPreferred: 'yes' },
    ])('rejects invalid values: %p', (patch) => {
        expect(() => validatePackaging({ ...input, ...patch } as ItemPackagingInput)).toThrow();
    });

    it('allows weight, volume, count-only, and format-only packaging', () => {
        expect(() => validatePackaging(input)).not.toThrow();
        expect(() => validatePackaging({ ...input, itemCount: 2147483647 })).not.toThrow();
        expect(() => validatePackaging({ ...input, volume: null, volumeUnit: null, weight: 1, weightUnit: 'kg' })).not.toThrow();
        expect(() => validatePackaging({ ...input, volume: null, volumeUnit: null, itemCount: null })).not.toThrow();
    });

    it('rejects empty packaging and missing request bodies', () => {
        expect(() => validatePackaging({ ...input, name: undefined, volume: null, volumeUnit: null, itemCount: null })).toThrow();
        expect(() => validatePackaging(null as unknown as ItemPackagingInput)).toThrow();
    });

    it.each([
        { name: '' },
        { name: ' ' },
        { name: 'x'.repeat(65) },
        { containedPackagingId: 2, containedCount: 0 },
        { containedPackagingId: 2, containedCount: 1.5 },
        { containedPackagingId: 2, containedCount: 2147483648 },
        { containedCount: 24 },
        { containedPackagingId: 2, containedCount: 24, volume: 6, volumeUnit: 'l' },
    ])('rejects invalid names or manually supplied composite totals: %p', (patch) => {
        expect(() => validatePackaging({ ...input, ...patch })).toThrow();
    });

    it('ignores stale compatibility totals on an outer package with an authoritative empty measurement list', () => {
        expect(() => validatePackaging({ ...input, name: 'Box', containedPackagingId: 1, containedCount: 24, measurements: [] })).not.toThrow();
    });
});

describe('packaging response compatibility projections', () => {
    it('derives projections from measurement rows, never stale scalar fields', () => {
        const packaging = Object.assign(new ItemPackaging(), {
            id: 1,
            itemId: 10,
            name: 'Unknown package',
            measurements: [],
            volume: 500,
            volumeUnit: 'ml',
            itemCount: 1,
        });
        expect(toPackagingDTO(packaging)).toMatchObject({ measurements: [], volume: null, volumeUnit: null, itemCount: null });
        packaging.projectLegacyContents();
        expect(packaging).toMatchObject({ volume: null, volumeUnit: null, itemCount: null });
    });

    it('projects outer totals only from the derived measurement array while retaining the legacy structural count', () => {
        const packaging = Object.assign(new ItemPackaging(), {
            contents: Object.assign(new ItemPackagingContents(), {
                measurements: [{ kind: 'volume', value: 6, unit: 'l' }],
                itemCount: 24,
                volume: 999,
                volumeUnit: 'ml',
            }),
            measurements: [],
        });
        packaging.projectLegacyContents();
        expect(packaging).toMatchObject({ volume: 6, volumeUnit: 'l', itemCount: 24 });
        expect(toPackagingDTO(packaging)).toMatchObject({ measurements: [{ kind: 'volume', value: 6, unit: 'l' }], volume: 6, itemCount: 24 });
    });
});

describe('derived packaging contents', () => {
    const can: ItemPackagingInput = { ...input, name: 'Can', volume: 0.25, volumeUnit: 'l' };
    const box: ItemPackagingInput = { ...can, name: 'Box', volume: null, volumeUnit: null, itemCount: null, containedPackagingId: 1, containedCount: 24 };
    const pallet: ItemPackagingInput = { ...box, name: 'Pallet', containedPackagingId: 2, containedCount: 10 };
    const variants = new Map([
        [1, can],
        [2, box],
        [3, pallet],
    ]);

    it('calculates boxes and nested pallets without treating purchase quantity as a content count', () => {
        expect(calculatePackagingContents(box, variants)).toMatchObject({ volume: 6, volumeUnit: 'l', itemCount: 24 });
        expect(calculatePackagingContents(pallet, variants)).toMatchObject({ volume: 60, volumeUnit: 'l', itemCount: 240 });
        expect(can.volume).toBe(0.25);
        expect(packagingLabel({ ...box, ...calculatePackagingContents(box, variants), containedPackagingName: 'Can' })).toBe('Box · 24 × Can · 6 l');
    });

    it('detects cycles, missing children, and unsafe totals', () => {
        expect(() => calculatePackagingContents(box, new Map([[1, box]]))).toThrow('cycle');
        expect(() => calculatePackagingContents(box, new Map())).toThrow('same product');
        expect(() => calculatePackagingContents({ ...pallet, containedCount: 2147483647 }, new Map([[2, { ...can, itemCount: 2147483647 }]]))).toThrow(
            'too large',
        );
    });

    it.each([{ volume: 0 }, { volume: -0.25 }, { volume: NaN }, { weight: 0 }, { weight: -1 }, { itemCount: 0 }, { itemCount: -1 }])(
        'rejects non-positive or invalid derived contents: %p',
        (patch) => {
            expect(() => calculatePackagingContents(box, new Map([[1, { ...can, ...patch }]]))).toThrow();
        },
    );
});

describe('ItemPackagingService', () => {
    let service: ItemPackagingService;
    let variants: ItemPackaging[];
    let repository: {
        find: jest.Mock;
        findOneBy: jest.Mock;
        create: jest.Mock;
        save: jest.Mock;
        update: jest.Mock;
        exists: jest.Mock;
        delete: jest.Mock;
    };
    let items: { findOne: jest.Mock; exists: jest.Mock; update: jest.Mock };
    let measurements: { delete: jest.Mock; create: jest.Mock; save: jest.Mock };
    let transaction: jest.Mock;
    let usedIds: Set<number>;
    let transferItems: { exists: jest.Mock; createQueryBuilder: jest.Mock };

    beforeEach(() => {
        variants = [];
        usedIds = new Set();
        repository = {
            find: jest.fn(async ({ where }) => variants.filter((p) => Object.entries(where).every(([key, value]) => p[key as keyof ItemPackaging] === value))),
            findOneBy: jest.fn(
                async (where) => variants.find((p) => Object.entries(where).every(([key, value]) => p[key as keyof ItemPackaging] === value)) ?? null,
            ),
            create: jest.fn((data) => Object.assign(new ItemPackaging(), data)),
            save: jest.fn(async (data) => {
                const existing = variants.find((p) => p.id === data.id);
                if (existing) return Object.assign(existing, data);
                const saved = Object.assign(new ItemPackaging(), data, { id: variants.length + 1 });
                variants.push(saved);
                return saved;
            }),
            update: jest.fn(async (where, patch) => {
                for (const p of variants) {
                    if (typeof where === 'number' ? p.id === where : Object.entries(where).every(([key, value]) => p[key as keyof ItemPackaging] === value)) {
                        Object.assign(p, patch);
                    }
                }
            }),
            exists: jest.fn(async ({ where }) => variants.some((p) => Object.entries(where).every(([key, value]) => p[key as keyof ItemPackaging] === value))),
            delete: jest.fn(async ({ id, itemId }) => {
                const index = variants.findIndex((variant) => variant.id === id && variant.itemId === itemId);
                if (index >= 0) variants.splice(index, 1);
                return { affected: index >= 0 ? 1 : 0 };
            }),
        };
        items = {
            findOne: jest.fn().mockResolvedValue({ id: 10 }),
            exists: jest.fn().mockResolvedValue(true),
            update: jest.fn().mockResolvedValue({ affected: 1 }),
        };
        measurements = {
            delete: jest.fn().mockResolvedValue({}),
            create: jest.fn((data) => Object.assign(new PackagingMeasurementEntity(), data)),
            save: jest.fn(async (data) => data),
        };
        const usageQuery = {
            select: jest.fn().mockReturnThis(),
            distinct: jest.fn().mockReturnThis(),
            where: jest.fn().mockReturnThis(),
            andWhere: jest.fn().mockReturnThis(),
            getRawMany: jest.fn(async () => [...usedIds].map((packagingId) => ({ packagingId }))),
        };
        transferItems = {
            exists: jest.fn(async ({ where }) => usedIds.has(where.packagingId)),
            createQueryBuilder: jest.fn(() => usageQuery),
        };
        const manager = {
            getRepository: (entity: unknown) =>
                entity === Item ? items : entity === PackagingMeasurementEntity ? measurements : entity === TransferItem ? transferItems : repository,
        };
        transaction = jest.fn(async (callback) => callback(manager));
        service = new ItemPackagingService({ ...manager, transaction } as unknown as DataSource);
    });

    it('supports multiple sizes per product and the same format across products', async () => {
        const first = await service.save(10, input);
        const second = await service.save(10, { ...input, volume: 500 });
        const otherProduct = await service.save(20, { ...input, weight: 400, weightUnit: 'g', volume: null, volumeUnit: null });
        expect(first.name).toBe(second.name);
        expect(first.name).toBe(otherProduct.name);
        expect(first.id).not.toBe(second.id);
        expect(first.volume).toBe(330);
        expect(otherProduct.weight).toBe(400);
        expect(first).not.toHaveProperty('containerId');
        expect(items.findOne).toHaveBeenCalledWith({ where: { id: 10 }, lock: { mode: 'pessimistic_write' }, loadEagerRelations: false });
    });

    it('saves normalized variable units without inventing a fixed measurement and versions basis changes', async () => {
        const original = await service.save(10, { name: 'Loose', quantityUnit: ' KG ', measurements: [] });
        expect(original).toMatchObject({ quantityUnit: 'kg', measurements: [], weight: null, volume: null, itemCount: null });
        expect((await service.list(10))[0].quantityUnit).toBe('kg');
        await expect(
            service.save(
                10,
                {
                    name: 'Loose',
                    quantityUnit: 'g',
                    measurements: [],
                    correctExistingPackaging: true,
                    acknowledgeHistoricalImpact: true,
                },
                original.id,
            ),
        ).rejects.toThrow('replacement');
        const replacement = await service.save(10, { name: 'Loose g', quantityUnit: 'g', measurements: [] }, original.id);
        expect(replacement).toMatchObject({ quantityUnit: 'g', isArchived: false });
        expect(variants[0]).toMatchObject({ quantityUnit: 'kg', isArchived: true });
        await expect(service.save(10, { name: 'Box', containedPackagingId: replacement.id, containedCount: 2, measurements: [] })).rejects.toThrow(
            'cannot be contained',
        );
    });

    it('stores optional coverage and pieces as typed rows, without fixed sizing columns', async () => {
        const tiles = await service.save(10, {
            name: 'Tile box',
            measurements: [
                { kind: 'coverage', value: 1.44, unit: 'm²' },
                { kind: 'count', value: 8, unit: 'ks' },
            ],
        });
        expect(tiles.measurements).toEqual([
            { kind: 'count', value: 8, unit: 'pcs' },
            { kind: 'coverage', value: 1.44, unit: 'm2' },
        ]);
        expect(tiles).toMatchObject({ weight: null, volume: null, itemCount: 8 });
        expect(measurements.save).toHaveBeenCalledWith(
            expect.arrayContaining([expect.objectContaining({ packagingId: tiles.id, kind: 'coverage', value: 1.44, unit: 'm2' })]),
        );
        expect(repository.create.mock.calls[0][0]).not.toHaveProperty('weight');
        const pallet = await service.save(10, { name: 'Pallet', containedPackagingId: tiles.id, containedCount: 10 });
        expect(pallet.measurements?.find((measurement) => measurement.kind === 'count')?.value).toBe(80);
        expect(pallet.measurements?.find((measurement) => measurement.kind === 'coverage')?.value).toBeCloseTo(14.4);
    });

    it('allows named packages with no measurements and treats an explicit empty list as authoritative', async () => {
        const saved = await service.save(10, { ...input, name: 'Luzem', measurements: [] });
        expect(saved.measurements).toEqual([]);
        expect(saved).toMatchObject({ weight: null, volume: null, itemCount: null });
        expect(measurements.save).not.toHaveBeenCalled();
    });

    it.each(
        [
            null,
            [{ kind: 'coverage', value: 1, unit: 'kg' }],
            [{ kind: 'coverage', value: 0, unit: 'm2' }],
            [{ kind: 'energy', value: Infinity, unit: 'kwh' }],
            [{ kind: 'count', value: 1.5, unit: 'pcs' }],
            [
                { kind: 'coverage', value: 1, unit: 'm2' },
                { kind: 'coverage', value: 2, unit: 'm2' },
            ],
            [{ kind: 'unknown', value: 1, unit: 'm' }],
        ].map((value) => [value]),
    )('rejects malformed typed measurements before entering a transaction: %p', async (value) => {
        await expect(service.save(10, { name: 'Invalid', measurements: value } as ItemPackagingSaveInput)).rejects.toThrow();
        expect(transaction).not.toHaveBeenCalled();
    });

    it('updates the item edit timestamp when packaging is saved or its state changes', async () => {
        const variant = await service.save(10, input);
        expect(items.update).toHaveBeenCalledWith({ id: 10 }, { editedDate: expect.any(Date) });

        items.update.mockClear();
        await service.setState(10, variant.id, 'archive');
        expect(items.update).toHaveBeenCalledWith({ id: 10 }, { editedDate: expect.any(Date) });
    });

    it('replaces sizes without rewriting the old variant referenced by purchases', async () => {
        const original = await service.save(10, { ...input, isPreferred: true });
        const replacement = await service.save(10, { ...input, volume: 500 }, original.id);
        expect(replacement.id).not.toBe(original.id);
        expect(replacement.isPreferred).toBe(true);
        expect(variants[0]).toMatchObject({ volume: 330, isArchived: true, isPreferred: false });
        expect(variants[1]).toMatchObject({ volume: 500, isArchived: false });
        for (const [, patch] of repository.update.mock.calls) {
            expect(patch).not.toHaveProperty('volume');
            expect(patch).not.toHaveProperty('weight');
            expect(patch).not.toHaveProperty('containerId');
        }
    });

    it('corrects a current package in place only with explicit consent, without changing other products', async () => {
        const original = await service.save(10, { ...input, isPreferred: true });
        const other = await service.save(20, input);
        const corrected = await service.save(
            10,
            { ...input, name: '  Corrected can  ', volume: 350, correctExistingPackaging: true, acknowledgeHistoricalImpact: true },
            original.id,
        );
        expect(corrected).toMatchObject({ id: original.id, name: 'Corrected can', volume: 350, isPreferred: true, isArchived: false });
        expect(variants).toHaveLength(2);
        expect(variants.find((p) => p.id === other.id)).toMatchObject({ name: 'Can', volume: 330 });
    });

    it('corrects archived packages without reactivating them or taking preference from the current package', async () => {
        const original = await service.save(10, { ...input, isPreferred: true });
        const current = await service.save(10, { ...input, volume: 500 }, original.id);
        await expect(service.save(10, input, original.id)).rejects.toThrow('archived');
        const corrected = await service.save(
            10,
            { ...input, name: 'Old can', volume: 350, isPreferred: true, correctExistingPackaging: true, acknowledgeHistoricalImpact: true },
            original.id,
        );
        expect(corrected).toMatchObject({ id: original.id, name: 'Old can', volume: 350, isArchived: true, isPreferred: false });
        expect(variants.find((p) => p.id === current.id)).toMatchObject({ volume: 500, isPreferred: true, isArchived: false });
        expect(variants).toHaveLength(2);
    });

    it.each([
        { correctExistingPackaging: true },
        { correctExistingPackaging: true, acknowledgeHistoricalImpact: false },
        { correctExistingPackaging: true, acknowledgeHistoricalImpact: 'true' },
        { correctExistingPackaging: 'true', acknowledgeHistoricalImpact: true },
        { correctExistingPackaging: null, acknowledgeHistoricalImpact: true },
    ])('rejects missing consent or invalid correction options before changing anything: %p', async (options) => {
        const original = await service.save(10, input);
        transaction.mockClear();
        await expect(service.save(10, { ...input, ...options } as ItemPackagingSaveInput, original.id)).rejects.toThrow();
        expect(transaction).not.toHaveBeenCalled();
        expect(variants[0]).toMatchObject({ volume: 330, isArchived: false });
    });

    it('requires an existing package from the same product for corrections', async () => {
        const original = await service.save(20, input);
        const correction = { ...input, correctExistingPackaging: true, acknowledgeHistoricalImpact: true };
        await expect(service.save(10, correction)).rejects.toThrow('existing package');
        await expect(service.save(10, correction, original.id)).rejects.toThrow('not found');
        await expect(service.save(20, correction, 999)).rejects.toThrow('not found');
        expect(variants).toHaveLength(1);
    });

    it('limits preference changes to one product and retains archived variants', async () => {
        const first = await service.save(10, { ...input, isPreferred: true });
        const second = await service.save(10, { ...input, volume: 500 });
        await service.save(20, { ...input, isPreferred: true });
        await service.setState(10, second.id, 'prefer');
        expect(variants.filter((p) => p.isPreferred).map((p) => p.itemId)).toEqual([10, 20]);
        expect(variants[0].isPreferred).toBe(false);
        await service.setState(10, first.id, 'archive');
        expect((await service.list(10)).find((p) => p.id === first.id)?.isArchived).toBe(true);
    });

    it('unarchives a historical package in place without replacing the preferred package', async () => {
        const original = await service.save(10, { ...input, isPreferred: true });
        const replacement = await service.save(10, { ...input, volume: 500 }, original.id);
        usedIds.add(original.id);
        items.update.mockClear();

        await expect(service.setState(20, original.id, 'unarchive')).rejects.toThrow('Packaging variant not found');
        await service.setState(10, original.id, 'unarchive');

        expect(await service.list(10)).toEqual([
            { ...original, isPreferred: false, isArchived: false, canDelete: false },
            { ...replacement, canDelete: true },
        ]);
        expect(items.update).toHaveBeenCalledTimes(1);
        expect(items.update).toHaveBeenCalledWith({ id: 10 }, { editedDate: expect.any(Date) });

        await service.setState(10, original.id, 'unarchive');
        await service.setState(10, replacement.id, 'unarchive');
        expect(variants.find((variant) => variant.id === replacement.id)?.isPreferred).toBe(true);
        expect(items.update).toHaveBeenCalledTimes(1);
    });

    it('does not let one product edit, prefer, or assign another product’s variant', async () => {
        const variant = await service.save(20, input);
        await expect(service.save(10, input, variant.id)).rejects.toThrow('not found');
        await expect(service.setState(10, variant.id, 'prefer')).rejects.toThrow('not found');
        await expect(service.resolve(10, variant.id)).rejects.toThrow('does not belong');
    });

    it('allows historical archived selections and preserves omitted selections on existing lines', async () => {
        const variant = await service.save(10, input);
        await service.setState(10, variant.id, 'archive');
        expect((await service.resolve(10, variant.id))?.id).toBe(variant.id);
        const previous = Object.assign(new TransferItem(), { itemId: 10, packagingId: variant.id });
        expect((await service.resolve(10, undefined, previous))?.id).toBe(variant.id);
        expect(await service.resolve(10, null, previous)).toBeNull();
        expect(await service.resolve(20, undefined, previous)).toBeNull();
    });

    it('leaves new unspecified purchases loose without inferring a size', async () => {
        expect(await service.resolve(10, undefined)).toBeNull();
        expect(transaction).not.toHaveBeenCalled();
        expect(repository.save).not.toHaveBeenCalled();
    });

    it('validates before entering a transaction and checks catalog references', async () => {
        await expect(service.save(10, { ...input, volume: -5 })).rejects.toThrow();
        expect(transaction).not.toHaveBeenCalled();
        items.findOne.mockResolvedValue(null);
        await expect(service.save(999, input)).rejects.toThrow('Item not found');
    });

    it('stores trimmed product-specific packaging names without a legacy reference', async () => {
        const can = await service.save(10, { ...input, name: '  Slim can  ' });
        const result = await service.list(10);
        expect(result.find((p) => p.id === can.id)?.name).toBe('Slim can');
        expect(result.find((p) => p.id === can.id)).not.toHaveProperty('containerName');
    });

    it('offers deletion only for variants without transfer or containing-package references, including archived references', async () => {
        const used = await service.save(10, input);
        const inner = await service.save(10, input);
        const outer = await service.save(10, { name: 'Box', containedPackagingId: inner.id, containedCount: 2, measurements: [] });
        const unused = await service.save(10, input);
        usedIds.add(used.id);
        await service.setState(10, outer.id, 'archive');
        await service.setState(10, unused.id, 'archive');

        const listed = await service.list(10);
        expect(listed.find((variant) => variant.id === used.id)?.canDelete).toBe(false);
        expect(listed.find((variant) => variant.id === inner.id)?.canDelete).toBe(false);
        expect(listed.find((variant) => variant.id === outer.id)?.canDelete).toBe(true);
        expect(listed.find((variant) => variant.id === unused.id)?.canDelete).toBe(true);
        const query = transferItems.createQueryBuilder.mock.results[0].value;
        expect(query.where).toHaveBeenCalledWith('line.itemId = :itemId', { itemId: 10 });
        expect(query.distinct).toHaveBeenCalledWith(true);
    });

    it.each([false, true])('deletes an unused variant (archived: %s) and updates its item timestamp', async (archived) => {
        const variant = await service.save(10, input);
        if (archived) await service.setState(10, variant.id, 'archive');
        items.update.mockClear();

        await service.delete(10, variant.id);

        expect(repository.delete).toHaveBeenCalledWith({ id: variant.id, itemId: 10 });
        expect(variants).toEqual([]);
        expect(items.update).toHaveBeenCalledWith({ id: 10 }, { editedDate: expect.any(Date) });
    });

    it('rechecks transfer usage at deletion time instead of trusting an earlier listing', async () => {
        const variant = await service.save(10, input);
        expect((await service.list(10))[0].canDelete).toBe(true);
        usedIds.add(variant.id);
        items.update.mockClear();

        await expect(service.delete(10, variant.id)).rejects.toBeInstanceOf(ConflictException);

        expect(repository.delete).not.toHaveBeenCalled();
        expect(items.update).not.toHaveBeenCalled();
        expect(variants).toHaveLength(1);
        expect((await service.list(10))[0].canDelete).toBe(false);
    });

    it('retains contained packages until their containing packages have been removed', async () => {
        const inner = await service.save(10, input);
        const outer = await service.save(10, { name: 'Box', containedPackagingId: inner.id, containedCount: 2, measurements: [] });

        await expect(service.delete(10, inner.id)).rejects.toBeInstanceOf(ConflictException);
        expect(repository.delete).not.toHaveBeenCalled();
        await service.delete(10, outer.id);
        expect(variants.map((variant) => variant.id)).toEqual([inner.id]);
        expect((await service.list(10))[0].canDelete).toBe(true);
    });

    it('rejects missing variants, other products and missing items without deleting anything', async () => {
        const variant = await service.save(20, input);
        await expect(service.delete(10, variant.id)).rejects.toThrow('Packaging variant not found');
        await expect(service.delete(20, 999)).rejects.toThrow('Packaging variant not found');
        items.findOne.mockResolvedValue(null);
        await expect(service.delete(999, variant.id)).rejects.toThrow('Item not found');
        expect(repository.delete).not.toHaveBeenCalled();
    });

    it('translates a concurrent foreign-key reference into a conflict rather than an internal error', async () => {
        const variant = await service.save(10, input);
        repository.delete.mockRejectedValueOnce(
            new QueryFailedError('DELETE FROM product_packaging', [], Object.assign(new Error('Referenced package'), { code: '23503' })),
        );
        items.update.mockClear();

        await expect(service.delete(10, variant.id)).rejects.toBeInstanceOf(ConflictException);

        expect(items.update).not.toHaveBeenCalled();
        expect(variants).toHaveLength(1);
    });

    it('does not mask unrelated database failures as usage conflicts', async () => {
        const variant = await service.save(10, input);
        const error = new Error('Database unavailable');
        repository.delete.mockRejectedValueOnce(error);
        await expect(service.delete(10, variant.id)).rejects.toBe(error);
    });

    it('creates named boxes containing a specific can version and derives totals', async () => {
        const can = await service.save(10, { ...input, name: 'Can', volume: 0.25, volumeUnit: 'l' });
        const box = await service.save(10, {
            ...input,
            name: 'Box',
            volume: null,
            volumeUnit: null,
            itemCount: null,
            containedPackagingId: can.id,
            containedCount: 24,
        });
        expect(box).toMatchObject({
            name: 'Box',
            containedPackagingId: can.id,
            containedPackagingName: 'Can',
            volume: 6,
            volumeUnit: 'l',
            itemCount: 24,
            nestingDepth: 2,
        });
        expect(variants[1]).toMatchObject({ weight: null, volume: null, itemCount: null, containedCount: 24 });
    });

    it('rejects containment of another product, itself, or an ancestor when replacing a variant', async () => {
        const can = await service.save(10, { ...input, name: 'Can' });
        const outer: ItemPackagingInput = {
            ...input,
            name: 'Box',
            volume: null,
            volumeUnit: null,
            itemCount: null,
            containedPackagingId: can.id,
            containedCount: 24,
        };
        await expect(service.save(20, outer)).rejects.toThrow('same product');
        await expect(service.save(10, outer, can.id)).rejects.toThrow('itself');
        const box = await service.save(10, outer);
        await expect(service.save(10, { ...outer, containedPackagingId: box.id }, can.id)).rejects.toThrow('cycle');
    });

    it('corrects a composite package count in place and returns its recalculated contents', async () => {
        const can = await service.save(10, input);
        const outer = { ...input, name: 'Box', volume: null, volumeUnit: null, itemCount: null, containedPackagingId: can.id, containedCount: 24 };
        const box = await service.save(10, outer);
        const corrected = await service.save(10, { ...outer, containedCount: 30, correctExistingPackaging: true, acknowledgeHistoricalImpact: true }, box.id);
        expect(corrected).toMatchObject({ id: box.id, containedPackagingId: can.id, containedCount: 30, volume: 9900, itemCount: 30, nestingDepth: 2 });
        expect(variants).toHaveLength(2);
        expect(variants[1]).toMatchObject({ volume: null, itemCount: null, containedCount: 30 });
    });

    it('rejects corrections that introduce cycles or overflow an existing outer package', async () => {
        const can = await service.save(10, input);
        const outer = { ...input, volume: null, volumeUnit: null, itemCount: null, containedPackagingId: can.id, containedCount: 100000 };
        let current = await service.save(10, outer);
        current = await service.save(10, { ...outer, containedPackagingId: current.id });
        const correction = { correctExistingPackaging: true, acknowledgeHistoricalImpact: true };
        await expect(service.save(10, { ...outer, ...correction, containedPackagingId: current.id }, can.id)).rejects.toThrow('cycle');
        await expect(service.save(10, { ...input, ...correction, itemCount: 2147483647 }, can.id)).rejects.toThrow('too large');
        expect(variants[0]).toMatchObject({ itemCount: 1, containedPackagingId: null });
    });

    it('rejects corrections that would push an existing ancestor beyond 32 nesting levels', async () => {
        const can = await service.save(10, input);
        const outer = { ...input, volume: null, volumeUnit: null, itemCount: null, containedPackagingId: can.id, containedCount: 1 };
        let current = can;
        for (let depth = 2; depth <= 32; depth++) {
            current = await service.save(10, { ...outer, containedPackagingId: current.id });
        }
        const another = await service.save(10, input);
        await expect(
            service.save(10, { ...outer, containedPackagingId: another.id, correctExistingPackaging: true, acknowledgeHistoricalImpact: true }, can.id),
        ).rejects.toThrow('32 levels');
        expect(variants[0].containedPackagingId).toBeNull();
    });
});
