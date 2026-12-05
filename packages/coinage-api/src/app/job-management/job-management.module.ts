import { Module } from '@nestjs/common';

import { JobExecutor } from './job-executor.service';
import { JobStore } from './job-store.service';

@Module({ providers: [JobStore, JobExecutor], exports: [JobStore, JobExecutor] })
export class JobManagementModule {}
