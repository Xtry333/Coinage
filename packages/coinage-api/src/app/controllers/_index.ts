import { AuthController } from '../auth/auth.controller';
import { AccountsController } from './accounts.controller';
import { CategoriesController } from './categories.controller';
import { ContractorController } from './contractors.controller';
import { DashboardComponent } from './dashboard.controller';
import { ItemPackagingController } from './item-packaging.controller';
import { ItemsController } from './items.controller';
import { JobsController } from './jobs.controller';
import { LinkedItemsController } from './linked-items.controller';
import { ReceiptsController } from './receipts.controller';
import { SchedulesController } from './schedules.controller';
import { SearchController } from './search.controller';
import { TagsController } from './tags.controller';
import { TransferController } from './transfer.controller';
import { TransfersController } from './transfers.controller';
import { UserController } from './user/user.controller';

export default [
    AccountsController,
    CategoriesController,
    ContractorController,
    DashboardComponent,
    ReceiptsController,
    SchedulesController,
    SearchController,
    TagsController,
    TransfersController,
    TransferController,
    ItemsController,
    JobsController,
    ItemPackagingController,
    LinkedItemsController,
    UserController,
    AuthController,
];
