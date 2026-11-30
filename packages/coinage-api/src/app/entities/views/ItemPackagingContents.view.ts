import { PrimaryColumn, ViewColumn, ViewEntity } from 'typeorm';

import type { PackagingMeasurement } from '@app/interfaces';

import { PRODUCT_PACKAGING_CONTENTS_V1 } from '../../../database/sql/product-packaging-contents-v1';
import { DecimalToNumberTransformer } from '../transformers/decimal-to-number.transformer';

@ViewEntity({
    name: 'product_packaging_contents',
    expression: PRODUCT_PACKAGING_CONTENTS_V1,
    dependsOn: ['product_packaging', 'packaging_measurement'],
})
export class ItemPackagingContents {
    @PrimaryColumn({ type: 'int' }) public id!: number;
    @ViewColumn() public weight!: number | null;
    @ViewColumn() public weightUnit!: string | null;
    @ViewColumn() public volume!: number | null;
    @ViewColumn() public volumeUnit!: string | null;
    @ViewColumn({ transformer: new DecimalToNumberTransformer() }) public itemCount!: number | null;
    @ViewColumn() public nestingDepth!: number;
    @ViewColumn() public containedName!: string | null;
    @ViewColumn() public measurements!: PackagingMeasurement[];
}
