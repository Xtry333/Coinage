/** @deprecated Use tags for new classification and reporting features. */
export interface CreateEditCategoryDTO {
    id?: number;
    name: string;
    description?: string | null;
    parentId?: number | null;
}
