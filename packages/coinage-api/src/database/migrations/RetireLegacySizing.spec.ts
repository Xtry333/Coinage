import { QueryRunner } from 'typeorm';

import { RetireLegacySizing1795996801000 } from './1795996801000-RetireLegacySizing';

describe('legacy sizing cleanup migration', () => {
    it('snapshots obsolete sizes and backfills only container-only purchases before removing active columns', async () => {
        const query = jest.fn().mockResolvedValue([]);
        await new RetireLegacySizing1795996801000().up({ query } as unknown as QueryRunner);
        const sql = query.mock.calls.map(([statement]) => statement).join('\n');
        expect(sql).toContain('CREATE TABLE legacy_container_sizes AS SELECT * FROM container');
        expect(sql).toContain('CREATE TABLE legacy_item_sizes AS SELECT id, container_size, container_size_unit FROM item');
        expect(sql).toContain('historical purchase references a missing container');
        expect(sql).toContain('WHERE ti.packaging_id IS NULL');
        expect(sql).toContain('UPDATE transfer_item ti SET packaging_id = b.packaging_id');
        expect(sql).toContain('ALTER TABLE container DROP COLUMN weight');
        expect(sql).toContain('ALTER TABLE item DROP COLUMN container_size');
        expect(sql.indexOf('CREATE TABLE legacy_container_sizes')).toBeLessThan(sql.indexOf('ALTER TABLE container DROP COLUMN'));
        expect(sql.indexOf('CREATE TABLE legacy_item_sizes')).toBeLessThan(sql.indexOf('ALTER TABLE item DROP COLUMN'));
        expect(sql).not.toMatch(/(?:UPDATE|DELETE FROM|DROP TABLE|ALTER TABLE)\s+item_packaging\b/i);
        expect(sql).not.toMatch(/UPDATE\s+product_packaging|(?:UPDATE|DELETE FROM)\s+packaging_measurement/i);
        expect(sql).not.toMatch(/SET\s+(?:quantity|unit_price|total_set_price|total_set_discount|container_id|item_id)\s*=/i);
        expect(sql).not.toContain('CASCADE');
    });

    it('requires restoring a backup for a lossless rollback', async () => {
        await expect(new RetireLegacySizing1795996801000().down()).rejects.toThrow('Restore a backup');
    });
});
