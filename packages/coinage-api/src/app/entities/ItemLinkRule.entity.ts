import { Check, Column, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';

import type { ItemLinkRuleInput } from '@app/interfaces';

import { Currency } from './Currency.entity';
import { Item } from './Item.entity';
import { ItemPackaging } from './ItemPackaging.entity';
import { DecimalToNumberTransformer } from './transformers/decimal-to-number.transformer';

@Entity()
@Index('uq_item_link_rule_item', ['sourceItemId', 'companionItemId'], { unique: true, where: 'source_packaging_id IS NULL' })
@Index('uq_item_link_rule_packaging', ['sourceItemId', 'sourcePackagingId', 'companionItemId'], {
    unique: true,
    where: 'source_packaging_id IS NOT NULL',
})
@Check('ck_item_link_rule_distinct_items', 'source_item_id <> companion_item_id')
@Check('ck_item_link_rule_basis', "quantity_basis IN ('unit', 'piece')")
@Check('ck_item_link_rule_multiplier', "multiplier > 0 AND multiplier <> 'NaN'")
@Check(
    'ck_item_link_rule_price',
    "(default_unit_price IS NULL AND currency_symbol IS NULL) OR (default_unit_price IS NOT NULL AND default_unit_price >= 0 AND default_unit_price <> 'NaN' AND currency_symbol IS NOT NULL)",
)
@Check('ck_item_link_rule_mode', "mode IN ('auto', 'suggest')")
export class ItemLinkRule implements ItemLinkRuleInput {
    @PrimaryGeneratedColumn() public id!: number;
    @Column() public sourceItemId!: number;
    @Column({ type: 'int', nullable: true }) public sourcePackagingId!: number | null;
    @Column() public companionItemId!: number;
    @Column({ type: 'int', nullable: true }) public companionPackagingId!: number | null;
    @Column({ type: 'varchar', length: 5 }) public quantityBasis!: ItemLinkRuleInput['quantityBasis'];
    @Column({ type: 'decimal', precision: 20, scale: 6, transformer: new DecimalToNumberTransformer(6) }) public multiplier!: number;
    @Column({ type: 'decimal', precision: 20, scale: 6, nullable: true, transformer: new DecimalToNumberTransformer(6) })
    public defaultUnitPrice!: number | null;
    @Column({ type: 'varchar', length: 16, nullable: true }) public currencySymbol!: string | null;
    @Column({ type: 'varchar', length: 7 }) public mode!: ItemLinkRuleInput['mode'];

    @ManyToOne(() => Item, { nullable: false, onDelete: 'RESTRICT' })
    @JoinColumn({ name: 'source_item_id', foreignKeyConstraintName: 'fk_item_link_rule_source_item' })
    public sourceItem!: Item;

    @ManyToOne(() => Item, { nullable: false, onDelete: 'RESTRICT' })
    @JoinColumn({ name: 'companion_item_id', foreignKeyConstraintName: 'fk_item_link_rule_companion_item' })
    public companionItem!: Item;

    @ManyToOne(() => ItemPackaging, { nullable: true, onDelete: 'RESTRICT' })
    @JoinColumn([
        { name: 'source_packaging_id', referencedColumnName: 'id', foreignKeyConstraintName: 'fk_item_link_rule_source_packaging' },
        { name: 'source_item_id', referencedColumnName: 'itemId', foreignKeyConstraintName: 'fk_item_link_rule_source_packaging' },
    ])
    public sourcePackaging!: ItemPackaging | null;

    @ManyToOne(() => ItemPackaging, { nullable: true, onDelete: 'RESTRICT' })
    @JoinColumn([
        { name: 'companion_packaging_id', referencedColumnName: 'id', foreignKeyConstraintName: 'fk_item_link_rule_companion_packaging' },
        { name: 'companion_item_id', referencedColumnName: 'itemId', foreignKeyConstraintName: 'fk_item_link_rule_companion_packaging' },
    ])
    public companionPackaging!: ItemPackaging | null;

    @ManyToOne(() => Currency, { nullable: true, onDelete: 'RESTRICT' })
    @JoinColumn({ name: 'currency_symbol', foreignKeyConstraintName: 'fk_item_link_rule_currency' })
    public currency!: Currency | null;
}
