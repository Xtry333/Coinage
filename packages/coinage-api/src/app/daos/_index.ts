import { AccountDao } from './account.dao';
import { BaseDao } from './base.dao';
import { CategoryDao } from './category.dao';
import { ContractorDao } from './contractor.dao';
import { ItemDao } from './item.dao';
import { ItemsWithPackagingDao } from './itemsWithPackaging.dao';
import { ReceiptDao } from './receipt.dao';
import { ScheduleDao } from './schedule.dao';
import { TagDao } from './tag.dao';
import { TransferDao } from './transfer.dao';
import { TransferItemDao } from './transferItem.dao';
import { UserDao } from './user.dao';

export default [
    BaseDao,
    AccountDao,
    CategoryDao,
    ContractorDao,
    ReceiptDao,
    ScheduleDao,
    TagDao,
    TransferDao,
    UserDao,
    ItemDao,
    ItemsWithPackagingDao,
    TransferItemDao,
];
