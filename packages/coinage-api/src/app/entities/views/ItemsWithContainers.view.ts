import { ManyToOne, ViewColumn, ViewEntity } from 'typeorm';

import type { PackagingMeasurement } from '@app/interfaces';

import { ITEMS_WITH_MEASUREMENTS_V2 } from '../../../database/sql/items-with-measurements-v2';
import { Container } from '../Container.entity';
import { Item } from '../Item.entity';
import { ItemPackaging } from '../ItemPackaging.entity';
import { ItemPackagingContents } from './ItemPackagingContents.view';

@ViewEntity({
    expression: ITEMS_WITH_MEASUREMENTS_V2,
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
    public itemCreatedDate!: Date;

    @ViewColumn()
    public itemUpdatedDate!: Date;

    @ViewColumn()
    public containerId!: number | null;

    @ViewColumn()
    public containerName!: string | null;

    @ManyToOne(() => Item, { eager: true, nullable: false })
    public item!: Item | null;

    @ManyToOne(() => Container, { eager: true, nullable: true })
    public container!: Container | null;
}
