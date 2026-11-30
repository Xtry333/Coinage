import { Column, Entity, JoinColumn, ManyToOne, PrimaryColumn } from 'typeorm';

import type { PackagingMeasurementKind } from '@app/interfaces';

import { ItemPackaging } from './ItemPackaging.entity';
import { DecimalToNumberTransformer } from './transformers/decimal-to-number.transformer';

@Entity('packaging_measurement')
export class PackagingMeasurementEntity {
    @PrimaryColumn({ type: 'int' }) public packagingId!: number;
    @PrimaryColumn({ type: 'varchar', length: 16 }) public kind!: PackagingMeasurementKind;
    @Column({ type: 'numeric', transformer: new DecimalToNumberTransformer() }) public value!: number;
    @Column({ type: 'varchar', length: 8 }) public unit!: string;

    @ManyToOne(() => ItemPackaging, (packaging) => packaging.measurements, { onDelete: 'CASCADE' })
    @JoinColumn({ name: 'packaging_id' })
    public packaging!: ItemPackaging;
}
