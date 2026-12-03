import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddContractorIsArchived1796342400000 implements MigrationInterface {
    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE contractor ADD COLUMN is_archived BOOLEAN NOT NULL DEFAULT FALSE`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE contractor DROP COLUMN is_archived`);
    }
}
