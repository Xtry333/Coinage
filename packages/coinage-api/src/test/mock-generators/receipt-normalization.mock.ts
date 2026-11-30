import { getPackagingMeasurements } from '@app/interfaces';

import { Category, TransferTypeEnum } from '../../app/entities/Category.entity';
import { Contractor } from '../../app/entities/Contractor.entity';
import { Item } from '../../app/entities/Item.entity';
import { ItemsWithPackaging } from '../../app/entities/views/ItemsWithPackaging.view';

export function makeCategory(id: number, name: string, type = TransferTypeEnum.OUTCOME): Category {
    const c = new Category();
    c.id = id;
    c.name = name;
    c.type = type;
    return c;
}

export function makeContractor(id: number, name: string): Contractor {
    const c = new Contractor();
    c.id = id;
    c.name = name;
    c.isActive = true;
    return c;
}

export function makeItem(id: number, name: string, opts?: { brand?: string; categoryId?: number }): Item {
    const i = new Item();
    i.id = id;
    i.name = name;
    i.brand = opts?.brand ?? null;
    i.categoryId = opts?.categoryId ?? null;
    return i;
}

export function makeItemPackagingPair(
    itemId: number,
    packagingId: number,
    packagingName: string,
    opts?: { volume?: number; volumeUnit?: string; weight?: number; weightUnit?: string; itemCount?: number },
): ItemsWithPackaging {
    const p = new ItemsWithPackaging();
    p.itemId = itemId;
    p.itemName = 'Item ' + itemId;
    p.itemBrand = null;
    p.itemCategoryId = null;
    p.itemCreatedDate = new Date();
    p.itemUpdatedDate = new Date();
    p.packagingName = packagingName;
    p.packagingId = packagingId;
    p.measurements = getPackagingMeasurements(opts ?? {});
    return p;
}
