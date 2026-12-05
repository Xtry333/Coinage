import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, Equal, InsertResult, Repository } from 'typeorm';

import { Receipt } from '../entities/Receipt.entity';
import { TemplateNameMapperService } from '../services/template-name-mapper.service';
import { BaseDao } from './base.dao';

@Injectable()
export class ReceiptDao extends BaseDao {
    public constructor(
        @InjectRepository(Receipt) private readonly receiptRepository: Repository<Receipt>,
        private readonly templateNameMapperService: TemplateNameMapperService,
        private readonly dataSource: DataSource,
    ) {
        super();
    }

    public async getById(id: number): Promise<Receipt> {
        let receipt = await this.receiptRepository.findOne({
            where: { id: Equal(id) },
            order: {
                transfers: {
                    date: 'DESC',
                    description: 'ASC',
                },
            },
        });
        receipt = this.validateNotNullById(Receipt.name, id, receipt);

        this.templateNameMapperService.mapTransfersTemplateNames(receipt.transfers);
        return receipt;
    }

    public getAll() {
        return this.dataSource.getRepository(Receipt).find({ order: { date: 'DESC', id: 'DESC' } });
    }

    public async insert(receipt: Receipt): Promise<InsertResult> {
        return await this.dataSource.getRepository(Receipt).insert(receipt);
    }

    public async save(receipt: Receipt, manager?: EntityManager): Promise<Receipt> {
        return await (manager ?? this.dataSource).getRepository(Receipt).save(receipt);
    }

    public withConfirmationLock<T>(id: number, operation: (receipt: Receipt, manager: EntityManager) => Promise<T>): Promise<T> {
        return this.dataSource.transaction(async (manager) => {
            const receipt = await manager.getRepository(Receipt).findOne({
                where: { id },
                loadEagerRelations: false,
                lock: { mode: 'pessimistic_write' },
            });
            return operation(this.validateNotNullById(Receipt.name, id, receipt), manager);
        });
    }
}
