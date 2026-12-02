import { Type } from 'class-transformer';
import { IsArray, IsDateString, IsDefined, IsInt, IsNotEmpty, IsOptional, IsString, Matches, Min, ValidateNested } from 'class-validator';

import { ShoppingListItem } from './CreateEditTransfer.dto.request';

export class PurchaseMergeQuery {
    @Matches(/^\d{4}-\d{2}-\d{2}$/)
    @IsDateString({ strict: true })
    public date!: string;

    @Type(() => Number)
    @IsInt()
    @Min(1)
    public originAccountId!: number;
}

export class MergePurchaseDTO extends PurchaseMergeQuery {
    @IsString()
    @IsNotEmpty()
    public currencySymbol!: string;

    @IsDefined()
    @ValidateNested()
    @Type(() => ShoppingListItem)
    public item!: ShoppingListItem;

    @IsOptional()
    @IsArray()
    @IsInt({ each: true })
    @Min(1, { each: true })
    public tagIds?: number[];
}

export interface PurchaseMergeTarget {
    id: number;
    name: string;
    amount: number;
    currencySymbol: string;
    contractorId: number | null;
    contractorName: string | null;
}
