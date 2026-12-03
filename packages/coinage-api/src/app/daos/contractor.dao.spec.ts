import { Test, TestingModule } from '@nestjs/testing';

import { ContractorDao } from './contractor.dao';

describe('ContractorDao', () => {
    let dao: ContractorDao;
    const findBy = jest.fn().mockResolvedValue([]);

    beforeEach(async () => {
        const module: TestingModule = await Test.createTestingModule({
            providers: [
                ContractorDao,
                {
                    provide: 'ContractorRepository',
                    useValue: { findBy },
                },
            ],
        }).compile();

        dao = module.get(ContractorDao);
    });

    it('should be created', async () => {
        expect(dao).toBeTruthy();
    });

    it('serves active unarchived contractors by default and includes archived contractors for history', async () => {
        await dao.getActive();
        expect(findBy).toHaveBeenLastCalledWith({ isActive: true, isArchived: false });
        await dao.getActive(true);
        expect(findBy).toHaveBeenLastCalledWith([{ isActive: true }, { isArchived: true }]);
    });
});
