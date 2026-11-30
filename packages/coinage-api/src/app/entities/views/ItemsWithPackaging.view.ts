import { ManyToOne, ViewColumn, ViewEntity } from 'typeorm';

import type { PackagingMeasurement } from '@app/interfaces';

import { ITEMS_WITH_PACKAGING_V1 } from '../../../database/sql/items-with-packaging-v1';
import { Item } from '../Item.entity';
import { ItemPackaging } from '../ItemPackaging.entity';
import { ItemPackagingContents } from './ItemPackagingContents.view';

@ViewEntity({
    expression: ITEMS_WITH_PACKAGING_V1,
    dependsOn: [Item, ItemPackaging, ItemPackagingContents],
})
export class ItemsWithPackaging {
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
    public itemCreatedDate!: Date;

    @ViewColumn()
    public itemUpdatedDate!: Date;

    @ViewColumn()
    public packagingName!: string;

    @ManyToOne(() => Item, { eager: true, nullable: false })
    public item!: Item | null;
}
