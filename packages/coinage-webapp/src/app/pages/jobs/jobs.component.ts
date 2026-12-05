import { DatePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, NgZone, OnDestroy, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { JOB_STATUSES, JobAttemptDTO, JobDTO, JobQueueDTO } from '@app/interfaces';
import { firstValueFrom } from 'rxjs';

import { activeJob, jobMessage, JobsService } from '../../services/jobs.service';

@Component({
    selector: 'app-jobs',
    imports: [DatePipe, FormsModule, RouterLink],
    templateUrl: './jobs.component.html',
    changeDetection: ChangeDetectionStrategy.Eager,
})
export class JobsComponent implements OnInit, OnDestroy {
    public statuses = JOB_STATUSES;
    public filters = { provider: '', status: '', date: '', type: '', order: '' };
    public queue?: JobQueueDTO;
    public groups: { label: string; jobs: JobDTO[] }[] = [];
    public selected?: string;
    public attempts: JobAttemptDTO[] = [];
    public busy = false;
    public error = '';
    public announcement = '';
    public next?: string | null;
    public cursors: string[] = [];
    public active = activeJob;
    public messageFor = jobMessage;
    private sequence = 0;
    private stoppingJobId?: string;
    private timer?: ReturnType<typeof setInterval>;

    public constructor(
        private readonly service: JobsService,
        private readonly zone: NgZone,
    ) {}
    public ngOnInit() {
        void this.refresh();
        this.timer = this.zone.runOutsideAngular(() =>
            setInterval(
                () =>
                    this.zone.run(() => {
                        if (!this.busy) void this.refresh();
                    }),
                4000,
            ),
        );
    }
    public ngOnDestroy() {
        clearInterval(this.timer);
        this.sequence++;
    }
    public async refresh() {
        const seq = ++this.sequence;
        const params: Record<string, string> = Object.fromEntries(Object.entries(this.filters).filter(([, v]) => !!v));
        if (this.cursors.length) params['cursor'] = this.cursors[this.cursors.length - 1];
        try {
            const [queue, page, detail] = await Promise.all([
                firstValueFrom(this.service.queue()),
                this.service.list(params),
                this.selected ? this.service.details(this.selected) : undefined,
            ]);
            if (seq !== this.sequence) return;
            this.queue = queue;
            this.next = page.nextCursor;
            this.attempts = detail?.attempts ?? [];
            const stopping = page.jobs.find((job) => job.id === this.stoppingJobId);
            if (stopping && !activeJob(stopping)) {
                this.announcement = `Receipt #${stopping.targetId}: ${stopping.status}`;
                this.stoppingJobId = undefined;
            }
            const running = (j: JobDTO) => ['RUNNING', 'CANCELLING'].includes(j.status);
            this.groups = [
                { label: 'Running', jobs: page.jobs.filter(running) },
                { label: 'Queued and waiting', jobs: page.jobs.filter((j) => activeJob(j) && !running(j)) },
                { label: 'History', jobs: page.jobs.filter((j) => !activeJob(j)) },
            ];
        } catch {
            if (seq === this.sequence) this.error = 'Could not refresh job status.';
        }
    }
    public filter() {
        this.cursors = [];
        this.selected = undefined;
        void this.refresh();
    }
    public page(forward: boolean) {
        if (forward && this.next) this.cursors.push(this.next);
        else this.cursors.pop();
        this.selected = undefined;
        void this.refresh();
    }
    public details(id: string) {
        this.attempts = [];
        this.selected = this.selected === id ? undefined : id;
        void this.refresh();
    }
    public duration(start: string, end: string | null) {
        return Math.max(0, Math.floor(((end ? Date.parse(end) : Date.now()) - Date.parse(start)) / 1000));
    }
    private async act(fn: () => Promise<unknown>) {
        if (this.busy) return;
        this.busy = true;
        this.error = '';
        try {
            await fn();
        } catch (e) {
            this.error = e instanceof HttpErrorResponse && typeof e.error?.message === 'string' ? e.error.message : 'Job action failed.';
        } finally {
            await this.refresh();
            this.busy = false;
        }
    }
    public pause(paused: boolean, provider?: string) {
        return this.act(() => this.service.setPaused(paused, provider, !this.queue?.canManage));
    }
    public stop() {
        const mine = !this.queue?.canManage;
        if (
            window.confirm(
                `Cancel all ${this.queue?.activeCount} active jobs ${mine ? 'in your queue' : 'across this installation'} and keep that queue paused?`,
            )
        )
            void this.act(() => this.service.stop(mine));
    }
    public cancel(job: JobDTO) {
        return this.act(async () => {
            const result = await this.service.cancel(job.id);
            this.stoppingJobId = result.status === 'CANCELLING' ? job.id : undefined;
            this.announcement = this.stoppingJobId ? `Stopping receipt #${job.targetId}…` : `Receipt #${job.targetId}: ${result.status}`;
        });
    }
    public retry(job: JobDTO, full: boolean) {
        if (full && !window.confirm('Discard saved AI results and process the receipt image again?')) return;
        let budget: number | undefined;
        if (job.code === 'REQUEST_BUDGET_EXHAUSTED') {
            const value = window.prompt('Request budget for a new execution (1–10000):', String(job.budget));
            if (!value) return;
            budget = Number(value);
            if (!Number.isInteger(budget) || budget < 1 || budget > 10000) {
                this.error = 'Enter a budget from 1 to 10000.';
                return;
            }
        }
        const profile = this.queue?.receiptProfile;
        if (
            profile &&
            job.profileId !== profile.profileId &&
            !window.confirm(`Process this receipt with the current ${profile.provider} connection and model ${profile.model}?`)
        )
            return;
        void this.act(() => this.service.retry(job.id, full, budget, profile?.profileId));
    }
}
