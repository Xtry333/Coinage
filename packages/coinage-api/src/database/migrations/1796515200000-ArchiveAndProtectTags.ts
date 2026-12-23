import { MigrationInterface, QueryRunner } from 'typeorm';

export class ArchiveAndProtectTags1796515200000 implements MigrationInterface {
    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query('ALTER TABLE tag ADD COLUMN is_archived BOOLEAN NOT NULL DEFAULT FALSE');
        await this.replaceConstraints(queryRunner, 'RESTRICT');
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await this.replaceConstraints(queryRunner, 'CASCADE');
        await queryRunner.query('ALTER TABLE tag DROP COLUMN is_archived');
    }

    private async replaceConstraints(queryRunner: QueryRunner, action: 'RESTRICT' | 'CASCADE'): Promise<void> {
        for (const table of ['item_tag', 'transfer_tag']) {
            await queryRunner.query(`
                ALTER TABLE ${table}
                    DROP CONSTRAINT fk_${table}_tag_id_ref_tag_id,
                    ADD CONSTRAINT fk_${table}_tag_id_ref_tag_id
                        FOREIGN KEY (tag_id) REFERENCES tag(id) ON UPDATE CASCADE ON DELETE ${action}
            `);
        }
    }
}
