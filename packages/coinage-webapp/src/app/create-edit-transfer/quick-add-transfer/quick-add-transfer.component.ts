import { HttpErrorResponse } from '@angular/common/http';
import { AfterViewInit, ChangeDetectionStrategy, Component, ElementRef, EventEmitter, Input, OnDestroy, OnInit, Output, ViewChild } from '@angular/core';
import { NgForm } from '@angular/forms';
import { finalize, firstValueFrom, forkJoin, Subscription } from 'rxjs';

import {
    AccountDTO,
    CategoryDTO,
    ContractorDTO,
    convertPackagingPurchase,
    ItemDetailsDTO,
    ItemPackagingDTO,
    measurementUnitLabel,
    packagingQuantityConversion,
    PurchaseMergeTarget,
    roundMoney,
    TransferWithItemDetailsDTO,
} from '@app/interfaces';

import { LinkedItemsDraft } from '../../components/linked-items/linked-items-draft';
import { PackagingSelectorComponent } from '../../components/packaging-selector/packaging-selector.component';
import { compareOptionNames } from '../../core/compare-option-names';
import { isValidNumber } from '../../core/directives/number-input.directive';
import { CoinageStorageService } from '../../core/services/storage-service/coinage-storage.service';
import { CoinageDataService } from '../../services/coinage.data-service';
import { CreateEditTransferComponent } from '../create-edit-transfer.component';
import { PurchaseDefaultsService, PurchasePriceSuggestion } from '../purchase-defaults.service';
import { TransferCreationService, transferSaveError } from '../transfer-creation.service';
import { isCompleteTransferItem, localDateInputValue, NewTransferObject, ShoppingItemDraft } from '../transfer-draft';

export interface QuickAddTransferContext {
    itemId: number;
    packagingId?: number | null;
    sourceTransferItemId?: number;
    contractorId?: number;
}

@Component({
    selector: 'app-quick-add-transfer',
    templateUrl: './quick-add-transfer.component.html',
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false,
})
export class QuickAddTransferComponent implements OnInit, AfterViewInit, OnDestroy {
    @Input({ required: true }) public context!: QuickAddTransferContext;
    @Output() public dismissed = new EventEmitter<void>();
    @Output() public saved = new EventEmitter<number>();
    @ViewChild('dialog', { static: true }) private dialog!: ElementRef<HTMLDialogElement>;
    @ViewChild('title', { static: true }) private title!: ElementRef<HTMLElement>;
    @ViewChild(CreateEditTransferComponent) private fullEditor?: CreateEditTransferComponent;

    public item?: ItemDetailsDTO;
    public categories: CategoryDTO[] = [];
    public contractors: ContractorDTO[] = [];
    public accounts: AccountDTO[] = [];
    public repeat?: TransferWithItemDetailsDTO;
    public suggestion?: PurchasePriceSuggestion;
    public loading = true;
    public loadError = false;
    public saving = false;
    public saveError = '';
    public editorDraft?: NewTransferObject;
    public mergeTargets: PurchaseMergeTarget[] = [];
    public mergeTarget?: PurchaseMergeTarget;
    public loadingMergeTargets = false;
    public mergeTargetsError = false;

    public name = '';
    public description = '';
    public date = localDateInputValue();
    public categoryId?: number;
    public contractorId: number | null = null;
    public accountId?: number;
    public tagIds: number[] = [];

    public packagingId?: number | null;
    public quantity: number | null = null;
    public price: number | null = null;
    public discount: number | null = 0;
    public confirmedLoose = false;
    public confirmRate = false;
    public missingPackage = false;
    public basisChanged = false;
    public readonly unitLabel = measurementUnitLabel;
    public readonly linkedItems: LinkedItemsDraft;

    private purchases: TransferWithItemDetailsDTO[] = [];
    private activeVariants: ItemPackagingDTO[] = [];
    private initializedPackaging = false;
    private lastPackageId?: number;
    private numericUnit: string | null = null;
    private priceEdited = false;
    private mergeTargetsRequest?: Subscription;

    public constructor(
        private readonly data: CoinageDataService,
        private readonly storage: CoinageStorageService,
        private readonly defaults: PurchaseDefaultsService,
        private readonly creation: TransferCreationService,
    ) {
        this.linkedItems = new LinkedItemsDraft(data);
    }

    public ngOnInit(): void {
        void this.load();
    }

    public ngAfterViewInit(): void {
        this.dialog.nativeElement.showModal();
    }

    public ngOnDestroy(): void {
        this.mergeTargetsRequest?.unsubscribe();
    }

    public async load(): Promise<void> {
        this.loading = true;
        this.loadError = false;
        try {
            const [item, [accounts, contractors, categories]] = await Promise.all([
                this.data.getItemDetails(this.context.itemId),
                firstValueFrom(forkJoin([this.data.getAllAvailableAccounts(), this.data.getContractorList(), this.data.getCategoryList()])),
            ]);
            this.item = item;
            this.name = item.itemName;
            this.categoryId = item.categoryId ?? undefined;
            this.accounts = accounts
                .filter((account) => account.isActive !== false && !account.isArchived && !account.isContractorAccount)
                .sort(compareOptionNames);
            this.contractors = [...contractors].sort(compareOptionNames);
            this.categories = categories;
            this.purchases = this.defaults.purchases(item.transfersWithItems);
            this.repeat = this.context.sourceTransferItemId
                ? this.purchases.find((line) => line.transferItemId === this.context.sourceTransferItemId)
                : undefined;
            const contractorId = this.context.contractorId ?? (this.repeat ?? this.purchases[0])?.transferContractorId;
            this.contractorId = contractors.find((contractor) => contractor.id === contractorId)?.id ?? null;
        } catch {
            this.loadError = true;
        } finally {
            this.loading = false;
        }
    }

    public onVariantsLoaded(variants: ItemPackagingDTO[], selector: PackagingSelectorComponent): void {
        this.activeVariants = variants.filter((variant) => !variant.isArchived);
        const active = (id: number | null | undefined) => this.activeVariants.find((variant) => variant.id === id);
        if (this.initializedPackaging) {
            if (this.packagingId != null && !active(this.packagingId)) {
                this.packagingId = undefined;
                this.lastPackageId = undefined;
                this.numericUnit = null;
                this.quantity = null;
                this.priceEdited = false;
                this.confirmRate = false;
                this.setSuggestion(undefined);
                this.missingPackage = true;
                this.refreshLinkedItems();
            }
            return;
        }

        this.initializedPackaging = true;
        const requested = this.context.packagingId !== undefined ? this.context.packagingId : this.repeat?.packagingId;
        const selected =
            requested === undefined
                ? (this.activeVariants.find((variant) => variant.isPreferred) ?? active(this.purchases.find((line) => active(line.packagingId))?.packagingId))
                : active(requested);
        const initialId = selected?.id ?? (requested === null || (requested === undefined && this.activeVariants.length === 0) ? null : undefined);
        this.missingPackage = requested != null && !selected;
        if (this.accountId == null) this.changeAccount(this.defaultAccount(initialId));
        if (initialId !== undefined) selector.select(initialId);
    }

    private defaultAccount(packagingId: number | null | undefined): number | undefined {
        const compatibleAccount = (line: TransferWithItemDetailsDTO) =>
            this.accounts.some((account) => account.id === line.originAccountId && account.currency?.symbol === line.currencySymbol && !!line.currencySymbol);
        const compatible = this.purchases.filter(compatibleAccount);
        const previousId = this.storage.getNumber('lastUsedAccountId');
        return (
            (this.repeat && compatibleAccount(this.repeat) ? this.repeat.originAccountId : undefined) ??
            compatible.find((line) => line.packagingId === packagingId)?.originAccountId ??
            compatible[0]?.originAccountId ??
            this.accounts.find((account) => account.id === previousId)?.id ??
            (this.accounts.length === 1 ? this.accounts[0].id : undefined)
        );
    }

    public onPackagingChanged(variant: ItemPackagingDTO | null): void {
        this.applyPackaging(variant);
        this.refreshLinkedItems();
    }

    private applyPackaging(variant: ItemPackagingDTO | null): void {
        const id = variant?.id ?? null;
        if (id === this.packagingId || this.saving) return;
        const firstChoice = this.packagingId === undefined;
        const previousUnit = this.numericUnit;
        const nextUnit = variant?.quantityUnit ?? null;
        const purchase = this.conversionPurchase;
        const samePackage = id !== null && id === this.lastPackageId;
        let converted: ReturnType<typeof convertPackagingPurchase> = null;
        if (purchase && previousUnit && nextUnit && previousUnit !== nextUnit && packagingQuantityConversion(previousUnit, nextUnit) != null) {
            converted = convertPackagingPurchase(purchase, nextUnit);
            if (!converted || !isValidNumber(converted.quantity, 6, 0)) return;
        }
        this.packagingId = id;
        this.missingPackage = false;
        this.confirmedLoose = false;
        this.basisChanged = false;

        if (id === null && !firstChoice) return; // Keep the numeric basis for reselection.
        this.lastPackageId = variant?.id;
        this.numericUnit = nextUnit;
        if (samePackage || (previousUnit && previousUnit === nextUnit)) return;
        if (converted) {
            if (this.quantity !== null) this.quantity = converted.quantity;
            if (this.price !== null) this.price = converted.price;
            return;
        }

        this.basisChanged = !firstChoice && (previousUnit !== nextUnit || this.priceEdited);
        const explicitRepeat = firstChoice && this.repeat?.packagingId === id && (this.repeat.packagingQuantityUnit ?? null) === nextUnit;
        if (explicitRepeat && isValidNumber(this.repeat?.quantity, this.quantityPrecision, Number.MIN_VALUE)) {
            this.quantity = this.repeat.quantity;
        } else if (firstChoice || previousUnit !== nextUnit) {
            this.quantity = nextUnit || !firstChoice ? null : 1;
        }
        this.priceEdited = false;
        this.confirmRate = false;
        this.setSuggestion(this.basisChanged ? undefined : this.findSuggestion());
    }

    public get conversionPurchase() {
        if (!this.numericUnit) return undefined;
        return { quantity: this.quantity ?? 0, price: this.price ?? 0, quantityUnit: this.numericUnit };
    }

    public get selectedUnit(): string | null {
        return this.hasPackage ? this.numericUnit : null;
    }

    public get hasPackage(): boolean {
        return typeof this.packagingId === 'number';
    }

    public get quantityPrecision(): number {
        return this.hasPackage && !this.selectedUnit ? 0 : 6;
    }

    public get currency(): string | undefined {
        return this.accounts.find((account) => account.id === this.accountId)?.currency?.symbol;
    }

    public changeAccount(accountId: number | undefined): void {
        if (this.mergeTarget || this.accountId === accountId) return;
        this.accountId = accountId;
        this.loadMergeTargets();
        this.refreshRate();
    }

    public changeDate(date: string): void {
        if (this.mergeTarget || this.date === date) return;
        this.date = date;
        this.loadMergeTargets();
    }

    public loadMergeTargets(): void {
        this.mergeTargetsRequest?.unsubscribe();
        this.changeMergeTarget(null);
        this.mergeTargets = [];
        this.mergeTargetsError = false;
        if (this.accountId == null || !this.date) return;
        this.loadingMergeTargets = true;
        this.mergeTargetsRequest = this.data
            .getPurchaseMergeTargets(this.date, this.accountId)
            .pipe(finalize(() => (this.loadingMergeTargets = false)))
            .subscribe({
                next: (targets) => (this.mergeTargets = targets),
                error: () => (this.mergeTargetsError = true),
            });
    }

    public changeMergeTarget(id: number | null): void {
        const previousContractor = this.selectedContractorId;
        this.mergeTarget = this.mergeTargets.find((target) => target.id === id);
        this.saveError = '';
        if (previousContractor !== this.selectedContractorId) this.refreshRate();
    }

    public changeContractor(contractorId: number | null): void {
        if (this.mergeTarget || this.contractorId === contractorId) return;
        this.contractorId = contractorId;
        this.refreshRate();
    }

    public editPrice(price: number | null): void {
        this.discardRetainedUnitOnEdit();
        this.price = price;
        this.priceEdited = price !== null;
        this.suggestion = undefined;
        this.confirmRate = false;
        this.refreshLinkedItems();
    }

    public editQuantity(quantity: number | null): void {
        this.discardRetainedUnitOnEdit();
        this.quantity = quantity;
        this.refreshLinkedItems();
    }

    private discardRetainedUnitOnEdit(): void {
        if (this.packagingId !== null || this.lastPackageId === undefined) return;
        this.numericUnit = null;
        this.lastPackageId = undefined;
        this.suggestion = undefined;
        this.confirmedLoose = false;
        // The entered loose quantity/rate must be reviewed again if a measured package is selected.
        this.priceEdited = this.price !== null;
    }

    private refreshRate(): void {
        if (this.priceEdited) this.confirmRate = true;
        else this.setSuggestion(this.basisChanged ? undefined : this.findSuggestion());
        this.refreshLinkedItems();
    }

    public get selectedContractorId(): number | null {
        return this.mergeTarget ? this.mergeTarget.contractorId : this.contractorId;
    }

    private findSuggestion(): PurchasePriceSuggestion | undefined {
        return this.defaults.suggestPrice(this.purchases, this.activeVariants, {
            packagingId: this.packagingId,
            quantityUnit: this.numericUnit,
            currency: this.currency,
            contractorId: this.selectedContractorId,
            repeat: this.repeat,
        });
    }

    private setSuggestion(suggestion: PurchasePriceSuggestion | undefined): void {
        this.suggestion = suggestion;
        this.price = suggestion?.price ?? null;
        this.confirmRate = suggestion?.price === 0;
    }

    public changePackageCount(delta: number): void {
        this.quantity = Math.max(1, (this.quantity ?? 0) + delta);
        this.refreshLinkedItems();
    }

    private refreshLinkedItems(): void {
        if (this.editorDraft) return;
        void this.linkedItems.refresh(
            [
                {
                    row: this,
                    itemId: this.packagingId !== undefined && !this.item?.isArchived ? this.item?.id : undefined,
                    packagingId: this.packagingId,
                    quantityUnit: this.numericUnit,
                    quantity: this.quantity,
                    unitPrice: this.price,
                },
            ],
            this.currency,
        );
    }

    public get gross(): number | null {
        if (!isValidNumber(this.quantity, this.quantityPrecision, Number.MIN_VALUE) || !isValidNumber(this.price, 6)) return null;
        const gross = roundMoney(this.quantity * this.price);
        return Number.isFinite(gross) ? gross : null;
    }

    public get baseTotal(): number | null {
        const gross = this.gross;
        if (gross === null || !isValidNumber(this.discount ?? 0, 2, 0)) return null;
        return roundMoney(gross - (this.discount ?? 0));
    }

    public get total(): number | null {
        return this.baseTotal === null ? null : roundMoney(this.baseTotal + this.linkedItems.total(this));
    }

    public get mergedTotal(): number | null {
        const total = this.total;
        return this.mergeTarget && total !== null ? roundMoney(this.mergeTarget.amount + total) : null;
    }

    public get canContinue(): boolean {
        return (
            !!this.item &&
            !this.item.isArchived &&
            this.packagingId !== undefined &&
            (this.packagingId !== null || this.confirmedLoose) &&
            !this.confirmRate &&
            this.linkedItems.valid &&
            !this.saving
        );
    }

    public save(form: NgForm): void {
        const line = this.buildLine();
        const total = this.baseTotal;
        if (!this.canContinue || form.invalid || this.accountId == null || !this.date) return;
        if (!this.mergeTarget && (this.categoryId == null || !this.name.trim())) return;
        if (!isValidNumber(total, 2, 0) || !isCompleteTransferItem(line)) return;
        this.saving = true;
        this.saveError = '';
        const response = this.mergeTarget
            ? this.creation.merge(this.mergeTarget, this.accountId, this.date, line, this.tagIds)
            : this.creation.create(this.buildDraft(line), total, [line]);
        response.pipe(finalize(() => (this.saving = false))).subscribe({
            next: (id) => this.finish(id),
            error: (error) => {
                this.saveError = transferSaveError(error);
                if (error instanceof HttpErrorResponse && error.status === 409) this.linkedItems.retry();
            },
        });
    }

    public canHandOff(form: NgForm): boolean {
        const numericFields = ['quantity', 'price', 'discount'];
        return (
            !this.mergeTarget &&
            this.canContinue &&
            numericFields.every((name) => {
                const errors = form.controls[name]?.errors;
                return !errors || Object.keys(errors).every((key) => key === 'required');
            })
        );
    }

    public continueInEditor(form: NgForm): void {
        if (!this.canHandOff(form)) return;
        this.editorDraft = this.buildDraft(this.buildLine());
        this.title.nativeElement.focus();
    }

    private buildLine(): ShoppingItemDraft {
        return {
            id: this.item?.id,
            name: this.item?.itemName ?? '',
            categoryId: this.item?.categoryId ?? null,
            tags: this.item?.tags ?? [],
            amount: this.quantity,
            price: this.price,
            setDiscount: this.discount ?? 0,
            totalPrice: this.gross,
            packagingId: this.packagingId,
            packagingQuantityUnit: this.numericUnit,
            confirmedLoose: this.confirmedLoose,
            linkedItems: this.linkedItems.selections(this),
        };
    }

    private buildDraft(line: ShoppingItemDraft): NewTransferObject {
        return {
            name: this.name,
            description: this.description,
            date: this.date,
            categoryId: this.categoryId,
            contractorId: this.contractorId,
            originAccountId: this.accountId,
            tagIds: this.tagIds,
            amount: this.baseTotal,
            items: [line],
        };
    }

    public cancel(event?: Event): void {
        event?.preventDefault();
        if (this.busy) return;
        this.dialog.nativeElement.close();
        this.dismissed.emit();
    }

    public get busy(): boolean {
        return this.saving || !!this.fullEditor?.saving;
    }

    public finish(id: number): void {
        this.dialog.nativeElement.close();
        this.saved.emit(id);
    }
}
