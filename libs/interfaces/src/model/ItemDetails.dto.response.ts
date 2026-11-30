import { Type } from 'class-transformer';

import { Unit } from '@app/common-units';

import { PackagingMeasurement } from '../lib/PackagingMeasurement';
import { EffectiveTagDTO, TagDTO } from '../lib/TagDTO.response';

export class ItemDetailsDTO {
    public id!: number;
    public brand!: string | null;
    public itemName!: string;
    public kindCode?: string;
    public categoryId!: number | null;
    public categoryName!: string | null;
    public tags!: TagDTO[];
    public isArchived!: boolean;
    /**
     * @deprecated Prefer transfer-level container fields on TransferWithItemDetailsDTO.
     * Kept for backward compatibility.
     */
    @Type(() => ItemContainer) public container!: ItemContainer | null;
    @Type(() => Date) public createdDate!: Date;
    @Type(() => Date) public editedDate!: Date;
    @Type(() => TransferWithItemDetailsDTO) public transfersWithItems!: TransferWithItemDetailsDTO[];
    @Type(() => AdvancedItemContainer) public itemContainers!: AdvancedItemContainer[];
}

export class TransferWithItemDetailsDTO {
    public transferItemId?: number;
    public packagingId?: number | null;
    public packagingMeasurements?: PackagingMeasurement[];
    public transferId!: number;
    public transferName!: string;
    public tags!: EffectiveTagDTO[];
    public transferContractorId!: number | null;
    public transferContractorName!: string | null;
    public originAccountId!: number;
    public originAccountName!: string;
    public totalPrice?: number;
    public setDiscount?: number;
    public receiptId!: number | null;
    public quantity!: number;
    public unitPrice!: number;
    public containerName!: string | null;
    public containerWeight!: number | null;
    public containerWeightUnit!: Unit | null;
    public containerVolume!: number | null;
    public containerVolumeUnit!: Unit | null;
    public containerItemCount!: number | null;
    @Type(() => Date) public date!: Date;
}

export class ItemContainer {
    /** @deprecated Prefer transfer-level container fields */
    public size?: number;
    /** @deprecated Prefer transfer-level container fields */
    public unit!: Unit | null;
}

export class AdvancedItemContainer {
    public measurements?: PackagingMeasurement[];
    public id?: number;
    public name?: string | null;
    public weight?: number;
    public weightUnit?: Unit;
    public volume?: number;
    public volumeUnit?: Unit;
    public itemCount?: number | null;
}
