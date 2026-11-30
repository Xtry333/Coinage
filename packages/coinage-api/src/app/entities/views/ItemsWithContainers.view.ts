import { ManyToOne, ViewColumn, ViewEntity } from 'typeorm';

import type { PackagingMeasurement } from '@app/interfaces';

import { ITEMS_WITH_MEASUREMENTS_V1 } from '../../../database/sql/product-packaging-contents-v1';
import { Container } from '../Container.entity';
import { Item } from '../Item.entity';
import { ItemPackaging } from '../ItemPackaging.entity';
import { DecimalToNumberTransformer } from '../transformers/decimal-to-number.transformer';
import { ItemPackagingContents } from './ItemPackagingContents.view';

@ViewEntity({
    expression: ITEMS_WITH_MEASUREMENTS_V1,
    dependsOn: [Item, Container, ItemPackaging, ItemPackagingContents],
})
export class ItemsWithContainers {
    @ViewColumn()
    public packagingId!: number;
    @ViewColumn()
    public measurements!: PackagingMeasurement[];
    @ViewColumn()
    public itemId!: number;

    @ViewColumn()
    public itemBrand!: string | null;

    @ViewColumn()
    public itemName!: string;

    @ViewColumn()
    public itemCategoryId!: number | null;

    @ViewColumn()
    public itemContainerSize!: number | null;

    @ViewColumn()
    public itemContainerSizeUnit!: string | null;

    @ViewColumn()
    public itemCreatedDate!: Date;

    @ViewColumn()
    public itemUpdatedDate!: Date;

    @ViewColumn()
    public containerId!: number | null;

    @ViewColumn()
    public containerName!: string | null;

    @ViewColumn()
    public containerWeight!: number | null;

    @ViewColumn()
    public containerWeightUnit!: string | null;

    @ViewColumn()
    public containerVolume!: number | null;

    @ViewColumn()
    public containerVolumeUnit!: string | null;

    @ViewColumn({ transformer: new DecimalToNumberTransformer() })
    public containerItemCount!: number | null;

    // Keep these for backward compatibility if needed
    @ManyToOne(() => Item, { eager: true, nullable: false })
    public item!: Item | null;

    @ManyToOne(() => Container, { eager: true, nullable: true })
    public container!: Container | null;
}
