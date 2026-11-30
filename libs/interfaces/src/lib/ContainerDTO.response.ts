export interface ContainerDTO {
    id: number;
    name: string | null;
    /** @deprecated Always null. Product-specific contents belong to ItemPackagingDTO.measurements. */
    weight: number | null;
    /** @deprecated Always null. */
    weightUnit: string | null;
    /** @deprecated Always null. */
    volume: number | null;
    /** @deprecated Always null. */
    volumeUnit: string | null;
    /** @deprecated Always null. */
    itemCount: number | null;
}

export interface CreateEditContainerDTO {
    id?: number;
    name?: string | null;
    /** @deprecated Non-null sizing fields are rejected. Use product packaging measurements. */
    weight?: number | null;
    weightUnit?: string | null;
    volume?: number | null;
    volumeUnit?: string | null;
    itemCount?: number | null;
}

export interface UpdateSharedContainerDTO extends CreateEditContainerDTO {
    /** @deprecated Shared size corrections are retired; true is rejected. */
    correctMatchingPackaging?: boolean;
    acknowledgeHistoricalImpact?: boolean;
}
