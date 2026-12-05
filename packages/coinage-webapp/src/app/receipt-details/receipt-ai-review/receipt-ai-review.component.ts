import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, EventEmitter, Input, OnDestroy, OnInit, Output, QueryList, ViewChildren } from '@angular/core';
import { DomSanitizer, SafeUrl } from '@angular/platform-browser';
import { firstValueFrom } from 'rxjs';

import {
    AccountDTO,
    ConfirmReceiptDTO,
    ConfirmReceiptItemDTO,
    ContractorDTO,
    convertPackagingPurchase,
    ItemPackagingDTO,
    measurementUnitLabel,
    NormalizedReceiptItemDTO,
    packagingQuantityConversion,
    ReceiptAiResultDTO,
    roundMoney,
} from '@app/interfaces';

import { LinkedItemsDraft } from '../../components/linked-items/linked-items-draft';
import { isValidNumber, NumberInputDirective } from '../../core/directives/number-input.directive';
import { CoinageDataService } from '../../services/coinage.data-service';
import { NotificationService } from '../../services/notification.service';

export interface ReviewItem extends Omit<NormalizedReceiptItemDTO, 'price' | 'quantity'> {
    price: number | null;
    quantity: number | null;
    packagingId?: number | null;
    included: boolean;
    /** Tracks which of qty/price was last edited — the other adjusts when total is changed. */
    _lastEdited: 'qty' | 'price';
    /** Computed total displayed in the editable total cell. */
    _total: number | null;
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
    @Input() public reviewRevision?: string | null;
    @Input() public manual = false;
    @Input() public canRetry = true;
    @Input() public aiData!: ReceiptAiResultDTO;
    @Input() public rawLlmResponse?: string | null;
    @Input() public imageUrl?: string;

    @Output() public transfersCreated = new EventEmitter<void>();
    @Output() public retryRequested = new EventEmitter<void>();

    public accounts: AccountDTO[] = [];
    public contractor?: ContractorDTO;
    public contractorLookup: 'ready' | 'loading' | 'failed' = 'ready';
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
    public readonly linkedItems: LinkedItemsDraft;
    private _receiptImageObjectUrl?: string;
    @ViewChildren(NumberInputDirective) private numberInputs?: QueryList<NumberInputDirective>;

    public constructor(
        private readonly dataService: CoinageDataService,
        private readonly notificationService: NotificationService,
        private readonly http: HttpClient,
        private readonly sanitizer: DomSanitizer,
    ) {
        this.linkedItems = new LinkedItemsDraft(dataService, true);
    }

    public ngOnInit(): void {
        const normalized = this.aiData.normalized;
        this.dataService.getAllAvailableAccounts().subscribe((accounts) => {
            this.accounts = accounts;
            this.refreshLinkedItems();
        });
        void this.loadContractor();

        this.overrideDate = normalized.date ?? '';
        this.items = normalized.items.map((item) => ({
            ...item,
            included: true,
            packagingId: item.needsPackagingConfirmation ? undefined : item.suggestedPackaging?.packagingId,
            _lastEdited: 'price' as const,
            _total: roundMoney(item.price * item.quantity),
        }));
        this.refreshLinkedItems();
    }

    public get contractorName(): string | null {
        return this.contractor?.name ?? this.aiData.normalized.contractorName;
    }

    public async loadContractor(): Promise<void> {
        const { contractorId } = this.aiData.normalized;
        if (contractorId == null || this.contractorLookup === 'loading') return;

        this.contractorLookup = 'loading';
        try {
            const contractors = await firstValueFrom(this.dataService.getContractorList());
            this.contractor = contractors.find(({ id }) => id === contractorId);
            this.contractorLookup = 'ready';
        } catch {
            this.contractorLookup = 'failed';
        }
    }

    public get includedItems(): ReviewItem[] {
        return this.items.filter((i) => i.included);
    }

    public get hasUnconfirmedPackaging(): boolean {
        return this.includedItems.some((item) => item.needsPackagingConfirmation && item.packagingId === undefined);
    }

    public get totalAmount(): number {
        return roundMoney(this.includedItems.reduce((sum, i) => sum + (i._total ?? 0), 0) + this.linkedItems.total());
    }

    public get hasInvalidItems(): boolean {
        return this.includedItems.some((item) => !this.validItem(item)) || (this.numberInputs?.some((input) => !input.valid) ?? false);
    }

    private validItem(item: ReviewItem): item is ReviewItem & { price: number; quantity: number; _total: number } {
        return isValidNumber(item.price, 6) && isValidNumber(item.quantity, 6, 0) && isValidNumber(item._total, 2);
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
        this.refreshLinkedItems();
    }

    public addManualLine() {
        this.items.push({
            itemId: null,
            isNew: true,
            name: '',
            brand: null,
            categoryId: null,
            price: null,
            quantity: 1,
            suggestedPackaging: null,
            availablePackaging: [],
            packagingConfidence: 'none',
            needsPackagingConfirmation: false,
            included: true,
            _lastEdited: 'price',
            _total: null,
        });
        this.refreshLinkedItems();
    }

    public toggleAll(included: boolean): void {
        this.items.forEach((i) => (i.included = included));
        this.refreshLinkedItems();
    }

    // ── Magic Calculator ─────────────────────────────────────────────────────

    public onQtyChange(item: ReviewItem): void {
        item._lastEdited = 'qty';
        this.updateTotal(item);
    }

    public onPriceChange(item: ReviewItem): void {
        item._lastEdited = 'price';
        this.updateTotal(item);
    }

    private updateTotal(item: ReviewItem): void {
        item._total = isValidNumber(item.price, 6) && isValidNumber(item.quantity, 6, 0) ? roundMoney(item.price * item.quantity) : null;
        this.refreshLinkedItems();
    }

    public onTotalChange(item: ReviewItem): void {
        if (!this.validItem(item)) return;
        if (item._lastEdited === 'qty' && item.price !== 0 && item._total / item.price >= 0) {
            item.quantity = +(item._total / item.price).toFixed(item.quantityUnit ? 6 : 3);
        } else if (item.quantity > 0) {
            item.price = Number((item._total / item.quantity).toFixed(item.quantityUnit ? 6 : 2));
        }
        this.refreshLinkedItems();
    }

    public changeAccount(id: number | undefined): void {
        this.selectedOriginAccountId = id;
        this.refreshLinkedItems();
    }

    public refreshLinkedItems(): void {
        const currency = this.accounts.find((account) => account.id === this.selectedOriginAccountId)?.currency?.symbol;
        void this.linkedItems.refresh(
            this.items.map((item) => ({
                row: item,
                included: item.included,
                itemId: item.isNew ? null : item.itemId,
                name: item.name,
                packagingId: item.packagingId,
                quantityUnit: item.packagingId === null ? null : item.quantityUnit,
                quantityIsMeasured: item.packagingId === null && !!item.quantityUnit,
                quantity: item.included && item.needsPackagingConfirmation && item.packagingId === undefined ? 0 : item.quantity,
                unitPrice: item.price,
            })),
            currency,
        );
    }

    public onPackagingChanged(item: ReviewItem, packaging: ItemPackagingDTO | null): void {
        if (!packaging) {
            // Clearing selects a loose purchase, but does not relabel the numbers.
            // Keep their basis so selecting another variant can still convert them.
            item.packagingId = null;
            this.refreshLinkedItems();
            return;
        }
        const from = item.quantityUnit;
        const to = packaging.quantityUnit ?? null;
        if (from && (!to || packagingQuantityConversion(from, to) == null)) {
            this.notificationService.push({ title: 'Error', message: 'Select variable-quantity packaging with a compatible quantity unit.' });
            return;
        }
        if (from && to && from !== to) {
            if (!this.validItem(item)) return;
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
        this.refreshLinkedItems();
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
        if (this.isSubmitting || this.contractorLookup !== 'ready') return;
        if (!this.selectedOriginAccountId) {
            this.notificationService.push({ title: 'Error', message: 'Please select an account' });
            return;
        }

        if (this.includedItems.length === 0) {
            this.notificationService.push({ title: 'Error', message: 'No items selected' });
            return;
        }

        if (this.hasInvalidItems) {
            this.notificationService.push({ title: 'Error', message: 'Correct invalid receipt numbers before creating transfers.' });
            return;
        }
        if (!this.linkedItems.valid) return;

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
            reviewRevision: this.reviewRevision,
            originAccountId: this.selectedOriginAccountId,
            date: this.overrideDate,
            contractorId: this.contractor?.id ?? null,
            items: this.items.map((item): ConfirmReceiptItemDTO => ({
                itemId: item.itemId,
                name: item.name,
                // Excluded drafts are not persisted; retain the API's numerical shape.
                price: isValidNumber(item.price, 6) ? item.price : 0,
                quantity: isValidNumber(item.quantity, 6, 0) ? item.quantity : 0,
                isNew: item.isNew,
                included: item.included,
                packagingId: item.packagingId,
                linkedItems: this.linkedItems.selections(item),
                // Loose purchases omit the stored unit but still use the draft basis for linked items.
                quantityUnit: item.packagingId === null ? null : item.quantityUnit,
                quantityIsMeasured: item.packagingId === null && !!item.quantityUnit,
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
            if (error instanceof HttpErrorResponse && error.status === 409) this.linkedItems.retry();
        } finally {
            this.isSubmitting = false;
        }
    }
}
