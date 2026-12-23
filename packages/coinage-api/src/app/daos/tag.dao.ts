import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Equal, In, Repository } from 'typeorm';

import { TagUsageDTO } from '@app/interfaces';

import { Tag } from '../entities/Tag.entity';
import { BaseDao } from './base.dao';

@Injectable()
export class TagDao extends BaseDao {
    public constructor(@InjectRepository(Tag) private readonly tagRepository: Repository<Tag>) {
        super();
    }

    public async getAll(includeArchived = false): Promise<Tag[]> {
        return this.tagRepository.find({ where: includeArchived ? {} : { isArchived: false }, order: { name: 'ASC' } });
    }

    public getUsage(): Promise<TagUsageDTO[]> {
        return this.tagRepository.query(`
            WITH effective_transfers AS (
                SELECT tag_id, transfer_id FROM transfer_tag
                UNION
                SELECT it.tag_id, ti.transfer_id FROM item_tag it
                JOIN transfer_item ti ON ti.item_id = it.item_id
            )
            SELECT t.id, t.name, t.color, t.is_archived AS "isArchived",
                   COALESCE(i.total, 0) AS "itemCount", COALESCE(x.total, 0) AS "transferCount"
            FROM tag t
            LEFT JOIN (SELECT tag_id, COUNT(*)::int AS total FROM item_tag GROUP BY tag_id) i ON i.tag_id = t.id
            LEFT JOIN (SELECT tag_id, COUNT(*)::int AS total FROM effective_transfers GROUP BY tag_id) x ON x.tag_id = t.id
            ORDER BY LOWER(t.name), t.id
        `);
    }

    public setArchived(id: number, isArchived: boolean) {
        return this.tagRepository.update(id, { isArchived });
    }

    public async getById(id: number): Promise<Tag> {
        const tag = await this.tagRepository.findOneBy({ id: Equal(id) });
        return this.validateNotNullById(Tag.name, id, tag);
    }

    public async save(tag: Tag): Promise<Tag> {
        return this.tagRepository.save(tag);
    }

    public async getByIds(ids: number[], existing?: { itemId: number } | { transferId: number }): Promise<Tag[]> {
        if (!Array.isArray(ids) || ids.some((id) => !Number.isSafeInteger(id) || id < 1)) {
            throw new BadRequestException('Tag IDs must be positive integers.');
        }
        const uniqueIds = [...new Set(ids)];
        if (uniqueIds.length === 0) return [];
        const tags = await this.tagRepository.findBy({ id: In(uniqueIds) });
        this.validateExactAmountByIds(Tag.name, tags, uniqueIds);
        const archived = tags.filter((tag) => tag.isArchived);
        if (archived.length) {
            let assigned: { tag_id: number }[] = [];
            if (existing) {
                assigned =
                    'itemId' in existing
                        ? await this.tagRepository.query('SELECT tag_id FROM item_tag WHERE item_id = $1', [existing.itemId])
                        : await this.tagRepository.query('SELECT tag_id FROM transfer_tag WHERE transfer_id = $1', [existing.transferId]);
            }
            if (archived.some((tag) => !assigned.some((row) => row.tag_id === tag.id))) {
                throw new BadRequestException('Restore archived tags before assigning them.');
            }
        }
        return tags;
    }

    public deleteIfUnused(id: number) {
        return this.tagRepository
            .createQueryBuilder()
            .delete()
            .where('id = :id', { id })
            .andWhere('NOT EXISTS (SELECT 1 FROM item_tag WHERE tag_id = :id)')
            .andWhere('NOT EXISTS (SELECT 1 FROM transfer_tag WHERE tag_id = :id)')
            .execute();
    }
}
