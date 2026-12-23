import { ConflictException, NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { QueryFailedError } from 'typeorm';

import { PartialProvider } from '../../test/partial-provider';
import { AuthService } from '../auth/auth.service';
import { ContractorDao } from '../daos/contractor.dao';
import { UserDao } from '../daos/user.dao';
import { Contractor } from '../entities/Contractor.entity';
import { AuthGuard } from '../services/auth.guard';
import { ContractorController } from './contractors.controller';

function makeContractor(id: number, name: string): Contractor {
    const c = new Contractor();
    c.id = id;
    c.name = name;
    return c;
}

describe('ContractorController', () => {
    let controller: ContractorController;
    let contractorDao: any;

    beforeEach(async () => {
        contractorDao = {
            getActive: jest.fn(),
            deleteIfUnused: jest.fn(),
            getById: jest.fn(),
            save: jest.fn(),
        };

        const contractorDaoProvider: PartialProvider<ContractorDao> = {
            provide: ContractorDao,
            useValue: contractorDao,
        };

        const authGuardProvider: PartialProvider<AuthGuard> = {
            provide: AuthGuard,
            useValue: { canActivate: jest.fn(() => Promise.resolve(true)) },
        };

        const userDaoProvider: PartialProvider<UserDao> = {
            provide: UserDao,
            useValue: {},
        };

        const authServiceProvider: PartialProvider<AuthService> = {
            provide: AuthService,
            useValue: {},
        };

        const module: TestingModule = await Test.createTestingModule({
            controllers: [ContractorController],
            providers: [contractorDaoProvider, authGuardProvider, userDaoProvider, authServiceProvider],
        }).compile();

        controller = module.get<ContractorController>(ContractorController);
    });

    describe('deleteContractor', () => {
        it('returns success only when a row was deleted', async () => {
            contractorDao.deleteIfUnused.mockResolvedValue({ affected: 1 });
            await expect(controller.deleteContractor(8)).resolves.toEqual({ message: 'Contractor deleted.' });
            expect(contractorDao.deleteIfUnused).toHaveBeenCalledWith(8);
        });

        it('distinguishes a contractor with transfers from a missing contractor', async () => {
            contractorDao.deleteIfUnused.mockResolvedValue({ affected: 0 });
            contractorDao.getById.mockResolvedValueOnce(makeContractor(8, 'Store')).mockRejectedValueOnce(new NotFoundException());
            await expect(controller.deleteContractor(8)).rejects.toThrow(ConflictException);
            await expect(controller.deleteContractor(9)).rejects.toThrow(NotFoundException);
        });

        it.each(['23001', '23503'])('returns a conflict if the foreign key blocks deletion (%s)', async (code) => {
            const error = new QueryFailedError('DELETE', [], Object.assign(new Error(), { code }));
            contractorDao.deleteIfUnused.mockRejectedValue(error);
            await expect(controller.deleteContractor(8)).rejects.toThrow(ConflictException);
        });
    });

    describe('getCategoryList', () => {
        it('returns active contractors mapped to DTOs sorted alphabetically by name', async () => {
            const contractors = [makeContractor(1, 'Zebra Corp'), makeContractor(2, 'Alpha Inc'), makeContractor(3, 'Midpoint LLC')];
            contractorDao.getActive!.mockResolvedValue(contractors);

            const result = await controller.getCategoryList();

            expect(result).toHaveLength(3);
            expect(result[0].name).toBe('Alpha Inc');
            expect(result[1].name).toBe('Midpoint LLC');
            expect(result[2].name).toBe('Zebra Corp');
        });

        it('returns archive status when archived contractors are requested for filtering', async () => {
            contractorDao.getActive!.mockResolvedValue([Object.assign(makeContractor(5, 'Test Corp'), { isArchived: true })]);

            const result = await controller.getCategoryList('true');

            expect(contractorDao.getActive).toHaveBeenCalledWith(true);
            expect(result[0]).toEqual({ id: 5, name: 'Test Corp', isArchived: true });
        });

        it('returns empty array when no active contractors exist', async () => {
            contractorDao.getActive!.mockResolvedValue([]);

            const result = await controller.getCategoryList();

            expect(result).toEqual([]);
        });
    });

    describe('saveContractor', () => {
        it('creates a new contractor when no id is provided', async () => {
            const saved = makeContractor(10, 'New Contractor');
            contractorDao.save!.mockResolvedValue(saved);

            const result = await controller.saveContractor({ name: 'New Contractor' } as any);

            expect(contractorDao.getById).not.toHaveBeenCalled();
            expect(contractorDao.save).toHaveBeenCalled();
            expect(result.insertedId).toBe(10);
        });

        it('updates an existing contractor when id is provided', async () => {
            const existing = makeContractor(5, 'Old Name');
            const saved = makeContractor(5, 'Updated Name');
            contractorDao.getById!.mockResolvedValue(existing);
            contractorDao.save!.mockResolvedValue(saved);

            const result = await controller.saveContractor({ id: 5, name: 'Updated Name' } as any);

            expect(contractorDao.getById).toHaveBeenCalledWith(5);
            expect(result.insertedId).toBe(5);
        });

        it('sets the name on the entity before saving', async () => {
            const existing = makeContractor(5, 'Old Name');
            contractorDao.getById!.mockResolvedValue(existing);
            contractorDao.save!.mockImplementation(async (e: Contractor) => e as Contractor);

            await controller.saveContractor({ id: 5, name: 'New Name' } as any);

            const savedEntity = contractorDao.save!.mock.calls[0][0] as Contractor;
            expect(savedEntity.name).toBe('New Name');
        });

        it('changes the archive flag only when it is provided', async () => {
            const existing = Object.assign(makeContractor(5, 'Store'), { isArchived: true });
            contractorDao.getById.mockResolvedValue(existing);
            contractorDao.save.mockResolvedValue(existing);

            await controller.saveContractor({ id: 5, name: 'Store', isArchived: true });
            expect(contractorDao.save).toHaveBeenLastCalledWith(expect.objectContaining({ id: 5, isArchived: true }));
            await controller.saveContractor({ id: 5, name: 'Renamed store' });
            expect(contractorDao.save.mock.lastCall[0].isArchived).toBeUndefined();
            await controller.saveContractor({ id: 5, name: 'Renamed store', isArchived: false });
            expect(contractorDao.save).toHaveBeenLastCalledWith(expect.objectContaining({ id: 5, isArchived: false }));
        });

        it('throws an error when id is provided but contractor not found', async () => {
            contractorDao.getById!.mockResolvedValue(null as any);

            await expect(controller.saveContractor({ id: 99, name: 'Missing' } as any)).rejects.toThrow('Id not found.');
        });
    });
});
