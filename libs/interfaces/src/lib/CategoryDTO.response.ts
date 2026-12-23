/** @deprecated Use tags for new classification and reporting features. */
export interface CategoryDTO {
    id: number;
    description?: string | null;
    name: string;
    children?: CategoryDTO[];
    parentId?: number | null;
    systemTag?: string | null;
}
