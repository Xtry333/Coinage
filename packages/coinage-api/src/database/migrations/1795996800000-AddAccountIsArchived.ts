import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddAccountIsArchived1795996800000 implements MigrationInterface {
    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE account ADD COLUMN is_archived BOOLEAN NOT NULL DEFAULT FALSE`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE account DROP COLUMN is_archived`);
    }
}
