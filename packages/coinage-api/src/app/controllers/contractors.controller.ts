import { Body, Controller, Get, Post, Query, UseGuards } from '@nestjs/common';

import { BaseResponseDTO, ContractorDTO, CreateEditContractorDTO } from '@app/interfaces';

import { ContractorDao } from '../daos/contractor.dao';
import { Contractor } from '../entities/Contractor.entity';
import { AuthGuard } from '../services/auth.guard';

@UseGuards(AuthGuard)
@Controller('contractor')
export class ContractorController {
    public constructor(private readonly contractorDao: ContractorDao) {}

    @Get('list')
    public async getCategoryList(@Query('includeArchived') includeArchived?: string): Promise<ContractorDTO[]> {
        const contractors = (await this.contractorDao.getActive(includeArchived === 'true')).map(({ id, name, isArchived }) => ({
            id,
            name,
            isArchived,
        }));
        return contractors.sort((a, b) => a.name.localeCompare(b.name));
    }

    @Post('save')
    public async saveContractor(@Body() contractor: CreateEditContractorDTO): Promise<BaseResponseDTO> {
        const entity = new Contractor();

        if (contractor.id) {
            const result = await this.contractorDao.getById(contractor.id);
            if (!result) throw new Error('Id not found.');
            entity.id = result.id;
        }

        entity.name = contractor.name;
        if (typeof contractor.isArchived === 'boolean') entity.isArchived = contractor.isArchived;

        const inserted = await this.contractorDao.save(entity);

        return { insertedId: inserted.id };
    }
}
