import { IsArray, IsBoolean, IsInt, IsOptional, IsString, MaxLength, Min } from 'class-validator';

export class CreateEditItemDTO {
    public constructor(
        public id: number | null,
        public brand: string | null,
        public name: string,
        public categoryId: number | null,
        tagIds?: number[],
        isArchived?: boolean,
        kindCode?: string,
        description?: string | null,
    ) {
        this.tagIds = tagIds;
        this.isArchived = isArchived;
        this.kindCode = kindCode;
        this.description = description;
    }

    @IsOptional()
    @IsArray()
    @IsInt({ each: true })
    @Min(1, { each: true })
    public tagIds?: number[];

    @IsOptional()
    @IsBoolean()
    public isArchived?: boolean;

    @IsOptional()
    @IsString()
    @MaxLength(32)
    public kindCode?: string;

    @IsOptional()
    @IsString()
    public description?: string | null;
}
