import { Type } from 'class-transformer';
import { IsArray, IsDate, IsInt, IsNotIn, IsNumber, IsOptional, IsString, Min, ValidateNested } from 'class-validator';

import { LinkedItemSourceDTO } from '../lib/LinkedItemDTO';

export class ExistingItem extends LinkedItemSourceDTO {
    @IsNumber()
    @Min(1)
    @IsNotIn([NaN])
    public itemId: number;

    @IsNumber()
    @IsNotIn([NaN])
    @Min(0)
    public quantity: number;

    @IsNumber()
    @IsNotIn([NaN])
    public unitPrice: number;

    @IsNumber()
    @IsNotIn([NaN])
    public totalSetPrice: number;

    @IsNumber()
    @IsNotIn([NaN])
    @Min(0)
    public totalSetDiscount: number;

    @IsOptional()
    @IsInt()
    @Min(1)
    public packagingId?: number | null;

    public constructor(itemId: number, quantity: number, unitPrice: number, totalSetPrice: number, totalSetDiscount: number) {
        super();
        this.itemId = itemId;
        this.quantity = quantity;
        this.unitPrice = unitPrice;
        this.totalSetPrice = totalSetPrice;
        this.totalSetDiscount = totalSetDiscount;
    }

    public get calculatedPrice(): number {
        return this.totalSetPrice - this.totalSetDiscount;
    }
}

export class FakeItem {
    @IsNumber()
    @IsNotIn([NaN])
    public quantity: number;

    @IsNumber()
    @IsNotIn([NaN])
    public unitPrice: number;

    @IsNumber()
    @IsNotIn([NaN])
    public totalSetPrice: number;

    @IsNumber()
    @IsNotIn([NaN])
    public totalSetDiscount: number;

    @IsNumber()
    @Min(1)
    @IsNotIn([NaN])
    public categoryId: number;

    public constructor(quantity: number, unitPrice: number, totalSetPrice: number, totalSetDiscount: number, categoryId: number) {
        this.quantity = quantity;
        this.unitPrice = unitPrice;
        this.totalSetPrice = totalSetPrice;
        this.totalSetDiscount = totalSetDiscount;
        this.categoryId = categoryId;
    }

    public get calculatedPrice(): number {
        return this.quantity * this.unitPrice - this.totalSetDiscount;
    }
}

export class CreateMultipleTransfersDTO {
    @IsOptional()
    @IsArray()
    @IsInt({ each: true })
    @Min(1, { each: true })
    public tagIds?: number[];

    @IsOptional()
    @IsString()
    public name?: string;

    @IsNumber({ maxDecimalPlaces: 2 })
    @Min(0)
    @IsNotIn([NaN])
    public amount: number;

    @IsNumber()
    @Min(1)
    @IsNotIn([NaN])
    public mainCategoryId: number;

    @IsOptional()
    @IsNumber()
    @Min(1)
    @IsNotIn([NaN])
    public contractorId: number | null;

    @IsNumber()
    @Min(1)
    @IsNotIn([NaN])
    public originAccountId: number;

    @IsOptional()
    @IsNumber()
    @Min(1)
    @IsNotIn([NaN])
    public receiptId: number | null;

    @IsDate()
    @Type(() => Date)
    public date: Date;

    @Type(() => ExistingItem)
    @IsArray()
    @ValidateNested({ each: true })
    public items: ExistingItem[];

    public constructor(
        name: string,
        amount: number,
        categoryId: number,
        contractorId: number | null,
        originAccountId: number,
        date: Date,
        receiptId: number | null,
        items: ExistingItem[] | undefined,
    ) {
        this.name = name;
        this.amount = amount;
        this.mainCategoryId = categoryId;
        this.contractorId = contractorId;
        this.originAccountId = originAccountId;
        this.date = date;
        this.receiptId = receiptId;
        this.items = items ?? [];
    }
}
