import { Type } from 'class-transformer';
import { IsArray, IsDate, IsDefined, IsIn, IsInt, IsNotIn, IsNumber, IsOptional, IsString, Min, ValidateNested } from 'class-validator';

import { LinkedItemSourceDTO } from '../lib/LinkedItemDTO';
import { TagDTO } from '../lib/TagDTO.response';

/** 'items' totals the saved lines; 'manual' uses the entered amount as the final total. */
export type TransferAmountMode = 'items' | 'manual';

export class ShoppingListItem extends LinkedItemSourceDTO {
    /** Draft numeric quantity/rate basis, retained across clearing for reselection. The API resolves the stored unit from packagingId. */
    public packagingQuantityUnit?: string | null;

    @IsOptional()
    @IsInt()
    @Min(1)
    public parentTransferItemId?: number | null;

    @IsOptional()
    @IsNumber()
    @Min(0.000001)
    public linkedQuantityFactor?: number | null;

    @IsOptional()
    @IsInt()
    @Min(1)
    public id: number | undefined;

    @IsNumber()
    @Min(0)
    public amount: number;

    @IsNumber()
    public price: number;

    @IsNumber()
    public totalPrice: number;

    @IsOptional()
    @IsNumber()
    @Min(0)
    public setDiscount: number | undefined;

    public constructor(
        id: number | undefined,
        public name: string,
        amount: number,
        price: number,
        totalPrice: number,
        setDiscount: number | undefined,
        public categoryId: number | null,
        public transferItemId?: number | null,
        public tags: TagDTO[] = [],
        public packagingId?: number | null,
    ) {
        super();
        this.id = id;
        this.amount = amount;
        this.price = price;
        this.totalPrice = totalPrice;
        this.setDiscount = setDiscount;
    }
}

export class GranularTransferItemChanges {
    @IsArray()
    @ValidateNested({ each: true })
    @Type(() => ShoppingListItem)
    public addedItems: ShoppingListItem[];

    @IsArray()
    @ValidateNested({ each: true })
    @Type(() => ShoppingListItem)
    public editedItems: ShoppingListItem[];

    @IsArray()
    @IsInt({ each: true })
    @Min(1, { each: true })
    public removedItemIds: number[];

    public constructor(addedItems: ShoppingListItem[], editedItems: ShoppingListItem[], removedItemIds: number[]) {
        this.addedItems = addedItems;
        this.editedItems = editedItems;
        this.removedItemIds = removedItemIds;
    }
}

export class GranularCreateEditTransferModelDTO {
    public constructor(
        id: number | undefined,
        name: string,
        amount: number,
        categoryId: number,
        contractorId: number | null,
        originAccountId: number,
        date: Date,
        receiptId: number | null,
        itemChanges: GranularTransferItemChanges,
        targetAccountId: number | null = null,
        tagIds?: number[],
        description?: string | null,
    ) {
        this.id = id;
        this.name = name;
        this.description = description;
        this.amount = amount;
        this.categoryId = categoryId;
        this.contractorId = contractorId;
        this.originAccountId = originAccountId;
        this.date = date;
        this.receiptId = receiptId;
        this.itemChanges = itemChanges;
        this.targetAccountId = targetAccountId;
        this.tagIds = tagIds;
    }

    @IsOptional()
    @IsNumber()
    @Min(1)
    @IsNotIn([NaN])
    public id?: number;

    @IsOptional()
    @IsString()
    public name?: string;

    @IsOptional()
    @IsString()
    public description?: string | null;

    @IsNumber({ maxDecimalPlaces: 2 })
    @Min(0)
    @IsNotIn([NaN])
    public amount: number;

    /** Omit for clients that send an amount before companion additions and implicit quantity changes. */
    @IsOptional()
    @IsIn(['items', 'manual'])
    public amountMode?: TransferAmountMode;

    @IsNumber()
    @Min(1)
    @IsNotIn([NaN])
    public categoryId: number;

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

    @IsOptional()
    @IsNumber()
    @Min(1)
    @IsNotIn([NaN])
    public targetAccountId: number | null;

    @IsDate()
    @Type(() => Date)
    public date: Date;

    @Type(() => GranularTransferItemChanges)
    @IsDefined()
    @ValidateNested()
    public itemChanges: GranularTransferItemChanges;

    @IsOptional()
    @IsArray()
    @IsInt({ each: true })
    @Min(1, { each: true })
    public tagIds?: number[];
}

/** Item changes refer to lines on the original transfer. */
export class DuplicateTransferDTO extends GranularCreateEditTransferModelDTO {
    @IsDate()
    @Type(() => Date)
    public sourceEditedDate!: Date;
}

export class CreateEditTransferModelDTO {
    public constructor(
        id: number | undefined,
        name: string,
        amount: number,
        categoryId: number,
        contractorId: number | null,
        originAccountId: number,
        date: Date,
        receiptId: number | null,
        items: ShoppingListItem[] | undefined,
        targetAccountId: number | null = null,
        tagIds?: number[],
        description?: string | null,
    ) {
        this.id = id;
        this.name = name;
        this.description = description;
        this.amount = amount;
        this.categoryId = categoryId;
        this.contractorId = contractorId;
        this.originAccountId = originAccountId;
        this.date = date;
        this.receiptId = receiptId;
        this.items = items ?? [];
        this.targetAccountId = targetAccountId;
        this.tagIds = tagIds;
    }

    @IsOptional()
    @IsNumber()
    @Min(1)
    @IsNotIn([NaN])
    public id?: number;

    @IsOptional()
    @IsString()
    public name?: string;

    @IsOptional()
    @IsString()
    public description?: string | null;

    @IsNumber({ maxDecimalPlaces: 2 })
    @Min(0)
    @IsNotIn([NaN])
    public amount: number;

    /** Omit for clients that send an amount before companion additions and implicit quantity changes. */
    @IsOptional()
    @IsIn(['items', 'manual'])
    public amountMode?: TransferAmountMode;

    @IsNumber()
    @Min(1)
    @IsNotIn([NaN])
    public categoryId: number;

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

    @IsOptional()
    @IsNumber()
    @Min(1)
    @IsNotIn([NaN])
    public targetAccountId: number | null;

    @IsDate()
    @Type(() => Date)
    public date: Date;

    @Type(() => ShoppingListItem)
    @IsArray()
    @ValidateNested({ each: true })
    public items: ShoppingListItem[];

    @IsOptional()
    @IsArray()
    @IsInt({ each: true })
    @Min(1, { each: true })
    public tagIds?: number[];
}
