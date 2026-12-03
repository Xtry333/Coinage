import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DeleteResult, EntityManager, Equal, Repository, UpdateResult } from 'typeorm';

import { BaseDao } from './base.dao';
import { Contractor } from '../entities/Contractor.entity';

@Injectable()
export class ContractorDao extends BaseDao {
    public constructor(@InjectRepository(Contractor) private readonly contractorRepository: Repository<Contractor>) {
        super();
    }

    public async getById(id: number, manager?: EntityManager): Promise<Contractor> {
        const contractor = await (manager?.getRepository(Contractor) ?? this.contractorRepository).findOneBy({ id: Equal(id) });
        return this.validateNotNullById(Contractor.name, id, contractor);
    }

    public async getActive(includeArchived = false): Promise<Contractor[]> {
        return this.contractorRepository.findBy(includeArchived ? [{ isActive: true }, { isArchived: true }] : { isActive: true, isArchived: false });
    }

    public async setActive(id: number, value: boolean): Promise<UpdateResult> {
        return await this.contractorRepository.update({ id: Equal(id) }, { isActive: value });
    }

    public async save(contractor: Contractor): Promise<Contractor> {
        return this.contractorRepository.save(contractor);
    }

    public async deleteById(id: number): Promise<DeleteResult> {
        return await this.contractorRepository.delete({ id: Equal(id) });
    }
}
