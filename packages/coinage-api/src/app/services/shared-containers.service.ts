import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';

import { BaseResponseDTO, CreateEditContainerDTO, UpdateSharedContainerDTO } from '@app/interfaces';

import { Container } from '../entities/Container.entity';

export function validateContainerFormat(input: CreateEditContainerDTO): void {
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new BadRequestException('Invalid container format.');
    if (['weight', 'weightUnit', 'volume', 'volumeUnit', 'itemCount'].some((key) => input[key as keyof CreateEditContainerDTO] != null)) {
        throw new BadRequestException('Shared formats no longer define sizes. Edit the product packaging measurements instead.');
    }
    if (input.name != null && (typeof input.name !== 'string' || !input.name.trim() || input.name.trim().length > 64)) {
        throw new BadRequestException('Container name must be 1–64 characters.');
    }
}

@Injectable()
export class SharedContainersService {
    public constructor(private readonly source: DataSource) {}

    public async update(id: number, input: UpdateSharedContainerDTO): Promise<BaseResponseDTO> {
        validateContainerFormat(input);
        if (input.correctMatchingPackaging != null && input.correctMatchingPackaging !== false) {
            throw new BadRequestException('Shared size corrections are retired. Correct the product packaging measurements instead.');
        }
        return this.source.transaction(async (manager) => {
            const repository = manager.getRepository(Container);
            const entity = await repository.findOne({ where: { id }, lock: { mode: 'for_no_key_update' } });
            if (!entity) throw new NotFoundException('Container not found.');
            if (input.name !== undefined) entity.name = input.name?.trim() || null;
            await repository.save(entity);
            return { insertedId: entity.id, message: 'Shared format name saved. Product packaging names and measurements are unchanged.' };
        });
    }
}
