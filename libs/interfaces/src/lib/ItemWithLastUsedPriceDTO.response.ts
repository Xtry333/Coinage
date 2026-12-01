import { DEFAULT_ITEM_KIND } from './ItemKindDTO';
import { TagDTO } from './TagDTO.response';

export class ItemWithLastUsedPriceDTO {
    /** Basis of lastUnitPrice; do not reuse a variable rate as a per-package default. */
    public lastPackagingQuantityUnit?: string | null;

    public constructor(
        public id: number,
        public name: string,
        public lastUsedDate: Date | null,
        public lastUnitPrice: number | null,
        public categoryId: number,
        public tags: TagDTO[] = [],
        public kindCode: string = DEFAULT_ITEM_KIND,
    ) {}
}
