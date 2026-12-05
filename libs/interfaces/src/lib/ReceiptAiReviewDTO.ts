import { Type } from 'class-transformer';
import { IsArray, IsBoolean, IsDateString, IsInt, IsNumber, IsOptional, IsString, IsUUID, Min, ValidateNested } from 'class-validator';

import { LinkedItemSourceDTO } from './LinkedItemDTO';
import { PackagingMeasurement } from './PackagingMeasurement';

export interface NormalizedReceiptItemDTO {
    itemId: number | null;
    isNew: boolean;
    name: string;
    brand: string | null;
    categoryId: number | null;
    price: number;
    quantity: number;
    /** Unit of the extracted quantity and price, before a package is confirmed. */
    quantityUnit?: string | null;
    suggestedPackaging: NormalizedPackagingDTO | null;
    availablePackaging: NormalizedPackagingDTO[];
    packagingConfidence: 'auto-single' | 'price-match' | 'dimension-match' | 'none';
    needsPackagingConfirmation: boolean;
}

export interface NormalizedPackagingDTO {
    measurements: PackagingMeasurement[];
    packagingId: number;
    name: string | null;
    quantityUnit?: string | null;
    lastUnitPrice: number | null;
}

export interface NormalizedReceiptDTO {
    date?: string | null;
    amount?: number | null;
    contractorId: number | null;
    contractorName: string | null;
    isNewContractor: boolean;
    description?: string | null;
    items: NormalizedReceiptItemDTO[];
}

export interface ReceiptExtractionDataDTO {
    date?: string | null;
    amount?: number | null;
    contractor?: string | null;
    description?: string | null;
    items?: Array<{ name: string; price: number; quantity?: number; quantityUnit?: string | null }>;
    rawText?: string | null;
    confidence?: number;
}

export interface ReceiptAiResultDTO {
    raw: ReceiptExtractionDataDTO;
    normalized: NormalizedReceiptDTO;
}

export class ConfirmReceiptItemDTO extends LinkedItemSourceDTO {
    @IsOptional()
    @IsString()
    quantityUnit?: string | null;

    @IsOptional()
    @IsInt()
    @Min(1)
    packagingId?: number | null;

    @IsOptional()
    @IsInt()
    @Min(1)
    itemId!: number | null;

    @IsString()
    name!: string;

    @IsNumber()
    price!: number;

    @IsNumber()
    @Min(0)
    quantity!: number;

    @IsBoolean()
    isNew!: boolean;

    @IsBoolean()
    included!: boolean;
}

export class ConfirmReceiptDTO {
    @IsOptional()
    @IsUUID()
    public reviewRevision?: string | null;

    @IsInt()
    @Min(1)
    originAccountId!: number;

    @IsDateString()
    date!: string;

    @IsOptional()
    @IsInt()
    @Min(1)
    contractorId!: number | null;

    @IsArray()
    @ValidateNested({ each: true })
    @Type(() => ConfirmReceiptItemDTO)
    items!: ConfirmReceiptItemDTO[];
}
