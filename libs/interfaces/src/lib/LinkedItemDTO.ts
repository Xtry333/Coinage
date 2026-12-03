import { Type } from 'class-transformer';
import { IsArray, IsBoolean, IsIn, IsInt, IsNumber, IsOptional, IsString, Max, MaxLength, Min, ValidateNested } from 'class-validator';

export class ItemLinkRuleInput {
    @IsOptional()
    @IsInt()
    @Min(1)
    public sourcePackagingId!: number | null;

    @IsInt()
    @Min(1)
    public companionItemId!: number;

    @IsOptional()
    @IsInt()
    @Min(1)
    public companionPackagingId!: number | null;

    @IsIn(['unit', 'piece'])
    public quantityBasis!: 'unit' | 'piece';

    @IsNumber({ maxDecimalPlaces: 6 })
    @Min(0.000001)
    @Max(999999999999)
    public multiplier!: number;

    @IsOptional()
    @IsNumber({ maxDecimalPlaces: 6 })
    @Min(0)
    @Max(9999999999)
    public defaultUnitPrice!: number | null;

    @IsOptional()
    @IsString()
    @MaxLength(16)
    public currencySymbol!: string | null;

    @IsIn(['auto', 'suggest'])
    public mode!: 'auto' | 'suggest';
}

export interface ItemLinkRuleDTO extends ItemLinkRuleInput {
    id: number;
    sourceItemId: number;
    sourceName: string;
    sourcePackagingName: string | null;
    companionName: string;
    companionPackagingName: string | null;
}

export class LinkedItemSelection {
    @IsInt()
    @Min(1)
    public ruleId!: number;

    @IsOptional()
    @IsNumber({ maxDecimalPlaces: 6 })
    @Min(0)
    public unitPrice?: number;

    /** Omit to keep the quantity proportional to the parent. */
    @IsOptional()
    @IsNumber({ maxDecimalPlaces: 6 })
    @Min(0.000001)
    public quantity?: number;

    @IsOptional()
    @IsNumber()
    @Min(0.000001)
    public expectedQuantityFactor?: number;

    /** Index in the original receipt request, including excluded lines. */
    @IsOptional()
    @IsInt()
    @Min(0)
    public existingLineIndex?: number;
}

export class LinkedItemSourceDTO {
    /** The entered quantity still has a measured basis after choosing no packaging. */
    @IsOptional()
    @IsBoolean()
    public quantityIsMeasured?: boolean;

    /** Omitted uses automatic rules; an explicit list contains only the companions the user kept. */
    @IsOptional()
    @IsArray()
    @Type(() => LinkedItemSelection)
    @ValidateNested({ each: true })
    public linkedItems?: LinkedItemSelection[];
}

export class LinkedItemPreviewLine {
    @IsOptional()
    @IsBoolean()
    public included?: boolean;

    @IsOptional()
    @IsInt()
    @Min(1)
    public itemId?: number | null;

    @IsOptional()
    @IsInt()
    @Min(1)
    public packagingId?: number | null;

    @IsOptional()
    @IsString()
    public name?: string;

    @IsOptional()
    @IsString()
    public quantityUnit?: string | null;

    @IsOptional()
    @IsBoolean()
    public quantityIsMeasured?: boolean;

    @IsNumber()
    @Min(0)
    public quantity!: number;

    @IsNumber()
    public unitPrice!: number;
}

export class LinkedItemPreviewRequest {
    @IsOptional()
    @IsString()
    @MaxLength(16)
    public currencySymbol?: string;

    @IsOptional()
    @IsBoolean()
    public matchExisting?: boolean;

    @IsArray()
    @Type(() => LinkedItemPreviewLine)
    @ValidateNested({ each: true })
    public lines!: LinkedItemPreviewLine[];
}

export interface LinkedItemOption {
    ruleId: number;
    companionItemId: number;
    name: string;
    packagingName: string | null;
    mode: ItemLinkRuleInput['mode'];
    quantityFactor: number | null;
    unitPrice: number | null;
    existingLineIndices: number[];
    canAdd: boolean;
    autoAdd: boolean;
    issue?: string;
}

export function linkedItemQuantity(parentQuantity: number, factor: number): number {
    return Number((parentQuantity * factor).toFixed(6));
}
