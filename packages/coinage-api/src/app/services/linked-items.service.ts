import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, EntityManager, In, QueryFailedError } from 'typeorm';

import {
    ItemLinkRuleDTO,
    ItemLinkRuleInput,
    LinkedItemOption,
    LinkedItemPreviewLine,
    LinkedItemPreviewRequest,
    LinkedItemSelection,
    LinkedItemSourceDTO,
    linkedItemQuantity,
    roundMoney,
} from '@app/interfaces';

import { Currency } from '../entities/Currency.entity';
import { Item } from '../entities/Item.entity';
import { ItemLinkRule } from '../entities/ItemLinkRule.entity';
import { ItemPackaging } from '../entities/ItemPackaging.entity';
import { TransferItem } from '../entities/TransferItem.entity';

type PurchaseLine = LinkedItemPreviewLine & LinkedItemSourceDTO;
type ApplicableRule = { rule: ItemLinkRule; option: LinkedItemOption };

export interface ResolvedCompanion {
    parentIndex: number;
    existingLineIndex?: number;
    itemId: number;
    packagingId: number | null;
    quantity: number;
    unitPrice: number;
    quantityFactor: number | null;
}

@Injectable()
export class LinkedItemsService {
    public constructor(private readonly dataSource: DataSource) {}

    public async list(itemId: number, asCompanion = false): Promise<ItemLinkRuleDTO[]> {
        const rules = await this.dataSource.getRepository(ItemLinkRule).find({
            where: asCompanion ? { companionItemId: itemId } : { sourceItemId: itemId },
            relations: { sourceItem: true, sourcePackaging: true, companionItem: true, companionPackaging: true },
            loadEagerRelations: false,
            order: { id: 'ASC' },
        });
        return rules.map((rule) => this.toDTO(rule));
    }

    public async currencies(): Promise<string[]> {
        const currencies = await this.dataSource.getRepository(Currency).find({ select: { symbol: true }, order: { symbol: 'ASC' } });
        return currencies.map((currency) => currency.symbol);
    }

    public async save(itemId: number, input: ItemLinkRuleInput, id?: number): Promise<ItemLinkRuleDTO> {
        if (input.companionItemId === itemId) throw new BadRequestException('An item cannot be its own companion.');
        const currencySymbol = input.currencySymbol?.trim() || null;
        const defaultUnitPrice = input.defaultUnitPrice ?? null;
        if ((currencySymbol === null) !== (defaultUnitPrice === null)) {
            throw new BadRequestException('Enter both a default price and its currency, or leave both blank.');
        }
        try {
            return await this.dataSource.transaction(async (manager) => {
                const sourceItem = await this.lockSource(manager, itemId);
                const items = manager.getRepository(Item);
                const companion = await items.findOne({ where: { id: input.companionItemId }, loadEagerRelations: false });
                if (!companion || companion.isArchived) throw new BadRequestException('Select an active companion item.');
                const sourcePackaging = await this.activePackaging(manager, input.sourcePackagingId, itemId);
                const companionPackaging = await this.activePackaging(manager, input.companionPackagingId, companion.id);
                if (currencySymbol && !(await manager.getRepository(Currency).existsBy({ symbol: currencySymbol }))) {
                    throw new BadRequestException('Select a configured currency.');
                }
                const repository = manager.getRepository(ItemLinkRule);
                // A revised rule gets a new ID so an open purchase cannot silently accept different defaults.
                if (id !== undefined && !(await repository.delete({ id, sourceItemId: itemId })).affected) {
                    throw new NotFoundException('Linked-item rule not found.');
                }
                const saved = await repository.save(
                    repository.create({
                        sourceItemId: itemId,
                        companionItemId: companion.id,
                        sourcePackagingId: sourcePackaging?.id ?? null,
                        companionPackagingId: companionPackaging?.id ?? null,
                        quantityBasis: input.quantityBasis,
                        multiplier: input.multiplier,
                        defaultUnitPrice,
                        currencySymbol,
                        mode: input.mode,
                    }),
                );
                return this.toDTO({ ...saved, sourceItem, sourcePackaging, companionItem: companion, companionPackaging });
            });
        } catch (error) {
            if (error instanceof QueryFailedError && (error.driverError as { code?: string }).code === '23505') {
                throw new ConflictException('This companion already has a rule for the selected item or package.');
            }
            throw error;
        }
    }

    public async delete(itemId: number, id: number): Promise<void> {
        if (!(await this.dataSource.getRepository(ItemLinkRule).delete({ id, sourceItemId: itemId })).affected) {
            throw new NotFoundException('Linked-item rule not found.');
        }
    }

    public async preview(request: LinkedItemPreviewRequest): Promise<LinkedItemOption[][]> {
        const plans = await this.plan(request.lines, request.currencySymbol, request.matchExisting ?? false, this.dataSource.manager);
        return plans.map((rules) => rules.map(({ option }) => option));
    }

    public async resolve(
        lines: PurchaseLine[],
        currencySymbol: string | undefined,
        manager: EntityManager,
        matchExisting = false,
    ): Promise<ResolvedCompanion[]> {
        const plans = await this.plan(lines, currencySymbol, matchExisting, manager);
        const claimed = new Set<number>();
        const explicit = lines.map((line, parentIndex) => {
            const choices = line.linkedItems;
            if (choices == null) return undefined;
            if (new Set(choices.map((choice) => choice.ruleId)).size !== choices.length) {
                throw new BadRequestException('A companion can only be selected once for each purchase line.');
            }
            return choices.map((choice) => {
                const plan = plans[parentIndex].find(({ rule }) => rule.id === choice.ruleId);
                if (!plan) throw new ConflictException('Linked-item rules changed. Refresh the linked items and review your choices.');
                if (choice.existingLineIndex != null) {
                    if (!plan.option.existingLineIndices.includes(choice.existingLineIndex)) {
                        throw new BadRequestException(plan.option.issue ?? 'Select a compatible receipt line to link.');
                    }
                    if (claimed.has(choice.existingLineIndex)) {
                        throw new BadRequestException('A matching receipt line can only be linked to one purchase line.');
                    }
                    claimed.add(choice.existingLineIndex);
                }
                return { plan, choice };
            });
        });

        return lines.flatMap((line, parentIndex) => {
            const selected = explicit[parentIndex];
            if (claimed.has(parentIndex)) {
                if (selected?.length) throw new BadRequestException('A linked companion cannot have companions of its own.');
                return [];
            }
            const choices =
                selected ??
                plans[parentIndex]
                    .filter(({ option }) => option.autoAdd && linkedItemQuantity(line.quantity, option.quantityFactor ?? 0) > 0)
                    .map((plan) => ({ plan, choice: { ruleId: plan.rule.id } }));
            return choices.map(({ plan, choice }) => this.resolveChoice(lines, parentIndex, plan, choice));
        });
    }

    private async plan(
        lines: LinkedItemPreviewLine[],
        currencySymbol: string | undefined,
        matchExisting: boolean,
        manager: EntityManager,
    ): Promise<ApplicableRule[][]> {
        const sourceIds = [
            ...new Set(lines.flatMap((line) => (line.included !== false && this.isPurchase(line) && line.itemId != null ? [line.itemId] : []))),
        ];
        if (!sourceIds.length) return lines.map(() => []);
        const rules = await manager.getRepository(ItemLinkRule).find({
            where: { sourceItemId: In(sourceIds), sourceItem: { isArchived: false } },
            relations: { companionItem: true },
            loadEagerRelations: false,
            order: { id: 'ASC' },
        });
        if (!rules.length) return lines.map(() => []);

        const packagingIds = [
            ...new Set([...lines.map((line) => line.packagingId), ...rules.map((rule) => rule.companionPackagingId)].filter((id): id is number => id != null)),
        ];
        const packages = new Map(
            (packagingIds.length ? await manager.getRepository(ItemPackaging).findBy({ id: In(packagingIds) }) : []).map((packaging) => [
                packaging.id,
                packaging,
            ]),
        );
        const bySource = new Map<number, ItemLinkRule[]>();
        for (const rule of rules) {
            const scoped = bySource.get(rule.sourceItemId) ?? [];
            scoped.push(rule);
            bySource.set(rule.sourceItemId, scoped);
        }

        return lines.map((line, index) => {
            if (line.included === false || !this.isPurchase(line) || line.itemId == null) return [];
            const sourcePackage = line.packagingId == null ? undefined : packages.get(line.packagingId);
            if (line.packagingId != null && (!sourcePackage || sourcePackage.itemId !== line.itemId || sourcePackage.isArchived)) return [];
            const pieceCount = sourcePackage?.itemCount ?? 1;
            const isMeasured = line.quantityIsMeasured || (sourcePackage?.quantityUnit ?? line.quantityUnit) != null;
            const hasPieceCount = !isMeasured && Number.isSafeInteger(pieceCount) && pieceCount > 0;
            const applicable = new Map<number, ItemLinkRule>();
            for (const rule of bySource.get(line.itemId) ?? []) {
                if (rule.sourcePackagingId != null && rule.sourcePackagingId !== line.packagingId) continue;
                if (rule.sourcePackagingId !== null || !applicable.has(rule.companionItemId)) applicable.set(rule.companionItemId, rule);
            }
            return [...applicable.values()].map((rule) => {
                const companionPackage = rule.companionPackagingId == null ? undefined : packages.get(rule.companionPackagingId);
                const factor = rule.quantityBasis === 'unit' ? rule.multiplier : hasPieceCount ? pieceCount * rule.multiplier : null;
                const archived = rule.companionItem.isArchived || companionPackage?.isArchived;
                const name = this.itemName(rule.companionItem);
                const matches = matchExisting
                    ? lines.flatMap((candidate, candidateIndex) => {
                          if (index === candidateIndex || !this.isPurchase(candidate)) return [];
                          const candidateName = candidate.name;
                          const sameItem =
                              candidate.itemId === rule.companionItemId ||
                              (candidate.itemId == null &&
                                  !!candidateName &&
                                  [name, rule.companionItem.name].some((value) => this.normalizedName(value) === this.normalizedName(candidateName)));
                          return sameItem ? [candidateIndex] : [];
                      })
                    : [];
                const includedMatches = matches.filter((candidateIndex) => lines[candidateIndex].included !== false);
                const existingLineIndices = archived
                    ? []
                    : includedMatches.filter((candidateIndex) => {
                          const candidate = lines[candidateIndex];
                          return (
                              !candidate.quantityIsMeasured &&
                              (candidate.packagingId ?? null) === rule.companionPackagingId &&
                              (candidate.quantityUnit ?? null) === (companionPackage?.quantityUnit ?? null)
                          );
                      });
                let issue: string | undefined;
                if (archived) issue = 'The companion item or package is archived. Update the linked-item rule.';
                else if (includedMatches.length && !existingLineIndices.length)
                    issue = 'A matching receipt line has different packaging or quantity units. Review it before linking.';
                else if (factor === null && !existingLineIndices.length)
                    issue = 'Per-piece rules need a usable piece count. Review the purchase basis or update the linked-item rule.';
                const unitPrice = currencySymbol === rule.currencySymbol ? rule.defaultUnitPrice : null;
                const canAdd = !archived && !includedMatches.length && factor !== null;
                return {
                    rule,
                    option: {
                        ruleId: rule.id,
                        companionItemId: rule.companionItemId,
                        name,
                        packagingName: companionPackage?.name ?? null,
                        mode: rule.mode,
                        quantityFactor: factor,
                        unitPrice,
                        existingLineIndices,
                        canAdd,
                        autoAdd: canAdd && !matches.length && rule.mode === 'auto' && unitPrice !== null,
                        issue,
                    },
                };
            });
        });
    }

    private resolveChoice(lines: PurchaseLine[], parentIndex: number, { rule, option }: ApplicableRule, choice: LinkedItemSelection): ResolvedCompanion {
        const existingLineIndex = choice.existingLineIndex ?? undefined;
        const existing = existingLineIndex === undefined ? undefined : lines[existingLineIndex];
        if (!existing && (!option.canAdd || option.quantityFactor === null)) {
            throw new BadRequestException(option.issue ?? 'Link the matching receipt line instead of adding another.');
        }
        if (!existing && choice.expectedQuantityFactor != null && option.quantityFactor !== choice.expectedQuantityFactor) {
            throw new ConflictException('The package count changed. Refresh the linked items and review the quantities.');
        }

        const calculated = option.quantityFactor === null ? null : linkedItemQuantity(lines[parentIndex].quantity, option.quantityFactor);
        const quantity = existing?.quantity ?? choice.quantity ?? calculated;
        const unitPrice = existing?.unitPrice ?? choice.unitPrice ?? option.unitPrice;
        if (unitPrice == null || !Number.isFinite(unitPrice) || unitPrice < 0 || Number(unitPrice.toFixed(6)) !== unitPrice) {
            throw new BadRequestException('Enter a nonnegative companion unit price with at most six decimal places.');
        }
        if (quantity == null || !Number.isFinite(quantity) || quantity <= 0 || roundMoney(quantity * unitPrice) >= 1e10) {
            throw new BadRequestException('The linked item quantity or total is out of range.');
        }
        return {
            parentIndex,
            existingLineIndex,
            itemId: rule.companionItemId,
            packagingId: rule.companionPackagingId,
            unitPrice,
            quantity,
            quantityFactor: choice.quantity == null && quantity === calculated ? option.quantityFactor : null,
        };
    }

    private isPurchase(line: LinkedItemPreviewLine): boolean {
        return line.quantity > 0 && line.unitPrice >= 0;
    }

    private async lockSource(manager: EntityManager, id: number): Promise<Item> {
        const item = await manager.getRepository(Item).findOne({ where: { id }, loadEagerRelations: false, lock: { mode: 'pessimistic_write' } });
        if (!item) throw new NotFoundException('Item not found.');
        return item;
    }

    private async activePackaging(manager: EntityManager, id: number | null, itemId: number): Promise<ItemPackaging | null> {
        if (id == null) return null;
        const packaging = await manager.getRepository(ItemPackaging).findOne({
            where: { id, itemId, isArchived: false },
            loadEagerRelations: false,
        });
        if (!packaging) throw new BadRequestException('Select active packaging that belongs to the item.');
        return packaging;
    }

    private toDTO(rule: ItemLinkRule): ItemLinkRuleDTO {
        return {
            id: rule.id,
            sourceItemId: rule.sourceItemId,
            sourcePackagingId: rule.sourcePackagingId,
            companionItemId: rule.companionItemId,
            companionPackagingId: rule.companionPackagingId,
            quantityBasis: rule.quantityBasis,
            multiplier: rule.multiplier,
            defaultUnitPrice: rule.defaultUnitPrice,
            currencySymbol: rule.currencySymbol,
            mode: rule.mode,
            sourceName: this.itemName(rule.sourceItem),
            sourcePackagingName: rule.sourcePackaging?.name ?? null,
            companionName: this.itemName(rule.companionItem),
            companionPackagingName: rule.companionPackaging?.name ?? null,
        };
    }

    private itemName(item: Item): string {
        return [item.brand?.trim(), item.name].filter(Boolean).join(' ');
    }

    private normalizedName(name: string): string {
        return name.trim().replace(/\s+/g, ' ').toLowerCase();
    }
}

export function attachCompanions(lines: (TransferItem | undefined)[], companions: ResolvedCompanion[]): TransferItem[] {
    const generated: TransferItem[] = [];
    for (const companion of companions) {
        const parent = lines[companion.parentIndex];
        if (!parent) throw new Error('Missing parent purchase line.');
        let line: TransferItem;
        if (companion.existingLineIndex === undefined) {
            line = Object.assign(new TransferItem(), {
                itemId: companion.itemId,
                packagingId: companion.packagingId,
                unitPrice: companion.unitPrice,
                quantity: companion.quantity,
                totalSetPrice: roundMoney(companion.quantity * companion.unitPrice),
                totalSetDiscount: 0,
            });
            generated.push(line);
        } else {
            const existing = lines[companion.existingLineIndex];
            if (!existing) throw new Error('Missing linked receipt line.');
            line = existing;
        }
        line.parentLine = parent;
        line.linkedQuantityFactor = companion.quantityFactor;
    }
    return generated;
}
