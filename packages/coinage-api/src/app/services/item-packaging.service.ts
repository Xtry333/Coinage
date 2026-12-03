import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, EntityManager, In, QueryFailedError } from 'typeorm';

import {
    calculatePackagingContents,
    getPackagingMeasurements,
    ItemPackagingDTO,
    ItemPackagingInput,
    ItemPackagingSaveInput,
    legacyPackagingContents,
    normalizeMeasurementUnit,
    PACKAGING_QUANTITY_UNITS,
    PackagingMeasurement,
    validatePackagingMeasurements,
} from '@app/interfaces';

import { Item } from '../entities/Item.entity';
import { ItemLinkRule } from '../entities/ItemLinkRule.entity';
import { ItemPackaging } from '../entities/ItemPackaging.entity';
import { PackagingMeasurementEntity } from '../entities/PackagingMeasurement.entity';
import { TransferItem } from '../entities/TransferItem.entity';

export function toPackagingDTO(packaging: ItemPackaging): ItemPackagingDTO {
    const contents = packaging.contents ?? packaging;
    const measurements = getPackagingMeasurements({ measurements: contents.measurements ?? [] });
    const legacy = legacyPackagingContents(measurements);
    return {
        id: packaging.id,
        itemId: packaging.itemId,
        name: packaging.name,
        quantityUnit: packaging.quantityUnit ?? null,
        containedPackagingId: packaging.containedPackagingId ?? null,
        containedCount: packaging.containedCount ?? null,
        containedPackagingName: packaging.contents?.containedName ?? null,
        nestingDepth: packaging.contents?.nestingDepth ?? 1,
        measurements,
        ...legacy,
        itemCount: packaging.contents?.itemCount ?? legacy.itemCount,
        barcode: packaging.barcode,
        isPreferred: packaging.isPreferred,
        isArchived: packaging.isArchived,
    };
}

export function validatePackaging(data: ItemPackagingInput): void {
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new BadRequestException('Invalid packaging.');
    if (data.name !== undefined && (typeof data.name !== 'string' || !data.name.trim() || data.name.trim().length > 64)) {
        throw new BadRequestException('Packaging name must be 1–64 characters.');
    }
    if (data.containedPackagingId != null) {
        if (
            !Number.isSafeInteger(data.containedPackagingId) ||
            data.containedPackagingId <= 0 ||
            !Number.isSafeInteger(data.containedCount) ||
            data.containedCount == null ||
            data.containedCount <= 0 ||
            data.containedCount > 2147483647
        ) {
            throw new BadRequestException('Select a contained package and a positive integer count.');
        }
        if (
            (data.measurements === undefined && [data.weight, data.weightUnit, data.volume, data.volumeUnit, data.itemCount].some((value) => value != null)) ||
            (Array.isArray(data.measurements) && data.measurements.length > 0)
        ) {
            throw new BadRequestException('Outer-package contents are calculated from the contained package; do not enter totals.');
        }
    } else if (data.containedCount != null) {
        throw new BadRequestException('A contained count requires a contained package.');
    }
    try {
        if (data.measurements !== undefined) validatePackagingMeasurements(data.measurements);
        else validatePackagingMeasurements(getPackagingMeasurements(data));
    } catch (error) {
        throw new BadRequestException(error instanceof Error ? error.message : 'Invalid package measurements.');
    }
    if (data.quantityUnit != null) {
        if (typeof data.quantityUnit !== 'string' || !(PACKAGING_QUANTITY_UNITS as readonly string[]).includes(normalizeMeasurementUnit(data.quantityUnit))) {
            throw new BadRequestException('Select a supported variable quantity unit.');
        }
        if (getPackagingMeasurements(data).length > 0 || data.containedPackagingId != null) {
            throw new BadRequestException('Variable-quantity packaging cannot have fixed contents or containment.');
        }
    }
    if (data.barcode != null && (typeof data.barcode !== 'string' || data.barcode.length > 64)) {
        throw new BadRequestException('Barcode must be at most 64 characters.');
    }
    if (data.isPreferred !== undefined && typeof data.isPreferred !== 'boolean') throw new BadRequestException('Invalid preferred flag.');
    if (getPackagingMeasurements(data).length === 0 && data.containedPackagingId == null && !data.name) {
        throw new BadRequestException('Specify a packaging name or measurements.');
    }
}

export async function replacePackagingMeasurements(manager: EntityManager, packaging: ItemPackaging, measurements: PackagingMeasurement[]): Promise<void> {
    const repository = manager.getRepository(PackagingMeasurementEntity);
    await repository.delete({ packagingId: packaging.id });
    packaging.measurements = measurements.map((measurement) => repository.create({ ...measurement, packagingId: packaging.id }));
    if (packaging.measurements.length > 0) await repository.save(packaging.measurements);
    Object.assign(packaging, legacyPackagingContents(measurements));
}

@Injectable()
export class ItemPackagingService {
    public constructor(private readonly dataSource: DataSource) {}

    public async list(itemId: number): Promise<ItemPackagingDTO[]> {
        if (!(await this.dataSource.getRepository(Item).exists({ where: { id: itemId }, loadEagerRelations: false })))
            throw new NotFoundException('Item not found.');
        const variants = await this.dataSource.getRepository(ItemPackaging).find({
            where: { itemId },
            order: { isArchived: 'ASC', isPreferred: 'DESC', id: 'ASC' },
        });
        if (variants.length === 0) return [];
        const references = await this.dataSource
            .getRepository(TransferItem)
            .createQueryBuilder('line')
            .select('line.packagingId', 'packagingId')
            .distinct(true)
            .where('line.itemId = :itemId', { itemId })
            .andWhere('line.packagingId IS NOT NULL')
            .getRawMany<{ packagingId: number }>();
        const usedIds = new Set(references.map((reference) => reference.packagingId));
        const variantIds = In(variants.map((variant) => variant.id));
        const ruleReferences = await this.dataSource.getRepository(ItemLinkRule).find({
            where: [{ sourcePackagingId: variantIds }, { companionPackagingId: variantIds }],
            select: { sourcePackagingId: true, companionPackagingId: true },
        });
        for (const rule of ruleReferences) {
            if (rule.sourcePackagingId != null) usedIds.add(rule.sourcePackagingId);
            if (rule.companionPackagingId != null) usedIds.add(rule.companionPackagingId);
        }
        const containedIds = new Set(variants.map((variant) => variant.containedPackagingId));
        return variants.map((variant) => ({
            ...toPackagingDTO(variant),
            canDelete: !usedIds.has(variant.id) && !containedIds.has(variant.id),
        }));
    }

    private async lockItem(manager: EntityManager, itemId: number): Promise<void> {
        const item = await manager.getRepository(Item).findOne({ where: { id: itemId }, lock: { mode: 'pessimistic_write' }, loadEagerRelations: false });
        if (!item) throw new NotFoundException('Item not found.');
    }

    private async updateItemEditedDate(manager: EntityManager, itemId: number): Promise<void> {
        await manager.getRepository(Item).update({ id: itemId }, { editedDate: new Date() });
    }

    public async save(itemId: number, data: ItemPackagingSaveInput, replacedId?: number): Promise<ItemPackagingDTO> {
        validatePackaging(data);
        const measurements = getPackagingMeasurements(data);
        const quantityUnit = data.quantityUnit == null ? null : normalizeMeasurementUnit(data.quantityUnit);
        const normalized: ItemPackagingInput = { ...data, measurements, quantityUnit };
        if (
            (data.correctExistingPackaging !== undefined && typeof data.correctExistingPackaging !== 'boolean') ||
            (data.acknowledgeHistoricalImpact !== undefined && typeof data.acknowledgeHistoricalImpact !== 'boolean')
        ) {
            throw new BadRequestException('Invalid historical correction option.');
        }
        if (data.correctExistingPackaging && data.acknowledgeHistoricalImpact !== true) {
            throw new BadRequestException('Acknowledge the historical impact before correcting existing packaging.');
        }
        if (data.correctExistingPackaging && !replacedId) throw new BadRequestException('Select an existing package to correct.');
        return this.dataSource.transaction(async (manager) => {
            await this.lockItem(manager, itemId);
            const repository = manager.getRepository(ItemPackaging);
            const previous = replacedId ? await repository.findOneBy({ id: replacedId, itemId }) : null;
            if (replacedId && (!previous || (previous.isArchived && !data.correctExistingPackaging))) {
                throw new NotFoundException('Packaging variant not found or archived.');
            }
            if (previous && data.correctExistingPackaging && (previous.quantityUnit ?? null) !== quantityUnit) {
                throw new BadRequestException('Changing the quantity unit requires a replacement package to preserve historical purchases.');
            }
            const variants = data.containedPackagingId != null || data.correctExistingPackaging ? await repository.find({ where: { itemId } }) : [];
            const byId = new Map<number, ItemPackagingInput & { id: number }>(variants.map((p) => [p.id, p]));
            let derived: ReturnType<typeof calculatePackagingContents> | undefined;
            let containedName: string | null = null;
            let nestingDepth = 1;
            if (data.containedPackagingId != null) {
                const child = byId.get(data.containedPackagingId);
                if (!child) throw new BadRequestException('Contained packaging must belong to the same product.');
                const path = new Set<number>();
                let current: (ItemPackagingInput & { id: number }) | undefined = child;
                while (current) {
                    if (current.id === replacedId || path.has(current.id)) throw new BadRequestException('Packaging cannot contain itself or form a cycle.');
                    path.add(current.id);
                    if (path.size >= 32) throw new BadRequestException('Packaging nesting cannot exceed 32 levels.');
                    current = current.containedPackagingId != null ? byId.get(current.containedPackagingId) : undefined;
                }
                nestingDepth = path.size + 1;
                try {
                    derived = calculatePackagingContents(normalized, byId);
                } catch (error) {
                    throw new BadRequestException(error instanceof Error ? error.message : 'Invalid contained packaging.');
                }
                containedName = child.name ?? null;
            }
            if (data.correctExistingPackaging && previous) {
                byId.set(previous.id, { ...normalized, id: previous.id });
                try {
                    // A correction also changes every outer package using this version.
                    for (const variant of byId.values()) calculatePackagingContents(variant, byId);
                } catch (error) {
                    throw new BadRequestException(error instanceof Error ? error.message : 'Invalid contained packaging.');
                }
            }
            const preferred = previous?.isArchived ? false : (data.isPreferred ?? previous?.isPreferred ?? false);
            // Preserve historical versions unless a correction has been explicitly acknowledged.
            if (previous && !data.correctExistingPackaging) await repository.update(previous.id, { isArchived: true, isPreferred: false });
            if (preferred) await repository.update({ itemId, isPreferred: true }, { isPreferred: false });
            if (previous && data.correctExistingPackaging) {
                // Clear leaf rows before a possible conversion to a composite package.
                await manager.getRepository(PackagingMeasurementEntity).delete({ packagingId: previous.id });
            }
            const saved = await repository.save(
                repository.create({
                    ...(data.correctExistingPackaging && previous ? { id: previous.id } : {}),
                    itemId,
                    name: data.name?.trim() || previous?.name || 'Package',
                    quantityUnit,
                    containedPackagingId: data.containedPackagingId ?? null,
                    containedCount: data.containedCount ?? null,
                    barcode: data.barcode?.trim() || null,
                    isPreferred: preferred,
                    isArchived: data.correctExistingPackaging ? (previous?.isArchived ?? false) : false,
                }),
            );
            await replacePackagingMeasurements(manager, saved, measurements);
            await this.updateItemEditedDate(manager, itemId);
            const dto = toPackagingDTO(saved);
            return derived ? { ...dto, ...derived, containedPackagingName: containedName, nestingDepth } : dto;
        });
    }

    public async setState(itemId: number, id: number, action: 'prefer' | 'archive' | 'unarchive'): Promise<void> {
        await this.dataSource.transaction(async (manager) => {
            await this.lockItem(manager, itemId);
            const repository = manager.getRepository(ItemPackaging);
            const variant = await repository.findOneBy({ id, itemId });
            if (action === 'unarchive') {
                if (!variant) throw new NotFoundException('Packaging variant not found.');
                if (!variant.isArchived) return;
                await repository.update(id, { isArchived: false, isPreferred: false });
            } else if (!variant || variant.isArchived) {
                throw new NotFoundException('Active packaging variant not found.');
            } else if (action === 'prefer') {
                await repository.update({ itemId, isPreferred: true }, { isPreferred: false });
                await repository.update(id, { isPreferred: true });
            } else {
                await repository.update(id, { isArchived: true, isPreferred: false });
            }
            await this.updateItemEditedDate(manager, itemId);
        });
    }

    public async delete(itemId: number, id: number): Promise<void> {
        const inUseMessage = 'Packaging is in use by a transfer, another package or a linked-item rule and cannot be deleted.';
        try {
            await this.dataSource.transaction(async (manager) => {
                await this.lockItem(manager, itemId);
                const repository = manager.getRepository(ItemPackaging);
                if (!(await repository.findOneBy({ id, itemId }))) throw new NotFoundException('Packaging variant not found.');
                const usedByTransfer = await manager.getRepository(TransferItem).exists({ where: { packagingId: id }, loadEagerRelations: false });
                const usedByPackage = await repository.exists({ where: { containedPackagingId: id }, loadEagerRelations: false });
                if (usedByTransfer || usedByPackage) throw new ConflictException(inUseMessage);
                // Restrictive foreign keys also protect against references added after the checks.
                await repository.delete({ id, itemId });
                await this.updateItemEditedDate(manager, itemId);
            });
        } catch (error) {
            if (error instanceof QueryFailedError && (error.driverError as { code?: string }).code === '23503') {
                throw new ConflictException(inUseMessage);
            }
            throw error;
        }
    }

    // Omission preserves an existing line's package; explicit null records a loose purchase.
    public async resolve(itemId: number, id: number | null | undefined, previous?: TransferItem, manager?: EntityManager): Promise<ItemPackaging | null> {
        if (id === null) return null;
        if (id !== undefined) {
            if (!Number.isSafeInteger(id) || id <= 0) throw new BadRequestException('Invalid packaging variant.');
            const packaging = await (manager ?? this.dataSource).getRepository(ItemPackaging).findOneBy({ id, itemId });
            if (!packaging) throw new BadRequestException('Packaging variant does not belong to this item.');
            return packaging;
        }
        if (previous?.packagingId && previous.itemId === itemId) {
            return this.resolve(itemId, previous.packagingId, undefined, manager);
        }
        return null;
    }
}
