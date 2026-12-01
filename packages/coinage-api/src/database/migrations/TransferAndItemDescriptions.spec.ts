import { QueryRunner } from 'typeorm';

import { AddTransferAndItemDescriptions1796169600000 } from './1796169600000-AddTransferAndItemDescriptions';

describe('transfer names and descriptions migration', () => {
    it('renames the existing transfer column without rewriting names and adds nullable text descriptions', async () => {
        const query = jest.fn().mockResolvedValue([]);
        await new AddTransferAndItemDescriptions1796169600000().up({ query } as unknown as QueryRunner);
        const sql = query.mock.calls.map(([statement]) => statement).join('\n');
        expect(sql).toContain('ALTER TABLE transfer RENAME COLUMN description TO name');
        expect(sql).toContain('ALTER TABLE transfer ADD COLUMN description TEXT NULL');
        expect(sql).toContain('ALTER TABLE item ADD COLUMN description TEXT NULL');
        expect(sql).not.toMatch(/\b(?:UPDATE|DELETE|DROP)\b/i);
    });

    it('restores the original transfer column on downgrade', async () => {
        const query = jest.fn().mockResolvedValue([]);
        await new AddTransferAndItemDescriptions1796169600000().down({ query } as unknown as QueryRunner);
        expect(query).toHaveBeenCalledWith(expect.stringContaining('ALTER TABLE transfer RENAME COLUMN name TO description'));
    });
});
