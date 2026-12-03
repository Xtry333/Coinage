import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Equal, ILike, In, Raw, Repository } from 'typeorm';

import { ItemWithLastUsedPriceDTO, TagDTO } from '@app/interfaces';

import { Item } from '../entities/Item.entity';
import { BaseDao } from './base.dao';

interface ItemWithLastUsedPriceDBObject {
    id: number;
    brand: string;
    kind_code: string;
    name: string;
    last_unit_price: number | null;
    last_quantity_unit?: string | null;
    last_used_date: Date | null;
    category_id: number;
    tags: TagDTO[];
}

@Injectable()
export class ItemDao extends BaseDao {
    public constructor(@InjectRepository(Item) private readonly itemRepository: Repository<Item>) {
        super();
    }

    public async getAll(): Promise<Item[]> {
        return await this.itemRepository.find();
    }

    public async getById(id: number, manager?: EntityManager): Promise<Item> {
        const item = await (manager?.getRepository(Item) ?? this.itemRepository).findOneBy({ id: Equal(id) });

        return this.validateNotNullById(Item.name, id, item);
    }

    public async getByIds(itemIds: number[], manager?: EntityManager): Promise<Item[]> {
        const items = await (manager?.getRepository(Item) ?? this.itemRepository).findBy({ id: In(itemIds) });

        return this.validateExactAmountByIds(Item.name, items, itemIds);
    }

    public async getAllWithLastUsedPrice(): Promise<ItemWithLastUsedPriceDTO[]> {
        const result: ItemWithLastUsedPriceDBObject[] = await this.itemRepository.query(`
            WITH latest_transfer_item AS (
                SELECT ti.*, t.date AS date, ROW_NUMBER() OVER (PARTITION BY ti.item_id ORDER BY t.date DESC) AS rn
                FROM transfer_item AS ti
                JOIN transfer AS t ON t.id = ti.transfer_id
            )
            SELECT i.*, lti.date AS last_used_date, lti.unit_price AS last_unit_price, p.quantity_unit AS last_quantity_unit,
                COALESCE((
                    SELECT jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'color', t.color) ORDER BY t.name, t.id)
                    FROM item_tag it JOIN tag t ON t.id = it.tag_id
                    WHERE it.item_id = i.id
                ), '[]'::jsonb) AS tags
            FROM item i
            LEFT JOIN latest_transfer_item lti ON i.id = lti.item_id AND rn = 1
            LEFT JOIN product_packaging p ON p.id = lti.packaging_id
            WHERE NOT i.is_archived
            ORDER BY i.name;
          `);
        return result.map((item) =>
            Object.assign(
                new ItemWithLastUsedPriceDTO(
                    item.id,
                    this.formatItemName(item),
                    item.last_used_date,
                    item.last_unit_price ?? 0,
                    item.category_id,
                    item.tags,
                    item.kind_code,
                ),
                { lastPackagingQuantityUnit: item.last_quantity_unit ?? null },
            ),
        );
    }

    private formatItemName(item: ItemWithLastUsedPriceDBObject): string {
        return [item.brand?.trim(), item.name].filter(Boolean).join(' ');
    }

    public save(entity: Item, manager?: EntityManager): Promise<Item> {
        return (manager?.getRepository(Item) ?? this.itemRepository).save(entity);
    }

    public async getKinds(): Promise<Array<{ code: string; name: string }>> {
        return this.itemRepository.query(`SELECT code, name FROM item_kind ORDER BY CASE WHEN code = 'PRODUCT' THEN 0 ELSE 1 END, name`);
    }

    public async kindExists(code: string): Promise<boolean> {
        const rows = await this.itemRepository.query(`SELECT code FROM item_kind WHERE code = $1`, [code]);
        return rows.length > 0;
    }

    public async searchByNameOrBrand(query: string, limit: number): Promise<Item[]> {
        return this.itemRepository.find({
            where: [
                { name: ILike(`%${query}%`) },
                { brand: ILike(`%${query}%`) },
                {
                    id: Raw(
                        (alias) => `EXISTS (
                        SELECT 1 FROM item_tag search_item_tag
                        JOIN tag search_tag ON search_tag.id = search_item_tag.tag_id
                        WHERE search_item_tag.item_id = ${alias} AND search_tag.name ILIKE :tagQuery
                    )`,
                        { tagQuery: `%${query}%` },
                    ),
                },
            ],
            order: { name: 'ASC' },
            take: limit,
        });
    }
}
