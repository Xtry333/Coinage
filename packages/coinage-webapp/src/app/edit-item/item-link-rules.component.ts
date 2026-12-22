import { DecimalPipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, Input, OnChanges } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { NgSelectModule } from '@ng-select/ng-select';

import { ItemLinkRuleDTO, ItemLinkRuleInput, ItemPackagingDTO, ItemWithLastUsedPriceDTO, packagingLabel } from '@app/interfaces';

import { SectionComponent } from '../components/section/section.component';
import { ButtonComponent } from '../core/button/button.component';
import { isValidNumber, NumberInputDirective } from '../core/directives/number-input.directive';
import { CoinageDataService } from '../services/coinage.data-service';

type RuleDraft = Omit<ItemLinkRuleInput, 'companionItemId' | 'multiplier'> & {
    companionItemId: number | null;
    multiplier: number | null;
};

@Component({
    selector: 'app-item-link-rules',
    imports: [ButtonComponent, SectionComponent, FormsModule, NgSelectModule, DecimalPipe, NumberInputDirective],
    templateUrl: './item-link-rules.component.html',
    changeDetection: ChangeDetectionStrategy.Eager,
})
export class ItemLinkRulesComponent implements OnChanges {
    @Input({ required: true }) public itemId!: number;
    @Input() public asCompanion = false;
    @Input() public sectionClass?: string;
    public rules: ItemLinkRuleDTO[] = [];
    public sourcePackages: ItemPackagingDTO[] = [];
    public companionPackages: ItemPackagingDTO[] = [];
    public items: ItemWithLastUsedPriceDTO[] = [];
    public currencies: string[] = [];
    public draft?: RuleDraft;
    public editingRule?: ItemLinkRuleDTO;
    public loading = false;
    public loadingPackages = false;
    public saving = false;
    public loadError = false;
    public packageLoadError = false;
    public error = '';
    public readonly packagingLabel = packagingLabel;
    private loadRequest = 0;
    private packageRequest = 0;

    public constructor(private readonly data: CoinageDataService) {}

    public ngOnChanges(): void {
        this.cancelEdit();
        this.rules = [];
        this.sourcePackages = [];
        void this.load();
    }

    public async load(): Promise<void> {
        const request = ++this.loadRequest;
        const id = this.itemId;
        this.loading = true;
        this.loadError = false;
        try {
            if (this.asCompanion) {
                const rules = await this.data.getItemLinkRules(id, true);
                if (request === this.loadRequest) this.rules = rules;
                return;
            }
            const [rules, packages, items, currencies] = await Promise.all([
                this.data.getItemLinkRules(id),
                this.data.getItemPackaging(id),
                this.data.getAllItems(),
                this.data.getLinkedItemCurrencies(),
            ]);
            if (request !== this.loadRequest) return;
            this.rules = rules;
            this.sourcePackages = packages;
            this.items = items.filter((item) => item.id !== id);
            this.currencies = currencies;
        } catch {
            if (request === this.loadRequest) this.loadError = true;
        } finally {
            if (request === this.loadRequest) this.loading = false;
        }
    }

    public edit(rule?: ItemLinkRuleDTO): void {
        this.editingRule = rule;
        this.error = '';
        this.draft = {
            sourcePackagingId: rule?.sourcePackagingId ?? null,
            companionItemId: rule?.companionItemId ?? null,
            companionPackagingId: rule?.companionPackagingId ?? null,
            quantityBasis: rule?.quantityBasis ?? 'unit',
            multiplier: rule?.multiplier ?? 1,
            defaultUnitPrice: rule?.defaultUnitPrice ?? null,
            currencySymbol: rule?.currencySymbol ?? null,
            mode: rule?.mode ?? 'auto',
        };
        void this.loadEditOptions();
    }

    public cancelEdit(): void {
        this.packageRequest++;
        this.draft = undefined;
        this.editingRule = undefined;
        this.loadingPackages = false;
        this.packageLoadError = false;
        this.error = '';
    }

    public changeCompanion(itemId: number | null): void {
        if (!this.draft) return;
        this.draft.companionItemId = itemId ?? null;
        this.draft.companionPackagingId = null;
        void this.loadEditOptions();
    }

    public async loadEditOptions(): Promise<void> {
        const request = ++this.packageRequest;
        const id = this.draft?.companionItemId;
        const sourceId = this.asCompanion ? this.editingRule?.sourceItemId : undefined;
        this.companionPackages = [];
        this.packageLoadError = false;
        this.loadingPackages = id != null;
        if (id == null) return;
        try {
            const [companionPackages, sourcePackages, currencies] = await Promise.all([
                this.data.getItemPackaging(id),
                sourceId == null ? this.sourcePackages : this.data.getItemPackaging(sourceId),
                sourceId == null ? this.currencies : this.data.getLinkedItemCurrencies(),
            ]);
            if (request !== this.packageRequest) return;
            this.companionPackages = companionPackages;
            if (sourceId != null) {
                this.sourcePackages = sourcePackages;
                this.currencies = currencies;
            }
        } catch {
            if (request === this.packageRequest) this.packageLoadError = true;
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
        if (this.saving || this.loadingPackages || this.packageLoadError || !draft?.companionItemId || !isValidNumber(draft.multiplier, 6, 0.000001)) return;
        if (
            (draft.defaultUnitPrice === null) !== (draft.currencySymbol === null) ||
            (draft.defaultUnitPrice !== null && !isValidNumber(draft.defaultUnitPrice, 6, 0))
        ) {
            this.error = 'Enter both a default price and its currency, or leave both blank.';
            return;
        }
        const request = this.loadRequest;
        const rule = this.editingRule;
        const sourceId = rule?.sourceItemId ?? this.itemId;
        this.saving = true;
        this.error = '';
        try {
            const saved = await this.data.saveItemLinkRule(
                sourceId,
                { ...draft, companionItemId: draft.companionItemId, multiplier: draft.multiplier },
                rule?.id,
            );
            if (request === this.loadRequest) {
                this.rules = [...this.rules.filter((entry) => entry.id !== rule?.id), saved];
                this.cancelEdit();
            }
        } catch (error) {
            if (request === this.loadRequest) this.error = this.errorMessage(error, 'Could not save the linked-item rule.');
        } finally {
            this.saving = false;
        }
    }

    public async delete(rule: ItemLinkRuleDTO): Promise<void> {
        if (this.saving) return;
        const request = this.loadRequest;
        this.saving = true;
        this.error = '';
        try {
            await this.data.deleteItemLinkRule(rule.sourceItemId, rule.id);
            if (request !== this.loadRequest) return;
            this.rules = this.rules.filter((entry) => entry.id !== rule.id);
            if (this.editingRule?.id === rule.id) this.cancelEdit();
        } catch (error) {
            if (request === this.loadRequest) this.error = this.errorMessage(error, 'Could not delete the linked-item rule.');
        } finally {
            this.saving = false;
        }
    }

    private errorMessage(error: unknown, fallback: string): string {
        return error instanceof HttpErrorResponse && typeof error.error?.message === 'string' ? error.error.message : fallback;
    }
}
