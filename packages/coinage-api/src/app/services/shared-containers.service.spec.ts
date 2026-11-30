import { DataSource } from 'typeorm';

import { Container } from '../entities/Container.entity';
import { SharedContainersService, validateContainerFormat } from './shared-containers.service';

describe('shared format names', () => {
    let service: SharedContainersService;
    let container: Container;
    let repository: { findOne: jest.Mock; save: jest.Mock };
    let transaction: jest.Mock;

    beforeEach(() => {
        container = Object.assign(new Container(), { id: 7, name: 'Can' });
        repository = { findOne: jest.fn().mockResolvedValue(container), save: jest.fn(async (value) => value) };
        transaction = jest.fn(async (callback) => callback({ getRepository: () => repository }));
        service = new SharedContainersService({ transaction } as unknown as DataSource);
    });

    it('only updates the shared name without accessing or changing packaging measurements', async () => {
        const result = await service.update(7, { name: '  Tin  ' });
        expect(repository.findOne).toHaveBeenCalledWith({ where: { id: 7 }, lock: { mode: 'for_no_key_update' } });
        expect(container.name).toBe('Tin');
        expect(result.message).toContain('measurements are unchanged');
    });

    it.each([{ weight: 1 }, { weightUnit: 'kg' }, { volume: 1 }, { volumeUnit: 'l' }, { itemCount: 1 }])(
        'rejects retired size input before writing: %p',
        async (input) => {
            await expect(service.update(7, input)).rejects.toThrow('product packaging measurements');
            expect(transaction).not.toHaveBeenCalled();
        },
    );

    it.each([true, 'true', 'false'])('rejects retired shared correction mode %p', async (flag) => {
        await expect(service.update(7, { correctMatchingPackaging: flag as boolean })).rejects.toThrow('corrections are retired');
        expect(transaction).not.toHaveBeenCalled();
    });

    it('accepts harmless null legacy placeholders from older name-only clients', async () => {
        await expect(service.update(7, { name: 'Tin', weight: null, volume: null, itemCount: null })).resolves.toMatchObject({ insertedId: 7 });
    });

    it.each([null, [], { name: 'a'.repeat(65) }, { name: ' ' }])('validates creation and update payloads: %p', (input) => {
        expect(() => validateContainerFormat(input as { name: string })).toThrow();
    });

    it('rejects missing formats', async () => {
        repository.findOne.mockResolvedValue(null);
        await expect(service.update(99, { name: 'Missing' })).rejects.toThrow('Container not found');
        expect(repository.save).not.toHaveBeenCalled();
    });
});
