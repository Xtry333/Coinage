export interface SaveTransferDTO {
    id?: number;
    name: string;
    amount: number;
    categoryId: number;
    contractorId?: number | null;
    originAccountId: number;
    date: string;
}
