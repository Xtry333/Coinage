import { LinkedItemOption, LinkedItemPreviewLine, LinkedItemSelection, linkedItemQuantity, roundMoney } from '@app/interfaces';

import { isValidNumber } from '../../core/directives/number-input.directive';
import { CoinageDataService } from '../../services/coinage.data-service';

interface DraftLine extends Omit<LinkedItemPreviewLine, 'quantity' | 'unitPrice'> {
    row: object;
    quantity: number | null;
    unitPrice: number | null;
    initialSelections?: LinkedItemSelection[];
}

interface Choice {
    ruleId: number;
    included: boolean;
    existing?: object;
    quantity?: number | null;
    unitPrice?: number | null;
    currency?: string;
}

export class LinkedItemsDraft {
    public loading = false;
    public error = false;
    public currency?: string;
    private lines: DraftLine[] = [];
    private key = '';
    private version = 0;
    private readonly optionsByRow = new Map<object, LinkedItemOption[]>();
    private readonly choices = new WeakMap<object, Map<number, Choice>>();

    public constructor(
        private readonly data: CoinageDataService,
        private readonly matchExisting = false,
    ) {}

    public async refresh(lines: DraftLine[], currency: string | undefined, force = false): Promise<void> {
        // The resolver only needs presence and sign. Keep current quantities locally for immediate recalculation while typing.
        const preview = lines.map(({ itemId, packagingId, name, included, quantityUnit, quantityIsMeasured, quantity, unitPrice }): LinkedItemPreviewLine => ({
            itemId,
            packagingId,
            name,
            included,
            quantityUnit,
            quantityIsMeasured,
            quantity: quantity != null && quantity > 0 ? 1 : 0,
            unitPrice: unitPrice != null && unitPrice >= 0 ? 0 : -1,
        }));
        const key = JSON.stringify([currency, preview]);
        const sameRows = lines.length === this.lines.length && lines.every((line, index) => line.row === this.lines[index].row);
        this.lines = lines;
        this.currency = currency;
        if (!force && key === this.key && sameRows) return;
        this.key = key;
        const version = ++this.version;
        this.optionsByRow.clear();
        this.error = false;
        this.loading = !!currency && preview.some((line) => line.included !== false && line.itemId != null && line.quantity > 0 && line.unitPrice >= 0);
        if (!this.loading) return;
        try {
            const options = await this.data.previewLinkedItems({ currencySymbol: currency, lines: preview, matchExisting: this.matchExisting });
            if (version !== this.version) return;
            options.forEach((rules, index) => {
                const line = lines[index];
                this.optionsByRow.set(line.row, rules);
                if (!this.choices.has(line.row) && line.initialSelections !== undefined) {
                    for (const option of rules) {
                        const selected = line.initialSelections.find((entry) => entry.ruleId === option.ruleId);
                        this.setChoice(line.row, option, { included: !!selected, quantity: selected?.quantity, unitPrice: selected?.unitPrice });
                    }
                }
            });
        } catch {
            if (version === this.version) this.error = true;
        } finally {
            if (version === this.version) this.loading = false;
        }
    }

    public retry(): void {
        void this.refresh(this.lines, this.currency, true);
    }

    public options(row: object): LinkedItemOption[] {
        return this.optionsByRow.get(row) ?? [];
    }

    public isIncluded(row: object, option: LinkedItemOption): boolean {
        const choice = this.choice(row, option);
        if (choice?.existing) return this.existingLineIndex(row, option) !== undefined;
        if (!option.canAdd) return false;
        return choice?.included ?? option.autoAdd;
    }

    public setIncluded(row: object, option: LinkedItemOption, included: boolean): void {
        this.setChoice(row, option, included ? { ...this.choice(row, option), included } : { included });
    }

    public quantity(row: object, option: LinkedItemOption): number | null {
        const override = this.choice(row, option)?.quantity;
        if (override !== undefined) return override;
        const parentQuantity = this.lines.find((line) => line.row === row)?.quantity;
        return parentQuantity != null && option.quantityFactor != null ? linkedItemQuantity(parentQuantity, option.quantityFactor) : null;
    }

    public hasQuantityOverride(row: object, option: LinkedItemOption): boolean {
        return this.choice(row, option)?.quantity !== undefined;
    }

    public setQuantity(row: object, option: LinkedItemOption, quantity: number | null | undefined): void {
        this.setChoice(row, option, { ...this.choice(row, option), included: true, quantity });
    }

    public unitPrice(row: object, option: LinkedItemOption): number | null {
        const choice = this.choice(row, option);
        return choice && choice.currency === this.currency && choice.unitPrice !== undefined ? choice.unitPrice : option.unitPrice;
    }

    public setUnitPrice(row: object, option: LinkedItemOption, unitPrice: number | null): void {
        this.setChoice(row, option, { ...this.choice(row, option), included: true, unitPrice });
    }

    public existingLineIndex(row: object, option: LinkedItemOption): number | undefined {
        const selected = this.choice(row, option)?.existing;
        return option.existingLineIndices.find((index) => this.lines[index]?.row === selected);
    }

    public existingLineName(index: number): string | undefined {
        return this.lines[index]?.name;
    }

    public linkedParentIndex(row: object): number | undefined {
        if (!this.matchExisting) return undefined;
        const index = this.lines.findIndex((line) => line.row === row);
        const parent = this.lines.findIndex((line) => this.options(line.row).some((option) => this.existingLineIndex(line.row, option) === index));
        return parent < 0 ? undefined : parent;
    }

    public canLink(index: number): boolean {
        const row = this.lines[index]?.row;
        return !!row && this.linkedParentIndex(row) === undefined && this.options(row).every((option) => this.existingLineIndex(row, option) === undefined);
    }

    public linkExisting(row: object, option: LinkedItemOption, index?: number): void {
        if (index !== undefined && !this.canLink(index)) return;
        this.setChoice(row, option, { included: index !== undefined, existing: index === undefined ? undefined : this.lines[index].row });
    }

    public selections(row: object): LinkedItemSelection[] | undefined {
        if (!this.optionsByRow.has(row)) return undefined;
        if (this.linkedParentIndex(row) !== undefined) return [];
        return this.options(row)
            .filter((option) => this.isIncluded(row, option))
            .map((option) => {
                const existingLineIndex = this.existingLineIndex(row, option);
                return existingLineIndex !== undefined
                    ? { ruleId: option.ruleId, existingLineIndex }
                    : {
                          ruleId: option.ruleId,
                          unitPrice: this.unitPrice(row, option) ?? undefined,
                          quantity: this.choice(row, option)?.quantity ?? undefined,
                          expectedQuantityFactor: option.quantityFactor ?? undefined,
                      };
            });
    }

    public total(row?: object): number {
        const lines = row ? this.lines.filter((line) => line.row === row) : this.lines;
        return roundMoney(
            lines.reduce((sum, line) => sum + this.additions(line.row).reduce((subtotal, option) => subtotal + this.lineTotal(line.row, option), 0), 0),
        );
    }

    public lineTotal(row: object, option: LinkedItemOption): number {
        return roundMoney((this.quantity(row, option) ?? 0) * (this.unitPrice(row, option) ?? 0));
    }

    public get valid(): boolean {
        return !this.loading && !this.error && this.lines.every(({ row }) => this.additions(row).every((option) => this.validNumbers(row, option)));
    }

    public validNumbers(row: object, option: LinkedItemOption): boolean {
        const quantity = this.quantity(row, option);
        const price = this.unitPrice(row, option);
        return isValidNumber(quantity, 6, 0.000001) && isValidNumber(price, 6, 0) && roundMoney(quantity * price) < 1e10;
    }

    private additions(row: object): LinkedItemOption[] {
        return this.linkedParentIndex(row) === undefined ? this.options(row).filter((option) => option.canAdd && this.isIncluded(row, option)) : [];
    }

    private choice(row: object, option: LinkedItemOption): Choice | undefined {
        const choice = this.choices.get(row)?.get(option.companionItemId);
        if (!choice || (choice.included && choice.ruleId !== option.ruleId)) return undefined;
        return choice.currency === this.currency ? choice : { ...choice, unitPrice: undefined };
    }

    private setChoice(row: object, option: LinkedItemOption, choice: Omit<Choice, 'ruleId'>): void {
        const choices = this.choices.get(row) ?? new Map<number, Choice>();
        choices.set(option.companionItemId, { ...choice, ruleId: option.ruleId, currency: this.currency });
        this.choices.set(row, choices);
    }
}
