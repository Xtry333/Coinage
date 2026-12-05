import { JOB_STATUSES } from '@app/interfaces';
import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query, Res, UseGuards } from '@nestjs/common';
import { IsBoolean, IsDateString, IsIn, IsInt, IsOptional, IsUUID, Matches, Max, Min } from 'class-validator';
import type { Response } from 'express';

import { User } from '../entities/User.entity';
import { JobStore } from '../job-management/job-store.service';
import { ReceiptJobs } from '../receipt-processing/receipt-jobs.service';
import { publicReceiptProfile } from '../receipt-processing/services/receipt-profile';
import { AuthGuard, RequestingUser } from '../services/auth.guard';

export class RetryJobDTO {
    @IsOptional() @IsBoolean() public fullRestart?: boolean;
    @IsOptional() @Matches(/^[0-9a-f]{64}$/) public approvedProfile?: string;
    @IsOptional() @IsUUID() public requestKey?: string;
    @IsOptional() @IsInt() @Min(1) @Max(10000) public budget?: number;
}

class JobQueryDTO {
    @IsOptional() @IsIn(['oldest', 'newest']) public order?: 'oldest' | 'newest';
    @IsOptional() @IsIn([...JOB_STATUSES]) public status?: string;
    @IsOptional() @IsIn(['ollama', 'lmstudio', 'unconfigured']) public provider?: string;
    @IsOptional() @IsIn(['RECEIPT_PROCESSING']) public type?: string;
    @IsOptional() @IsDateString() public date?: string;
    @IsOptional() @IsUUID() public cursor?: string;
}

class ScopeDTO {
    @IsOptional() @IsIn(['mine', 'installation']) public scope?: string;
}
class QueueScopeDTO extends ScopeDTO {
    @IsOptional() @IsIn(['ollama', 'lmstudio']) public provider?: string;
}
class CancelAllDTO extends ScopeDTO {
    @IsOptional() @IsBoolean() public pauseQueue?: boolean;
}

@UseGuards(AuthGuard)
@Controller('jobs')
export class JobsController {
    public constructor(
        private readonly store: JobStore,
        private readonly receipts: ReceiptJobs,
    ) {}

    @Get()
    public list(@RequestingUser() user: User, @Query() query: JobQueryDTO) {
        return this.store.list(user, query);
    }
    @Get('queue')
    public async queue(@RequestingUser() user: User) {
        return { ...(await this.store.queue(user)), receiptProfile: publicReceiptProfile() };
    }
    @Post('queue/pause')
    @HttpCode(200)
    public pause(@RequestingUser() user: User, @Body() body: QueueScopeDTO = {}) {
        return this.store.setPaused(user, true, body.provider, body.scope === 'mine');
    }
    @Post('queue/resume')
    @HttpCode(200)
    public resume(@RequestingUser() user: User, @Body() body: QueueScopeDTO = {}) {
        return this.store.setPaused(user, false, body.provider, body.scope === 'mine');
    }
    @Post('cancel-all')
    @HttpCode(200)
    public stop(@RequestingUser() user: User, @Body() body: CancelAllDTO = {}) {
        return this.store.cancelAll(user, body.pauseQueue ?? true, body.scope === 'mine');
    }
    @Get(':id')
    public details(@RequestingUser() user: User, @Param('id', ParseUUIDPipe) id: string) {
        return this.store.details(id, user);
    }
    @Post(':id/cancel')
    public async cancel(@RequestingUser() user: User, @Param('id', ParseUUIDPipe) id: string, @Res() res: Response): Promise<void> {
        const job = await this.store.cancel(user, id);
        res.status(job.status === 'CANCELLING' ? 202 : 200).json(job);
    }
    @Post(':id/retry')
    public retry(@RequestingUser() user: User, @Param('id', ParseUUIDPipe) id: string, @Body() body: RetryJobDTO = {}) {
        return this.receipts.retryJob(id, user, body);
    }
}
