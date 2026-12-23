import { Body, ConflictException, Controller, Delete, Get, Param, ParseIntPipe, Post, Query, UseGuards } from '@nestjs/common';
import { QueryFailedError } from 'typeorm';

import { BaseResponseDTO, ContractorDTO, ContractorUsageDTO, CreateEditContractorDTO } from '@app/interfaces';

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

    @Get('usage')
    public getUsage(): Promise<ContractorUsageDTO[]> {
        return this.contractorDao.getUsage();
    }

    @Delete(':id')
    public async deleteContractor(@Param('id', ParseIntPipe) id: number): Promise<BaseResponseDTO> {
        try {
            const result = await this.contractorDao.deleteIfUnused(id);
            if (result.affected) return { message: 'Contractor deleted.' };
        } catch (error) {
            // A transfer can be assigned between the conditional delete and the foreign key check.
            if (!(error instanceof QueryFailedError) || !['23001', '23503'].includes(error.driverError.code)) throw error;
            throw new ConflictException('This contractor is still in use.');
        }
        await this.contractorDao.getById(id);
        throw new ConflictException('This contractor has transfers and cannot be deleted.');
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
