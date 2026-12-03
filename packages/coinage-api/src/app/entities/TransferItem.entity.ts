import { Check, Column, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn, Unique } from 'typeorm';

import { Item } from './Item.entity';
import { ItemPackaging } from './ItemPackaging.entity';
import { Transfer } from './Transfer.entity';
import { DecimalToNumberTransformer } from './transformers/decimal-to-number.transformer';

@Entity()
@Index('idx_transfer_item_packaging', ['packagingId'])
@Unique('uq_transfer_item_identity', ['id', 'transferId'])
@Index('uq_transfer_item_companion', ['parentTransferItemId', 'itemId'], { unique: true, where: 'parent_transfer_item_id IS NOT NULL' })
@Check(
    'ck_transfer_item_link',
    "(parent_transfer_item_id IS NULL AND linked_quantity_factor IS NULL) OR (parent_transfer_item_id IS NOT NULL AND parent_transfer_item_id <> id AND unit_price >= 0 AND (linked_quantity_factor IS NULL OR (linked_quantity_factor > 0 AND linked_quantity_factor < 'Infinity'::double precision)))",
)
export class TransferItem {
    @PrimaryGeneratedColumn()
    public id!: number;

    @Column({ type: 'decimal', default: 0, precision: 20, scale: 6, nullable: false, transformer: new DecimalToNumberTransformer(6) })
    public unitPrice!: number;

    @Column({ type: 'decimal', default: 0, precision: 12, scale: 2, nullable: false, transformer: new DecimalToNumberTransformer() })
    public totalSetPrice!: number;

    @Column({ type: 'decimal', default: 0, precision: 12, scale: 2, nullable: false, transformer: new DecimalToNumberTransformer() })
    public totalSetDiscount!: number;

    @Column({ type: 'float', nullable: false, default: 1 })
    public quantity!: number;

    @Column({ nullable: false })
    public transferId!: number;

    @ManyToOne(() => Transfer, (transfer) => transfer.transferItems, { eager: false, nullable: false, onUpdate: 'CASCADE', onDelete: 'CASCADE' })
    @JoinColumn({ name: 'transfer_id' })
    public transfer!: Promise<Transfer>;

    @Column({ type: 'int', nullable: true })
    public parentTransferItemId?: number | null;

    @Column({ type: 'double precision', nullable: true })
    public linkedQuantityFactor?: number | null;

    @ManyToOne(() => TransferItem, { nullable: true, persistence: false })
    @JoinColumn([
        { name: 'parent_transfer_item_id', referencedColumnName: 'id', foreignKeyConstraintName: 'fk_transfer_item_parent' },
        { name: 'transfer_id', referencedColumnName: 'transferId', foreignKeyConstraintName: 'fk_transfer_item_parent' },
    ])
    public parentTransferItem?: TransferItem;

    /** Used when both lines are new and the parent's database ID is not yet available. */
    public parentLine?: TransferItem;

    @Column({ nullable: false })
    public itemId!: number;

    @ManyToOne(() => Item, { eager: true, nullable: false, onUpdate: 'CASCADE', onDelete: 'RESTRICT' })
    @JoinColumn({ name: 'item_id' })
    public item!: Item;

    @Column({ type: 'int', nullable: true })
    public packagingId?: number | null;

    @ManyToOne(() => ItemPackaging, { eager: true, nullable: true, onDelete: 'RESTRICT' })
    @JoinColumn([
        { name: 'packaging_id', referencedColumnName: 'id', foreignKeyConstraintName: 'fk_transfer_item_packaging_item' },
        { name: 'item_id', referencedColumnName: 'itemId', foreignKeyConstraintName: 'fk_transfer_item_packaging_item' },
    ])
    public packaging!: ItemPackaging | null;
}
