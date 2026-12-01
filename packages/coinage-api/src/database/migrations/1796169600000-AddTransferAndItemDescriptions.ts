import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddTransferAndItemDescriptions1796169600000 implements MigrationInterface {
    public async up(runner: QueryRunner): Promise<void> {
        await runner.query(`
            ALTER TABLE transfer RENAME COLUMN description TO name;
            ALTER TABLE transfer ADD COLUMN description TEXT NULL;
            ALTER TABLE item ADD COLUMN description TEXT NULL;
        `);
    }

    public async down(runner: QueryRunner): Promise<void> {
        await runner.query(`
            ALTER TABLE item DROP COLUMN description;
            ALTER TABLE transfer DROP COLUMN description;
            ALTER TABLE transfer RENAME COLUMN name TO description;
        `);
    }
}
