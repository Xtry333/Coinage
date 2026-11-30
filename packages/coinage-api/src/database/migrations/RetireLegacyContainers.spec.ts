import { QueryRunner } from 'typeorm';

import { RetireLegacyContainers1796083200000 } from './1796083200000-RetireLegacyContainers';

describe('RetireLegacyContainers migration contract', () => {
    it('checks migration completeness before restrictive drops and never rewrites active package or purchase values', async () => {
        const query = jest.fn().mockResolvedValue([]);
        await new RetireLegacyContainers1796083200000().up({ query } as unknown as QueryRunner);
        const sql = query.mock.calls.map(([statement]) => statement).join('\n');
        expect(sql.indexOf('LOCK TABLE')).toBeLessThan(sql.indexOf('DROP VIEW'));
        expect(sql.indexOf('a legacy purchase has no valid product packaging')).toBeLessThan(sql.indexOf('DROP TABLE'));
        for (const table of ['container', 'item_packaging', 'legacy_container_sizes', 'legacy_item_sizes']) {
            expect(sql).toContain(`DROP TABLE ${table};`);
        }
        expect(sql).toContain('ALTER TABLE transfer_item DROP COLUMN container_id;');
        expect(sql).toContain('ALTER TABLE product_packaging DROP COLUMN container_id;');
        expect(sql).toContain('CREATE VIEW items_with_packaging AS');
        expect(sql).not.toMatch(/DROP\s+(?:TABLE|VIEW|FUNCTION)[^;]*\bCASCADE\b/i);
        expect(sql).not.toMatch(/(?:UPDATE|DELETE FROM)\s+(?:transfer_item|product_packaging|packaging_measurement)\b/i);
        expect(sql).not.toMatch(/DROP\s+(?:TABLE|VIEW|FUNCTION)\s+(?:product_packaging|packaging_measurement|product_packaging_contents)\b/i);
    });

    it('stops without executing any drops if the preflight query fails', async () => {
        const query = jest.fn().mockRejectedValue(new Error('Unmigrated purchase'));
        await expect(new RetireLegacyContainers1796083200000().up({ query } as unknown as QueryRunner)).rejects.toThrow('Unmigrated purchase');
        expect(query).toHaveBeenCalledTimes(1);
        expect(query.mock.calls[0][0]).not.toMatch(/DROP\s+(?:TABLE|VIEW)/i);
    });

    it('requires restoring a backup instead of inventing retired data on downgrade', async () => {
        await expect(new RetireLegacyContainers1796083200000().down()).rejects.toThrow('backup');
    });
});
