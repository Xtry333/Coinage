export interface ContractorDTO {
    id: number;
    name: string;
    isArchived?: boolean;
}

export interface ContractorUsageDTO extends ContractorDTO {
    isArchived: boolean;
    transferCount: number;
}
