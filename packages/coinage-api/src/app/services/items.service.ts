import { Injectable } from '@nestjs/common';
import { EntityManager } from 'typeorm';

import { ItemDao } from '../daos/item.dao';
import { Item } from '../entities/Item.entity';

@Injectable()
export class ItemsService {
    public constructor(private readonly itemDao: ItemDao) {}

    public getById(itemId: number): Promise<Item> {
        return this.itemDao.getById(itemId);
    }

    public async getByIds(itemIds: number[], manager?: EntityManager): Promise<Item[]> {
        return manager ? this.itemDao.getByIds(itemIds, manager) : this.itemDao.getByIds(itemIds);
    }
}
