import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { CategoryDao } from '../daos/category.dao';
import { ContractorDao } from '../daos/contractor.dao';
import { ItemDao } from '../daos/item.dao';
import { ItemsWithPackagingDao } from '../daos/itemsWithPackaging.dao';
import { Category } from '../entities/Category.entity';
import { Contractor } from '../entities/Contractor.entity';
import { Item } from '../entities/Item.entity';
import { Receipt } from '../entities/Receipt.entity';
import { ItemsWithPackaging } from '../entities/views/ItemsWithPackaging.view';
import { JobManagementModule } from '../job-management/job-management.module';
import { ReceiptJobHandler } from './receipt-job.handler';
import { ReceiptJobs } from './receipt-jobs.service';
import { createReceiptAiProvider, RECEIPT_AI } from './services/receipt-ai.provider';
import { ReceiptNormalizationService } from './services/receipt-normalization.service';

@Module({
    imports: [JobManagementModule, TypeOrmModule.forFeature([Receipt, Category, Contractor, Item, ItemsWithPackaging])],
    providers: [
        { provide: RECEIPT_AI, useFactory: createReceiptAiProvider },
        ReceiptNormalizationService,
        ReceiptJobs,
        ReceiptJobHandler,
        CategoryDao,
        ContractorDao,
        ItemDao,
        ItemsWithPackagingDao,
    ],
    exports: [ReceiptJobs, RECEIPT_AI],
})
export class ReceiptProcessingModule {}
