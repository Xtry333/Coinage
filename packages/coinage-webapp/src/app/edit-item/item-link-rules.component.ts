import { DecimalPipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, Input, OnChanges } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { NgSelectModule } from '@ng-select/ng-select';

import { ItemLinkRuleDTO, ItemLinkRuleInput, ItemPackagingDTO, ItemWithLastUsedPriceDTO, packagingLabel } from '@app/interfaces';

import { isValidNumber, NumberInputDirective } from '../core/directives/number-input.directive';
import { CoinageDataService } from '../services/coinage.data-service';

type RuleDraft = Omit<ItemLinkRuleInput, 'companionItemId' | 'multiplier'> & {
    companionItemId: number | null;
    multiplier: number | null;
};

@Component({
    selector: 'app-item-link-rules',
    imports: [FormsModule, NgSelectModule, DecimalPipe, NumberInputDirective],
    templateUrl: './item-link-rules.component.html',
    changeDetection: ChangeDetectionStrategy.Eager,
})
export class ItemLinkRulesComponent implements OnChanges {
    @Input({ required: true }) public itemId!: number;
    public rules: ItemLinkRuleDTO[] = [];
    public sourcePackages: ItemPackagingDTO[] = [];
    public companionPackages: ItemPackagingDTO[] = [];
    public items: ItemWithLastUsedPriceDTO[] = [];
    public currencies: string[] = [];
    public draft?: RuleDraft;
    public ruleId?: number;
    public loading = false;
    public loadingPackages = false;
    public saving = false;
    public loadError = false;
    public error = '';
    public readonly packagingLabel = packagingLabel;
    private packageRequest = 0;

    public constructor(private readonly data: CoinageDataService) {}

    public ngOnChanges(): void {
        this.draft = undefined;
        void this.load();
    }

    public async load(): Promise<void> {
        const id = this.itemId;
        this.loading = true;
        this.loadError = false;
        try {
            const [rules, packages, items, currencies] = await Promise.all([
                this.data.getItemLinkRules(id),
                this.data.getItemPackaging(id),
                this.data.getAllItems(),
                this.data.getLinkedItemCurrencies(),
            ]);
            if (id !== this.itemId) return;
            this.rules = rules;
            this.sourcePackages = packages;
            this.items = items.filter((item) => item.id !== id);
            this.currencies = currencies;
        } catch {
            if (id === this.itemId) this.loadError = true;
        } finally {
            if (id === this.itemId) this.loading = false;
        }
    }

    public edit(rule?: ItemLinkRuleDTO): void {
        this.ruleId = rule?.id;
        this.error = '';
        this.draft = rule
            ? { ...rule }
            : {
                  sourcePackagingId: null,
                  companionItemId: null,
                  companionPackagingId: null,
                  quantityBasis: 'unit',
                  multiplier: 1,
                  defaultUnitPrice: null,
                  currencySymbol: null,
                  mode: 'auto',
              };
        void this.loadCompanionPackages();
    }

    public changeCompanion(itemId: number | null): void {
        if (!this.draft) return;
        this.draft.companionItemId = itemId ?? null;
        this.draft.companionPackagingId = null;
        void this.loadCompanionPackages();
    }

    private async loadCompanionPackages(): Promise<void> {
        const request = ++this.packageRequest;
        const id = this.draft?.companionItemId;
        this.companionPackages = [];
        this.loadingPackages = id != null;
        if (id == null) return;
        try {
            const packages = await this.data.getItemPackaging(id);
            if (request === this.packageRequest) this.companionPackages = packages;
        } catch {
            if (request === this.packageRequest) this.error = 'Could not load companion packaging. Select the item again to retry.';
        } finally {
            if (request === this.packageRequest) this.loadingPackages = false;
        }
    }

    public scopeLabel(id: number | null): string {
        if (id === null) return 'Item default';
        const packaging = this.sourcePackages.find((entry) => entry.id === id);
        return packaging ? `${packagingLabel(packaging)}${packaging.isArchived ? ' (archived)' : ''}` : `Package #${id}`;
    }

    public async save(): Promise<void> {
        const draft = this.draft;
        if (this.saving || !draft?.companionItemId || !isValidNumber(draft.multiplier, 6, 0.000001)) return;
        if (
            (draft.defaultUnitPrice === null) !== (draft.currencySymbol === null) ||
            (draft.defaultUnitPrice !== null && !isValidNumber(draft.defaultUnitPrice, 6, 0))
        ) {
            this.error = 'Enter both a default price and its currency, or leave both blank.';
            return;
        }
        const itemId = this.itemId;
        const id = this.ruleId;
        this.saving = true;
        this.error = '';
        try {
            const saved = await this.data.saveItemLinkRule(itemId, { ...draft, companionItemId: draft.companionItemId, multiplier: draft.multiplier }, id);
            if (itemId === this.itemId) {
                this.rules = [...this.rules.filter((rule) => rule.id !== id), saved];
                this.draft = undefined;
            }
        } catch (error) {
            this.error = this.errorMessage(error, 'Could not save the linked-item rule.');
        } finally {
            this.saving = false;
        }
    }

    public async delete(rule: ItemLinkRuleDTO): Promise<void> {
        if (this.saving) return;
        this.saving = true;
        this.error = '';
        try {
            await this.data.deleteItemLinkRule(this.itemId, rule.id);
            this.rules = this.rules.filter((entry) => entry.id !== rule.id);
            if (this.ruleId === rule.id) this.draft = undefined;
        } catch (error) {
            this.error = this.errorMessage(error, 'Could not delete the linked-item rule.');
        } finally {
            this.saving = false;
        }
    }

    private errorMessage(error: unknown, fallback: string): string {
        return error instanceof HttpErrorResponse && typeof error.error?.message === 'string' ? error.error.message : fallback;
    }
}
