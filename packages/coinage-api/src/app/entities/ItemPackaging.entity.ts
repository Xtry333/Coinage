import { AfterLoad, Check, Column, Entity, Index, JoinColumn, ManyToOne, OneToMany, OneToOne, PrimaryGeneratedColumn, Unique } from 'typeorm';

import { Container } from './Container.entity';
import { Item } from './Item.entity';
import { PackagingMeasurementEntity } from './PackagingMeasurement.entity';
import { ItemPackagingContents } from './views/ItemPackagingContents.view';

// The former item_packaging table is retained in the database as a deprecated snapshot.
@Entity('product_packaging')
@Unique('uq_product_packaging_identity', ['id', 'itemId'])
@Index('idx_product_packaging_item', ['itemId'])
@Index('uq_product_packaging_preferred', ['itemId'], { unique: true, where: 'is_preferred AND NOT is_archived' })
@Index('idx_product_packaging_contained', ['containedPackagingId'])
@Check('ck_product_packaging_not_self', 'contained_packaging_id IS NULL OR contained_packaging_id <> id')
@Check('ck_product_packaging_name', 'LENGTH(BTRIM(name)) > 0')
@Check(
    'ck_product_packaging_contained_count',
    '(contained_packaging_id IS NULL AND contained_count IS NULL) OR (contained_packaging_id IS NOT NULL AND contained_count IS NOT NULL AND contained_count > 0)',
)
export class ItemPackaging {
    @PrimaryGeneratedColumn() public id!: number;
    @Column() public itemId!: number;
    @Column({ type: 'varchar', length: 64, default: 'Package' }) public name!: string;
    @ManyToOne(() => Item, { onDelete: 'RESTRICT' })
    @JoinColumn({ name: 'item_id' })
    public item!: Item;

    @Column({ type: 'int', nullable: true }) public containerId!: number | null;
    @ManyToOne(() => Container, { eager: true, nullable: true, onDelete: 'RESTRICT' })
    @JoinColumn({ name: 'container_id' })
    public container!: Container | null;

    @Column({ type: 'int', nullable: true }) public containedPackagingId!: number | null;
    @Column({ type: 'int', nullable: true }) public containedCount!: number | null;
    @ManyToOne(() => ItemPackaging, { nullable: true, onDelete: 'RESTRICT' })
    @JoinColumn([
        { name: 'contained_packaging_id', referencedColumnName: 'id', foreignKeyConstraintName: 'fk_product_packaging_contained_item' },
        { name: 'item_id', referencedColumnName: 'itemId', foreignKeyConstraintName: 'fk_product_packaging_contained_item' },
    ])
    public containedPackaging!: ItemPackaging | null;

    @OneToOne(() => ItemPackagingContents, { eager: true, nullable: true, createForeignKeyConstraints: false, persistence: false })
    @JoinColumn({ name: 'id', referencedColumnName: 'id' })
    public contents?: ItemPackagingContents | null;

    @OneToMany(() => PackagingMeasurementEntity, (measurement) => measurement.packaging, { eager: true })
    public measurements!: PackagingMeasurementEntity[];

    // Deprecated, read-only compatibility projections. No fixed sizing columns are stored here.
    public weight!: number | null;
    public weightUnit!: string | null;
    public volume!: number | null;
    public volumeUnit!: string | null;
    public itemCount!: number | null;

    @AfterLoad()
    public projectLegacyContents(): void {
        // Keep entities loadable by the unbundled TypeORM CLI without runtime path aliases.
        const mass = this.measurements?.find((measurement) => measurement.kind === 'mass');
        const volume = this.measurements?.find((measurement) => measurement.kind === 'volume');
        this.weight = this.contents?.weight ?? mass?.value ?? null;
        this.weightUnit = this.contents?.weightUnit ?? mass?.unit ?? null;
        this.volume = this.contents?.volume ?? volume?.value ?? null;
        this.volumeUnit = this.contents?.volumeUnit ?? volume?.unit ?? null;
        this.itemCount = this.contents?.itemCount ?? this.measurements?.find((measurement) => measurement.kind === 'count')?.value ?? null;
    }
    @Column({ type: 'varchar', length: 64, nullable: true }) public barcode!: string | null;
    @Column({ default: false }) public isPreferred!: boolean;
    @Column({ default: false }) public isArchived!: boolean;
}
