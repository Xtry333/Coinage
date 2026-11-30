import { DataSource } from 'typeorm';

import { Container } from '../entities/Container.entity';
import { ItemPackaging } from '../entities/ItemPackaging.entity';
import { PackagingMeasurementEntity } from '../entities/PackagingMeasurement.entity';
import { SharedContainersService } from './shared-containers.service';

describe('SharedContainersService', () => {
    let service: SharedContainersService;
    let container: Container;
    let repository: { findOne: jest.Mock; save: jest.Mock };
    let measurements: { delete: jest.Mock; create: jest.Mock; save: jest.Mock };
    let transaction: jest.Mock;
    let variants: ItemPackaging[];

    beforeEach(() => {
        container = Object.assign(new Container(), { id: 7, name: 'Can', weight: null, weightUnit: null, volume: 330, volumeUnit: 'ml', itemCount: 1 });
        repository = { findOne: jest.fn().mockResolvedValue(container), save: jest.fn(async (value) => value) };
        variants = [1, 2].map((itemId) =>
            Object.assign(new ItemPackaging(), {
                id: itemId + 10,
                itemId,
                containerId: 7,
                containedPackagingId: null,
                weight: null,
                weightUnit: null,
                volume: 330,
                volumeUnit: 'ml',
                itemCount: 1,
                isArchived: itemId === 2,
                measurements: [
                    { kind: 'volume', value: 330, unit: 'ml' },
                    { kind: 'count', value: 1, unit: 'pcs' },
                    { kind: 'coverage', value: 2, unit: 'm2' },
                ],
            }),
        );
        variants.push(Object.assign(new ItemPackaging(), { ...variants[0], id: 13, volume: 500 }));
        const packaging = {
            find: jest.fn(async ({ where }) =>
                variants.filter((entry) => Object.entries(where).every(([key, value]) => entry[key as keyof ItemPackaging] === value)),
            ),
        };
        measurements = {
            delete: jest.fn().mockResolvedValue({}),
            create: jest.fn((data) => Object.assign(new PackagingMeasurementEntity(), data)),
            save: jest.fn(async (data) => data),
        };
        const manager = {
            getRepository: (entity: unknown) => (entity === Container ? repository : entity === ItemPackaging ? packaging : measurements),
            query: jest.fn().mockResolvedValue([]),
        };
        transaction = jest.fn(async (callback) => callback(manager));
        service = new SharedContainersService({ transaction } as unknown as DataSource);
    });

    it('edits the existing shared definition without changing snapshots by default', async () => {
        const result = await service.update(7, { name: '  Tin  ', volume: 500 });
        expect(repository.findOne).toHaveBeenCalledWith({ where: { id: 7 }, lock: { mode: 'for_no_key_update' } });
        expect(container).toMatchObject({ id: 7, name: 'Tin', volume: 500, volumeUnit: 'ml', itemCount: 1 });
        expect(measurements.save).not.toHaveBeenCalled();
        expect(result.insertedId).toBe(7);
        expect(result.message).toContain('saved packaging sizes were not changed');
    });

    it.each([undefined, false, 'true'])('requires explicit acknowledgement for historical corrections: %p', async (acknowledgement) => {
        await expect(
            service.update(7, {
                volume: 500,
                correctMatchingPackaging: true,
                acknowledgeHistoricalImpact: acknowledgement as boolean,
            }),
        ).rejects.toThrow('Acknowledge');
        expect(transaction).not.toHaveBeenCalled();
    });

    it('corrects matching active and archived typed measurements while retaining additional measurements', async () => {
        const result = await service.update(7, { volume: 500, correctMatchingPackaging: true, acknowledgeHistoricalImpact: true });
        expect(measurements.delete.mock.calls).toEqual([[{ packagingId: 11 }], [{ packagingId: 12 }]]);
        expect(measurements.save).toHaveBeenCalledWith(
            expect.arrayContaining([
                expect.objectContaining({ kind: 'volume', value: 500, unit: 'ml' }),
                expect.objectContaining({ kind: 'coverage', value: 2, unit: 'm2' }),
            ]),
        );
        expect(result.message).toContain('2 matching packaging variants');
    });

    it('does not rewrite sizes for a name-only edit, even with correction opted in', async () => {
        await service.update(7, { name: 'Tin', correctMatchingPackaging: true, acknowledgeHistoricalImpact: true });
        expect(measurements.save).not.toHaveBeenCalled();
    });

    it.each([{ volume: -1 }, { volumeUnit: 'kg' }, { itemCount: 0.5 }, { name: 'a'.repeat(65) }])('rejects invalid edits without saving: %p', async (input) => {
        await expect(service.update(7, input)).rejects.toThrow();
        expect(repository.save).not.toHaveBeenCalled();
        expect(measurements.save).not.toHaveBeenCalled();
    });

    it('rejects malformed correction flags instead of treating strings as consent', async () => {
        await expect(service.update(7, { correctMatchingPackaging: 'false' as unknown as boolean })).rejects.toThrow();
        expect(transaction).not.toHaveBeenCalled();
    });

    it('rejects missing containers', async () => {
        repository.findOne.mockResolvedValue(null);
        await expect(service.update(99, { name: 'Missing' })).rejects.toThrow('Container not found');
        expect(repository.save).not.toHaveBeenCalled();
    });

    it('propagates measurement write failures to roll back the transaction', async () => {
        measurements.save.mockRejectedValue(new Error('Database failure'));
        await expect(service.update(7, { volume: 500, correctMatchingPackaging: true, acknowledgeHistoricalImpact: true })).rejects.toThrow('Database failure');
    });
});
