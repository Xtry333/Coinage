import { Account } from './Account.entity';
import { Category } from './Category.entity';
import { Contractor } from './Contractor.entity';
import { Currency } from './Currency.entity';
import { Item } from './Item.entity';
import { ItemKind } from './ItemKind.entity';
import { ItemLinkRule } from './ItemLinkRule.entity';
import { ItemPackaging } from './ItemPackaging.entity';
import { PackagingMeasurementEntity } from './PackagingMeasurement.entity';
import { Receipt } from './Receipt.entity';
import { Schedule } from './Schedule.entity';
import { Tag } from './Tag.entity';
import { Transfer } from './Transfer.entity';
import { TransferItem } from './TransferItem.entity';
import { User } from './User.entity';
import views from './views/_index';

export default [
    Currency,
    Category,
    Contractor,
    Receipt,
    Transfer,
    Item,
    ItemKind,
    ItemLinkRule,
    ItemPackaging,
    PackagingMeasurementEntity,
    TransferItem,
    Account,
    User,
    Schedule,
    Tag,
    ...views,
];
