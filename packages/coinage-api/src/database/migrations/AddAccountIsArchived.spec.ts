import { QueryRunner } from 'typeorm';

import { AddAccountIsArchived1795996800000 } from './1795996800000-AddAccountIsArchived';

describe('AddAccountIsArchived migration', () => {
    const query = jest.fn().mockResolvedValue(undefined);
    const runner = { query } as unknown as QueryRunner;

    beforeEach(() => query.mockClear());

    it('adds a non-null archive flag defaulting to false', async () => {
        await new AddAccountIsArchived1795996800000().up(runner);

        expect(query).toHaveBeenCalledWith('ALTER TABLE account ADD COLUMN is_archived BOOLEAN NOT NULL DEFAULT FALSE');
    });

    it('drops the archive flag on rollback', async () => {
        await new AddAccountIsArchived1795996800000().down(runner);

        expect(query).toHaveBeenCalledWith('ALTER TABLE account DROP COLUMN is_archived');
    });
});
