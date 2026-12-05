import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, NgZone, OnDestroy, OnInit } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { Subscription } from 'rxjs';

import { JobDTO, ReceiptAiResultDTO, ReceiptDetailsDTO, ReceiptProcessingStatus, ReceiptUploadResponseDTO, TransferType } from '@app/interfaces';

import { NavigatorService } from '../app-routing/navigator.service';
import { CoinageDataService } from '../services/coinage.data-service';
import { activeJob, jobMessage, JobsService } from '../services/jobs.service';

@Component({
    selector: 'app-receipt-details',
    templateUrl: './receipt-details.component.html',
    styleUrls: ['./receipt-details.component.scss'],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false,
})
export class ReceiptDetailsComponent implements OnInit, OnDestroy {
    public receiptDetails?: ReceiptDetailsDTO;
    public receiptId?: number;

    public uploadStatus: 'idle' | 'uploading' | 'duplicate' | 'queued' | 'processing' | 'processed' | 'error' = 'idle';
    public uploadMessage = '';
    public duplicateReceiptId?: number;
    public aiExtractedData?: ReceiptAiResultDTO;
    public rawAiResponse?: string | null;
    public processingStatus?: ReceiptProcessingStatus;
    public imageUrl?: string;

    public job?: JobDTO;
    public jobActive = false;
    public canManageProcessing = false;
    public reviewRevision?: string | null;
    public manualDraft?: ReceiptAiResultDTO;
    public checkpoint?: string;
    public active = activeJob;
    public messageFor = jobMessage;
    public acting = false;
    private sequence = 0;
    private routeSub?: Subscription;
    private timer?: ReturnType<typeof setInterval>;

    public readonly ReceiptProcessingStatus = ReceiptProcessingStatus;

    public constructor(
        private readonly route: ActivatedRoute,
        private readonly navigator: NavigatorService,
        private readonly coinageData: CoinageDataService,
        private readonly jobs: JobsService,
        private readonly zone: NgZone,
    ) {}

    public ngOnInit(): void {
        this.routeSub = this.route.paramMap.subscribe((params) => {
            const id = parseInt(params.get('id') ?? '') ?? undefined;
            if (id) {
                this.receiptId = id;
                this.job = undefined;
                this.jobActive = this.canManageProcessing = false;
                this.imageUrl = undefined;
                this.uploadMessage = '';
                this.receiptDetails = undefined;
                this.aiExtractedData = this.manualDraft = undefined;
                this.uploadStatus = 'idle';
                this.coinageData.getReceiptDetails(id).then((receipt) => {
                    if (this.receiptId === id) this.receiptDetails = receipt;
                });
                this.loadStatus(id);
            } else {
                this.navigator.goToNotFoundPage();
            }
        });
        this.timer = this.zone.runOutsideAngular(() =>
            setInterval(
                () =>
                    this.zone.run(() => {
                        if (this.receiptId && this.uploadStatus !== 'uploading') void this.loadStatus(this.receiptId);
                    }),
                4000,
            ),
        );
    }

    public ngOnDestroy(): void {
        this.routeSub?.unsubscribe();
        clearInterval(this.timer);
        this.sequence++;
    }

    private async loadStatus(id: number): Promise<void> {
        const seq = ++this.sequence;
        try {
            const result = await this.coinageData.getReceiptStatus(id);
            if (seq !== this.sequence || id !== this.receiptId) return;
            if (result.job && this.job?.id === result.job.id && this.job.version > result.job.version) return;
            if (this.reviewRevision !== result.reviewRevision) this.manualDraft = undefined;
            this.reviewRevision = result.reviewRevision;
            this.job = result.job;
            this.jobActive = result.jobActive ?? activeJob(result.job);
            this.canManageProcessing = result.canManageProcessing ?? true;
            this.checkpoint = result.checkpoint;
            this.processingStatus = result.status;
            this.aiExtractedData = result.aiData as ReceiptAiResultDTO | undefined;
            this.rawAiResponse = result.rawAiResponse;
            this.imageUrl = result.hasImage ? `/api/receipt/${id}/image` : undefined;
            if (result.status === ReceiptProcessingStatus.PENDING) this.uploadStatus = 'queued';
            else if (result.status === ReceiptProcessingStatus.PROCESSING) this.uploadStatus = 'processing';
            else if (result.status === ReceiptProcessingStatus.EXTRACTED) this.uploadStatus = 'processing';
            else if (result.status === ReceiptProcessingStatus.PROCESSED) this.uploadStatus = 'processed';
            else if (result.status === ReceiptProcessingStatus.ERROR) this.uploadStatus = 'error';
            else if (result.status === ReceiptProcessingStatus.DUPLICATE) this.uploadStatus = 'duplicate';
            else if (result.status === ReceiptProcessingStatus.PAUSED) this.uploadStatus = 'idle';
        } catch {
            // non-critical
        }
    }

    public async action(which: 'cancel' | 'retry' | 'duplicate') {
        const id = this.receiptId;
        if (!id || this.acting) return;
        this.acting = true;
        this.uploadMessage = '';
        try {
            if (which === 'cancel' && this.job) {
                const cancelled = await this.jobs.cancel(this.job.id);
                if (id === this.receiptId && this.job?.id === cancelled.id && this.job.version < cancelled.version) this.job = cancelled;
            }
            if (which === 'retry') await this.coinageData.retryReceiptProcessing(id);
            if (which === 'duplicate') await this.coinageData.confirmDuplicate(id);
        } catch (e) {
            if (id === this.receiptId) this.uploadMessage = this.errorMessage(e, 'Action could not be completed.');
        } finally {
            this.acting = false;
            if (id === this.receiptId) await this.loadStatus(id);
        }
    }

    public startManualReview() {
        const raw = this.aiExtractedData?.raw ?? {};
        const lines = raw.items?.length ? raw.items : [{ name: '', price: 0, quantity: 1 }];
        this.manualDraft = {
            raw,
            normalized: {
                date: raw.date,
                amount: raw.amount,
                contractorId: null,
                contractorName: raw.contractor ?? null,
                isNewContractor: false,
                items: lines.map((line) => ({
                    ...line,
                    quantity: line.quantity ?? 1,
                    itemId: null,
                    isNew: true,
                    brand: null,
                    categoryId: null,
                    suggestedPackaging: null,
                    availablePackaging: [],
                    needsPackagingConfirmation: !!line.quantityUnit,
                    packagingConfidence: 'none',
                })),
            },
        };
    }

    public async onFileSelected(event: Event): Promise<void> {
        const input = event.target as HTMLInputElement;
        const file = input.files?.[0];
        const id = this.receiptId;
        if (!file || !id) return;

        this.uploadStatus = 'uploading';
        this.sequence++;
        this.uploadMessage = '';

        try {
            const response: ReceiptUploadResponseDTO = await this.coinageData.uploadReceiptImage(id, file);
            if (id !== this.receiptId) return;
            if (response.isDuplicate) {
                this.uploadStatus = 'duplicate';
                this.duplicateReceiptId = response.duplicateOfReceiptId;
                this.uploadMessage = `This image appears to be a duplicate of receipt #${response.duplicateOfReceiptId}.`;
            } else {
                this.uploadStatus = 'queued';
                this.uploadMessage = 'Image uploaded and queued for AI processing.';
            }
            await this.loadStatus(id);
        } catch (e) {
            if (id === this.receiptId) {
                this.uploadStatus = 'error';
                this.uploadMessage = this.errorMessage(e, 'Upload failed. Please try again.');
            }
        } finally {
            input.value = '';
        }
    }

    private errorMessage(error: unknown, fallback: string) {
        return error instanceof HttpErrorResponse && typeof error.error?.message === 'string' ? error.error.message : fallback;
    }

    public onTransfersCreated(): void {
        if (this.receiptId) {
            this.coinageData.getReceiptDetails(this.receiptId).then((receipt) => {
                this.receiptDetails = receipt;
            });
        }
    }

    public onRetryRequested(): void {
        this.aiExtractedData = undefined;
        this.rawAiResponse = undefined;
        this.uploadStatus = 'queued';
        if (this.receiptId) void this.loadStatus(this.receiptId);
    }

    public get receiptDirectionDisplaySymbol(): string {
        return (this.receiptDetails?.amount ?? 0) < 0 ? TransferType.INCOME.symbol : TransferType.OUTCOME.symbol;
    }

    public get receiptDisplayAmount(): number {
        return Math.abs(this.receiptDetails?.amount ?? 0);
    }

    public get remainingAmount(): number {
        if (this.receiptDetails === undefined) {
            return 0;
        }
        return Math.abs(this.receiptDetails.totalTransferred - (this.receiptDetails.amount ?? 0));
    }

    public get statusLabel(): string {
        switch (this.uploadStatus) {
            case 'uploading':
                return 'Uploading...';
            case 'duplicate':
                return 'Duplicate image';
            case 'queued':
                return 'Queued for AI';
            case 'processing':
                return 'AI processing...';
            case 'processed':
                return 'AI processed';
            case 'error':
                return 'Error';
            default:
                return '';
        }
    }

    public get statusClass(): string {
        switch (this.uploadStatus) {
            case 'uploading':
                return 'bg-blue-100 text-blue-700';
            case 'duplicate':
                return 'bg-yellow-100 text-yellow-700';
            case 'queued':
                return 'bg-indigo-100 text-indigo-700';
            case 'processing':
                return 'bg-purple-100 text-purple-700';
            case 'processed':
                return 'bg-green-100 text-green-700';
            case 'error':
                return 'bg-red-100 text-red-700';
            default:
                return '';
        }
    }
}
