import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';

import { BaseResponseDTO, calculatePackagingContents, getPackagingMeasurements, ItemPackagingInput, UpdateSharedContainerDTO } from '@app/interfaces';

import { Container } from '../entities/Container.entity';
import { ItemPackaging } from '../entities/ItemPackaging.entity';
import { replacePackagingMeasurements, validatePackaging } from './item-packaging.service';

@Injectable()
export class SharedContainersService {
    public constructor(private readonly source: DataSource) {}

    public async update(id: number, input: UpdateSharedContainerDTO): Promise<BaseResponseDTO> {
        if (!input || typeof input !== 'object' || Array.isArray(input)) throw new BadRequestException('Invalid container.');
        if (input.correctMatchingPackaging !== undefined && typeof input.correctMatchingPackaging !== 'boolean') {
            throw new BadRequestException('Invalid historical correction option.');
        }
        if (input.correctMatchingPackaging && input.acknowledgeHistoricalImpact !== true) {
            throw new BadRequestException('Acknowledge the historical impact before correcting shared sizes.');
        }

        return this.source.transaction(async (manager) => {
            const repository = manager.getRepository(Container);
            // Serialize shared-definition edits without blocking foreign-key references from new purchases.
            const entity = await repository.findOne({ where: { id }, lock: { mode: 'for_no_key_update' } });
            if (!entity) throw new NotFoundException('Container not found.');
            const previous = {
                weight: entity.weight,
                weightUnit: entity.weightUnit,
                volume: entity.volume,
                volumeUnit: entity.volumeUnit,
                itemCount: entity.itemCount,
            };
            const updated = {
                name: input.name !== undefined ? input.name : entity.name,
                weight: input.weight !== undefined ? input.weight : entity.weight,
                weightUnit: input.weightUnit !== undefined ? input.weightUnit : entity.weightUnit,
                volume: input.volume !== undefined ? input.volume : entity.volume,
                volumeUnit: input.volumeUnit !== undefined ? input.volumeUnit : entity.volumeUnit,
                itemCount: input.itemCount !== undefined ? input.itemCount : entity.itemCount,
            };
            if (updated.name != null && (typeof updated.name !== 'string' || updated.name.trim().length > 64)) {
                throw new BadRequestException('Container name must be at most 64 characters.');
            }
            validatePackaging({ ...updated, name: undefined, containerId: id, barcode: null });
            updated.name = updated.name?.trim() || null;
            await repository.save(Object.assign(entity, updated));

            let correctedCount = 0;
            const sizeChanged = (Object.keys(previous) as (keyof typeof previous)[]).some((key) => updated[key] !== previous[key]);
            if (input.correctMatchingPackaging && sizeChanged) {
                // Preserve independently defined sizes. Matching archived snapshots are deliberately included.
                const candidates = await manager.getRepository(ItemPackaging).find({ where: { containerId: id } });
                const matching = candidates.filter(
                    (packaging) =>
                        packaging.containedPackagingId == null &&
                        (Object.keys(previous) as (keyof typeof previous)[]).every((key) => packaging[key] === previous[key]),
                );
                // Lock products in a stable order and validate affected ancestors before rewriting leaf rows.
                for (const itemId of [...new Set(matching.map((packaging) => packaging.itemId))].sort((a, b) => a - b)) {
                    await manager.query('SELECT id FROM item WHERE id = $1 FOR UPDATE', [itemId]);
                    const variants = await manager.getRepository(ItemPackaging).find({ where: { itemId } });
                    const currentMatches = variants.filter(
                        (packaging) =>
                            packaging.containerId === id &&
                            packaging.containedPackagingId == null &&
                            (Object.keys(previous) as (keyof typeof previous)[]).every((key) => packaging[key] === previous[key]),
                    );
                    const byId = new Map<number, ItemPackagingInput>(variants.map((packaging) => [packaging.id, packaging]));
                    // Keep independently defined coverage/length/energy measurements.
                    const corrections = currentMatches.map((packaging) => ({
                        packaging,
                        measurements: [
                            ...getPackagingMeasurements(packaging).filter((measurement) => !['mass', 'volume', 'count'].includes(measurement.kind)),
                            ...getPackagingMeasurements(updated),
                        ],
                    }));
                    for (const correction of corrections) {
                        byId.set(correction.packaging.id, { ...correction.packaging, measurements: correction.measurements });
                    }
                    try {
                        for (const packaging of byId.values()) calculatePackagingContents(packaging, byId);
                    } catch (error) {
                        throw new BadRequestException(error instanceof Error ? error.message : 'Invalid corrected package measurements.');
                    }
                    for (const { packaging, measurements } of corrections) {
                        await replacePackagingMeasurements(manager, packaging, measurements);
                        correctedCount++;
                    }
                }
            }
            return {
                insertedId: entity.id,
                message: input.correctMatchingPackaging
                    ? `Shared container saved. Corrected ${correctedCount} matching packaging variants, including historical sizes.`
                    : 'Shared container saved. Named packages keep their names; saved packaging sizes were not changed.',
            };
        });
    }
}
