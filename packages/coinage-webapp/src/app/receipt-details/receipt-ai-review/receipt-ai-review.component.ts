import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, EventEmitter, Input, OnDestroy, OnInit, Output } from '@angular/core';
import { DomSanitizer, SafeUrl } from '@angular/platform-browser';

import {
    AccountDTO,
    ConfirmReceiptDTO,
    ConfirmReceiptItemDTO,
    convertPackagingPurchase,
    ItemPackagingDTO,
    measurementUnitLabel,
    NormalizedReceiptItemDTO,
    packagingQuantityConversion,
    ReceiptAiResultDTO,
    roundMoney,
} from '@app/interfaces';

import { CoinageDataService } from '../../services/coinage.data-service';
import { NotificationService } from '../../services/notification.service';

export interface ReviewItem extends NormalizedReceiptItemDTO {
    packagingId?: number | null;
    included: boolean;
    /** Tracks which of qty/price was last edited — the other adjusts when total is changed. */
    _lastEdited: 'qty' | 'price';
    /** Computed total displayed in the editable total cell. */
    _total: number;
}

@Component({
    selector: 'app-receipt-ai-review',
    templateUrl: './receipt-ai-review.component.html',
    styleUrls: ['./receipt-ai-review.component.scss'],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false,
})
export class ReceiptAiReviewComponent implements OnInit, OnDestroy {
    @Input() public receiptId!: number;
    @Input() public aiData!: ReceiptAiResultDTO;
    @Input() public rawLlmResponse?: string | null;
    @Input() public imageUrl?: string;

    @Output() public transfersCreated = new EventEmitter<void>();
    @Output() public retryRequested = new EventEmitter<void>();

    public accounts: AccountDTO[] = [];
    public selectedOriginAccountId?: number;
    public overrideDate = '';
    public items: ReviewItem[] = [];
    public isSubmitting = false;
    public showRawData = false;
    public showReceiptImage = false;
    public receiptImageSafeUrl?: SafeUrl;
    public imageLoading = false;
    public imageLoadError = false;
    public readonly unitLabel = measurementUnitLabel;
    private _receiptImageObjectUrl?: string;

    public constructor(
        private readonly dataService: CoinageDataService,
        private readonly notificationService: NotificationService,
        private readonly http: HttpClient,
        private readonly sanitizer: DomSanitizer,
    ) {}

    public ngOnInit(): void {
        this.dataService.getAllAvailableAccounts().subscribe((accounts) => {
            this.accounts = accounts;
        });

        const normalized = this.aiData.normalized;
        this.overrideDate = normalized.date ?? '';
        this.items = normalized.items.map((item) => ({
            ...item,
            included: true,
            packagingId: item.needsPackagingConfirmation ? undefined : item.suggestedPackaging?.packagingId,
            _lastEdited: 'price' as const,
            _total: roundMoney(item.price * item.quantity),
        }));
    }

    public get includedItems(): ReviewItem[] {
        return this.items.filter((i) => i.included);
    }

    public get hasUnconfirmedPackaging(): boolean {
        return this.includedItems.some((item) => item.needsPackagingConfirmation && item.packagingId === undefined);
    }

    public get totalAmount(): number {
        return +this.includedItems.reduce((sum, i) => sum + i._total, 0).toFixed(2);
    }

    public get matchedCount(): number {
        return this.items.filter((i) => !i.isNew).length;
    }

    public get newCount(): number {
        return this.items.filter((i) => i.isNew).length;
    }

    public get confidence(): number {
        return this.aiData.raw.confidence ?? 0;
    }

    public get confidencePercent(): string {
        return (this.confidence * 100).toFixed(0);
    }

    public get confidenceClass(): string {
        if (this.confidence >= 0.8) return 'text-green-700 bg-green-100';
        if (this.confidence >= 0.5) return 'text-yellow-700 bg-yellow-100';
        return 'text-red-700 bg-red-100';
    }

    public ngOnDestroy(): void {
        if (this._receiptImageObjectUrl) {
            URL.revokeObjectURL(this._receiptImageObjectUrl);
        }
    }

    public toggleReceiptImage(): void {
        this.showReceiptImage = !this.showReceiptImage;
        if (this.showReceiptImage && !this._receiptImageObjectUrl && this.imageUrl) {
            this.imageLoading = true;
            this.http.get(this.imageUrl, { responseType: 'blob' }).subscribe({
                next: (blob) => {
                    this._receiptImageObjectUrl = URL.createObjectURL(blob);
                    this.receiptImageSafeUrl = this.sanitizer.bypassSecurityTrustUrl(this._receiptImageObjectUrl);
                    this.imageLoading = false;
                },
                error: () => {
                    this.imageLoading = false;
                    this.imageLoadError = true;
                },
            });
        }
    }

    public toggleItem(item: ReviewItem): void {
        item.included = !item.included;
    }

    public toggleAll(included: boolean): void {
        this.items.forEach((i) => (i.included = included));
    }

    // ── Magic Calculator ─────────────────────────────────────────────────────

    public onQtyChange(item: ReviewItem): void {
        item._lastEdited = 'qty';
        item._total = roundMoney(item.price * item.quantity);
    }

    public onPriceChange(item: ReviewItem): void {
        item._lastEdited = 'price';
        item._total = roundMoney(item.price * item.quantity);
    }

    public onTotalChange(item: ReviewItem): void {
        if (item._lastEdited === 'qty' && item.price !== 0 && item._total / item.price >= 0) {
            item.quantity = +(item._total / item.price).toFixed(item.quantityUnit ? 6 : 3);
        } else if (item.quantity > 0) {
            item.price = Number((item._total / item.quantity).toFixed(item.quantityUnit ? 6 : 2));
        }
    }

    public onNameChange(_item: ReviewItem): void {
        // name is bound directly; nothing extra to compute
    }

    public onPackagingChanged(item: ReviewItem, packaging: ItemPackagingDTO | null): void {
        if (!packaging) {
            // Clearing selects a loose purchase, but does not relabel the numbers.
            // Keep their basis so selecting another variant can still convert them.
            item.packagingId = null;
            return;
        }
        const from = item.quantityUnit;
        const to = packaging.quantityUnit ?? null;
        if (from && (!to || packagingQuantityConversion(from, to) == null)) {
            this.notificationService.push({ title: 'Error', message: 'Select variable-quantity packaging with a compatible quantity unit.' });
            return;
        }
        if (from && to && from !== to) {
            const converted = convertPackagingPurchase(item, to);
            if (!converted) {
                this.notificationService.push({
                    title: 'Error',
                    message: 'Cannot convert this rate with six-decimal precision without changing the rate or total. Keep the current unit.',
                });
                return;
            }
            Object.assign(item, converted);
        }
        item.quantityUnit = to;
        item.packagingId = packaging.id;
    }

    // ── Confirm ──────────────────────────────────────────────────────────────

    public async onRetry(): Promise<void> {
        try {
            await this.dataService.retryReceiptProcessing(this.receiptId);
            this.retryRequested.emit();
        } catch {
            this.notificationService.push({ title: 'Error', message: 'Failed to retry receipt processing' });
        }
    }

    public async onConfirm(): Promise<void> {
        if (!this.selectedOriginAccountId) {
            this.notificationService.push({ title: 'Error', message: 'Please select an account' });
            return;
        }

        if (this.includedItems.length === 0) {
            this.notificationService.push({ title: 'Error', message: 'No items selected' });
            return;
        }

        if (this.hasUnconfirmedPackaging) {
            this.notificationService.push({
                title: 'Error',
                message: 'Select packaging or explicitly choose no packaging for each item requiring confirmation.',
            });
            return;
        }

        if (this.totalAmount < 0) {
            this.notificationService.push({ title: 'Error', message: 'Receipt transfers cannot have negative totals. Use an explicit refund for returns.' });
            return;
        }

        this.isSubmitting = true;

        const dto: ConfirmReceiptDTO = {
            originAccountId: this.selectedOriginAccountId,
            date: this.overrideDate,
            contractorId: this.aiData.normalized.contractorId,
            items: this.items.map((item): ConfirmReceiptItemDTO => ({
                itemId: item.itemId,
                name: item.name,
                price: item.price,
                quantity: item.quantity,
                isNew: item.isNew,
                included: item.included,
                packagingId: item.packagingId,
                // Explicitly loose purchases have no persisted unit. Retaining
                // the draft basis above is only for a later package reselection.
                quantityUnit: item.packagingId === null ? null : item.quantityUnit,
            })),
        };

        try {
            await this.dataService.confirmReceipt(this.receiptId, dto);
            this.notificationService.push({
                title: 'Transfers Created',
                message: `${this.includedItems.length} item(s) confirmed for receipt #${this.receiptId}`,
            });
            this.transfersCreated.emit();
        } catch (error) {
            const message = error instanceof HttpErrorResponse && typeof error.error?.message === 'string' ? error.error.message : 'Failed to create transfers';
            this.notificationService.push({ title: 'Error', message });
        } finally {
            this.isSubmitting = false;
        }
    }
}
