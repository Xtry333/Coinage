import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import { ItemsWithPackaging } from '../entities/views/ItemsWithPackaging.view';
import { BaseDao } from './base.dao';

@Injectable()
export class ItemsWithPackagingDao extends BaseDao {
    public constructor(@InjectRepository(ItemsWithPackaging) private readonly itemsWithPackagingRepository: Repository<ItemsWithPackaging>) {
        super();
    }

    public async getPackagingForItem(itemId: number): Promise<ItemsWithPackaging[]> {
        return this.itemsWithPackagingRepository.find({
            where: { itemId },
            order: { packagingName: 'ASC' },
        });
    }
}
