import { PackagingMeasurement } from './PackagingMeasurement';
import { TagDTO } from './TagDTO.response';

export class ItemWithPackagingDTO {
    public id!: number;
    public name!: string;
    public kindCode?: string;
    public isArchived?: boolean;
    public brand?: string | null;
    public categoryId!: number;
    public categoryName?: string | null;
    public tags!: TagDTO[];

    public packagingId?: number | null;
    public packagingMeasurements?: PackagingMeasurement[];
    public packagingName?: string | null;
    public packagingQuantityUnit?: string | null;

    // Usage and pricing information
    public lastUsedDate?: Date | null;
    public lastUnitPrice?: number | null;
    public lastUnitPriceCurrency?: string | null;
    public transferItemId?: number | null;
}
