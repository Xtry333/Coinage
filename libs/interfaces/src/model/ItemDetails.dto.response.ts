import { Type } from 'class-transformer';

import { PackagingMeasurement } from '../lib/PackagingMeasurement';
import { EffectiveTagDTO, TagDTO } from '../lib/TagDTO.response';

export class ItemDetailsDTO {
    public id!: number;
    public brand!: string | null;
    public itemName!: string;
    public description!: string | null;
    public kindCode?: string;
    public categoryId!: number | null;
    public categoryName!: string | null;
    public tags!: TagDTO[];
    public isArchived!: boolean;
    @Type(() => Date) public createdDate!: Date;
    @Type(() => Date) public editedDate!: Date;
    @Type(() => TransferWithItemDetailsDTO) public transfersWithItems!: TransferWithItemDetailsDTO[];
    @Type(() => UsedItemPackaging) public usedPackaging!: UsedItemPackaging[];
}

export class TransferWithItemDetailsDTO {
    public transferItemId?: number;
    public packagingId?: number | null;
    public packagingMeasurements?: PackagingMeasurement[];
    public packagingQuantityUnit?: string | null;
    public transferId!: number;
    public transferName!: string;
    public tags!: EffectiveTagDTO[];
    public transferContractorId!: number | null;
    public transferContractorName!: string | null;
    public originAccountId!: number;
    public originAccountName!: string;
    public currencySymbol?: string;
    public isPurchase?: boolean;
    public totalPrice?: number;
    public setDiscount?: number;
    public receiptId!: number | null;
    public quantity!: number;
    public unitPrice!: number;
    public packagingName!: string | null;
    @Type(() => Date) public date!: Date;
}

export class UsedItemPackaging {
    public id!: number;
    public name!: string | null;
    public quantityUnit?: string | null;
    public measurements!: PackagingMeasurement[];
}
