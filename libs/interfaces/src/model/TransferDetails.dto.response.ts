import { Type } from 'class-transformer';

import { TransferDTO } from '../lib/FilteredTransferDTO.response';
import { AccountDTO, CategoryPathDTO, ReceiptDTO } from '../lib/interfaces';
import { ItemPackagingDTO } from '../lib/ItemPackagingDTO';
import { EffectiveTagDTO, TagDTO } from '../lib/TagDTO.response';

export class TransferItemDTO {
    public id!: number;
    public itemName!: string;
    public brand?: string | null;
    public unit!: string;
    public amount!: number;
    public unitPrice!: number;
    public totalPrice!: number;
    public setDiscount!: number;
    public packagingId?: number | null;
    public packaging?: ItemPackagingDTO | null;
    public transferItemId!: number;
    public parentTransferItemId?: number | null;
    public linkedQuantityFactor?: number | null;
    public tags!: TagDTO[];
}

export class TransferDetailsDTO {
    public id!: number;
    public name!: string;
    public description!: string | null;
    public amount!: number;
    public type!: TransferTypeEnum;
    public originAccount!: AccountDTO;
    public targetAccount!: AccountDTO;
    /** @deprecated Use tags for classification. */
    public categoryPath!: CategoryPathDTO[];
    /** @deprecated Use tags for classification. */
    public categoryId!: number;
    public tags!: EffectiveTagDTO[];
    public contractor?: string;
    public contractorId?: number;
    @Type(() => Date) public date!: Date;
    @Type(() => Date) public accountingDate!: Date | null;
    @Type(() => Date) public createdDate!: Date;
    @Type(() => Date) public editedDate!: Date;
    @Type(() => TransferDTO) public otherTransfers!: TransferDTO[];
    @Type(() => TransferItemDTO) public items!: TransferItemDTO[];
    public receipt!: ReceiptDTO | null;
    public refundedBy?: number;
    public refundedOn?: string;
    public isPlanned!: boolean;
    public isRefundable!: boolean;
    public isInternal!: boolean;
    public isEthereal!: boolean;
}

export enum TransferTypeEnum {
    INCOME = 'INCOME',
    OUTCOME = 'OUTCOME',
    INTERNAL = 'INTERNAL',
}

export class TransferType {
    public static readonly INCOME = new TransferType('Income', TransferTypeEnum.INCOME, '+', 1);
    public static readonly OUTCOME = new TransferType('Expense', TransferTypeEnum.OUTCOME, '−', -1);
    public static readonly INTERNAL = new TransferType('Internal', TransferTypeEnum.INTERNAL, '~', 1);

    public constructor(
        public readonly displayName: string,
        public readonly value: TransferTypeEnum,
        public readonly symbol: string,
        public readonly mathSymbol: number,
    ) {}
}
