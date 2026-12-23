import { MigrationInterface, QueryRunner } from 'typeorm';

export class ProtectTransferContractors1796428800000 implements MigrationInterface {
    public async up(queryRunner: QueryRunner): Promise<void> {
        await this.replaceConstraint(queryRunner, 'RESTRICT');
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await this.replaceConstraint(queryRunner, 'SET NULL');
    }

    private async replaceConstraint(queryRunner: QueryRunner, action: 'RESTRICT' | 'SET NULL'): Promise<void> {
        await queryRunner.query(`
            ALTER TABLE transfer
                DROP CONSTRAINT fk_transfer_contractor_id_ref_contractor_id,
                ADD CONSTRAINT fk_transfer_contractor_id_ref_contractor_id
                    FOREIGN KEY (contractor_id) REFERENCES contractor(id) ON UPDATE CASCADE ON DELETE ${action}
        `);
    }
}
