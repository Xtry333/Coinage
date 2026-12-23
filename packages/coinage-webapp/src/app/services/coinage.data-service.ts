import { HttpClient } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { plainToInstance } from 'class-transformer';
import { Observable, lastValueFrom, map } from 'rxjs';

import {
    AccountDTO,
    BalanceDTO,
    BaseResponseDTO,
    BulkDeleteTransferDTO,
    BulkEditTransferDTO,
    CategoryDTO,
    ConfirmReceiptDTO,
    ContractorDTO,
    ContractorUsageDTO,
    CreateEditCategoryDTO,
    CreateEditContractorDTO,
    CreateEditItemDTO,
    CreateEditTagDTO,
    CreateEditTransferModelDTO,
    CreateMultipleTransfersDTO,
    CreateScheduleDTO,
    DuplicateTransferDTO,
    FilteredTransfersDTO,
    GetFilteredTransfersRequest,
    GranularCreateEditTransferModelDTO,
    ItemDetailsDTO,
    ItemKindDTO,
    ItemLinkRuleDTO,
    ItemLinkRuleInput,
    ItemPackagingDTO,
    ItemPackagingSaveInput,
    ItemWithLastUsedPriceDTO,
    ItemWithPackagingDTO,
    LinkedItemOption,
    LinkedItemPreviewRequest,
    MergePurchaseDTO,
    NewMonthlyUserStatsDTO,
    PurchaseMergeTarget,
    ReceiptDTO,
    ReceiptDetailsDTO,
    ReceiptProcessingStatus,
    ReceiptUploadResponseDTO,
    RefundTransferDTO,
    ScheduleDTO,
    SplitTransferDTO,
    TagDTO,
    TagUsageDTO,
    TotalInMonthByCategory,
    TransferDTO,
    TransferDetailsDTO,
} from '@app/interfaces';

@Injectable({
    providedIn: 'root',
})
export class CoinageDataService {
    public static readonly API_URL = '/api/';

    public constructor(private http: HttpClient) {
        console.log(this);
    }

    public getBalanceForActiveAccounts(date: Date): Observable<BalanceDTO[]> {
        return this.http.get<BalanceDTO[]>(
            `${CoinageDataService.API_URL}dashboard/balance/${date.getFullYear()}-${(date.getMonth() + 1).toString().padStart(2, '0')}-${date
                .getDate()
                .toString()
                .padStart(2, '0')}`,
        );
    }

    public getTodaySpendings(date: Date): Observable<BalanceDTO[]> {
        return this.http.get<BalanceDTO[]>(
            `${CoinageDataService.API_URL}accounts/spendings/${date.getFullYear()}-${(date.getMonth() + 1).toString().padStart(2, '0')}-${date
                .getDate()
                .toString()
                .padStart(2, '0')}`,
        );
    }

    public getAllFilteredTransfers(filterParams?: GetFilteredTransfersRequest): Promise<FilteredTransfersDTO> {
        const instance = plainToInstance(GetFilteredTransfersRequest, filterParams, {
            exposeUnsetFields: true,
            strategy: 'exposeAll',
            enableImplicitConversion: true,
        });
        return lastValueFrom(
            this.http
                .post<FilteredTransfersDTO>(`${CoinageDataService.API_URL}transfers/all`, instance)
                .pipe(map((t) => plainToInstance(FilteredTransfersDTO, t))),
        );
    }

    public getRecentTransactions(): Observable<TransferDTO[]> {
        return this.http.get<TransferDTO[]>(`${CoinageDataService.API_URL}transfers/recent`).pipe(map((t) => plainToInstance(TransferDTO, t)));
    }

    public getTransferDetails(transferId: number): Promise<TransferDetailsDTO> {
        return lastValueFrom(
            this.http
                .get<TransferDetailsDTO>(`${CoinageDataService.API_URL}transfer/${transferId}/details`)
                .pipe(map((t) => plainToInstance(TransferDetailsDTO, t))),
        );
    }

    public postCommitTransfer(transferId: number): Promise<BaseResponseDTO> {
        return lastValueFrom(this.http.post<BaseResponseDTO>(`${CoinageDataService.API_URL}transfer/${transferId}/commit`, {}));
    }

    public postStageTransfer(transferId: number): Promise<BaseResponseDTO> {
        return lastValueFrom(this.http.post<BaseResponseDTO>(`${CoinageDataService.API_URL}transfer/${transferId}/stage`, {}));
    }

    public getReceiptDetails(transferId: number): Promise<ReceiptDetailsDTO> {
        return lastValueFrom(
            this.http
                .get<ReceiptDetailsDTO>(`${CoinageDataService.API_URL}receipt/${transferId}/details`)
                .pipe(map((t) => plainToInstance(ReceiptDetailsDTO, t))),
        );
    }

    public createReceipt(): Promise<{ id: number }> {
        return lastValueFrom(this.http.post<{ id: number }>(`${CoinageDataService.API_URL}receipts`, {}));
    }

    public uploadReceiptImage(receiptId: number, file: File): Promise<ReceiptUploadResponseDTO> {
        const formData = new FormData();
        formData.append('file', file);
        return lastValueFrom(this.http.post<ReceiptUploadResponseDTO>(`${CoinageDataService.API_URL}receipt/${receiptId}/upload-image`, formData));
    }

    public getReceiptStatus(
        receiptId: number,
    ): Promise<{ status: ReceiptProcessingStatus; aiData?: object | null; rawAiResponse?: string | null; hasImage: boolean }> {
        return lastValueFrom(
            this.http.get<{ status: ReceiptProcessingStatus; aiData?: object | null; rawAiResponse?: string | null; hasImage: boolean }>(
                `${CoinageDataService.API_URL}receipt/${receiptId}/status`,
            ),
        );
    }

    public retryReceiptProcessing(receiptId: number): Promise<{ ok: boolean }> {
        return lastValueFrom(this.http.post<{ ok: boolean }>(`${CoinageDataService.API_URL}receipt/${receiptId}/retry`, {}));
    }

    public getAccountMonthlyStats(): Observable<NewMonthlyUserStatsDTO[]> {
        return this.http.get<NewMonthlyUserStatsDTO[]>(`${CoinageDataService.API_URL}account/lastYearMonthlyStats`, {
            // params: { accountIds: [1] },
        });
    }

    /** @deprecated Use getTags for new classifications. */
    public getCategoryTree(): Observable<CategoryDTO[]> {
        return this.http.get<CategoryDTO[]>(`${CoinageDataService.API_URL}category/tree`);
    }

    /** @deprecated Use getTags for new classifications. */
    public getCategoryList(): Observable<CategoryDTO[]> {
        return this.http.get<CategoryDTO[]>(`${CoinageDataService.API_URL}category/list`);
    }

    public getContractorList(includeArchived = false): Observable<ContractorDTO[]> {
        return this.http.get<ContractorDTO[]>(`${CoinageDataService.API_URL}contractor/list`, {
            params: includeArchived ? { includeArchived: true } : {},
        });
    }

    public getContractorUsage(): Observable<ContractorUsageDTO[]> {
        return this.http.get<ContractorUsageDTO[]>(`${CoinageDataService.API_URL}contractor/usage`);
    }

    public deleteContractor(id: number): Promise<BaseResponseDTO> {
        return lastValueFrom(this.http.delete<BaseResponseDTO>(`${CoinageDataService.API_URL}contractor/${id}`));
    }

    public getTags(includeArchived = false): Observable<TagDTO[]> {
        return this.http.get<TagDTO[]>(`${CoinageDataService.API_URL}tags`, { params: includeArchived ? {includeArchived: true} : {} });
    }

    public getTagUsage(): Observable<TagUsageDTO[]> {
        return this.http.get<TagUsageDTO[]>(`${CoinageDataService.API_URL}tags/usage`);
    }

    public setTagArchived(id: number, isArchived: boolean): Promise<BaseResponseDTO> {
        return lastValueFrom(this.http.patch<BaseResponseDTO>(`${CoinageDataService.API_URL}tags/${id}/archive`, { isArchived }));
    }

    public saveTag(tag: CreateEditTagDTO): Promise<BaseResponseDTO> {
        return lastValueFrom(this.http.post<BaseResponseDTO>(`${CoinageDataService.API_URL}tags`, tag));
    }

    public deleteTag(id: number): Promise<BaseResponseDTO> {
        return lastValueFrom(this.http.delete<BaseResponseDTO>(`${CoinageDataService.API_URL}tags/${id}`));
    }

    public setItemTags(itemId: number, tagIds: number[]): Promise<BaseResponseDTO> {
        return lastValueFrom(this.http.post<BaseResponseDTO>(`${CoinageDataService.API_URL}tags/items/${itemId}`, { tagIds: [...new Set(tagIds)] }));
    }

    public setTransferTags(transferId: number, tagIds: number[]): Promise<BaseResponseDTO> {
        return lastValueFrom(this.http.post<BaseResponseDTO>(`${CoinageDataService.API_URL}tags/transfers/${transferId}`, { tagIds: [...new Set(tagIds)] }));
    }

    public getAllAvailableAccounts(): Observable<AccountDTO[]> {
        return this.http.get<AccountDTO[]>(`${CoinageDataService.API_URL}account/all`);
    }

    public getUserAccounts(): Promise<AccountDTO[]> {
        return lastValueFrom(this.http.get<AccountDTO[]>(`${CoinageDataService.API_URL}accounts/all`));
    }

    public postCreateSaveTransfer(request: CreateEditTransferModelDTO): Observable<BaseResponseDTO> {
        return this.http.post<BaseResponseDTO>(`${CoinageDataService.API_URL}transfer/save`, request);
    }

    public getPurchaseMergeTargets(date: string, originAccountId: number): Observable<PurchaseMergeTarget[]> {
        return this.http.get<PurchaseMergeTarget[]>(`${CoinageDataService.API_URL}transfer/merge-targets`, {
            params: { date, originAccountId },
        });
    }

    public postMergePurchase(transferId: number, request: MergePurchaseDTO): Observable<BaseResponseDTO> {
        return this.http.post<BaseResponseDTO>(`${CoinageDataService.API_URL}transfer/${transferId}/merge-purchase`, request);
    }

    public postGranularSaveTransfer(request: GranularCreateEditTransferModelDTO): Observable<BaseResponseDTO> {
        return this.http.post<BaseResponseDTO>(`${CoinageDataService.API_URL}transfer/save-granular`, request);
    }

    public postRefundTransfer(transferId: number, date: Date) {
        const request: RefundTransferDTO = {
            refundTargetId: transferId,
            refundDate: date.toISOString().slice(0, 10),
        };
        return this.http.post<BaseResponseDTO>(`${CoinageDataService.API_URL}transfer/${transferId}/refund`, request);
    }

    public postDuplicateTransfer(transferId: number, request: DuplicateTransferDTO): Observable<BaseResponseDTO> {
        return this.http.post<BaseResponseDTO>(`${CoinageDataService.API_URL}transfer/${transferId}/duplicate`, request);
    }

    /** @deprecated Use saveTag for new classifications. */
    public postCreateCategory(request: CreateEditCategoryDTO) {
        return this.http.post<BaseResponseDTO>(`${CoinageDataService.API_URL}category/save`, request);
    }

    public postCreateContractor(request: CreateEditContractorDTO) {
        console.log(request);
        return lastValueFrom(this.http.post<BaseResponseDTO>(`${CoinageDataService.API_URL}contractor/save`, request));
    }

    public postCreateItem(request: CreateEditItemDTO) {
        return lastValueFrom(this.http.post<BaseResponseDTO>(`${CoinageDataService.API_URL}item/save`, request));
    }

    public getItemPackaging(itemId: number): Promise<ItemPackagingDTO[]> {
        return lastValueFrom(this.http.get<ItemPackagingDTO[]>(`${CoinageDataService.API_URL}items/${itemId}/packaging`));
    }

    public getItemLinkRules(itemId: number, asCompanion = false): Promise<ItemLinkRuleDTO[]> {
        const url = `${CoinageDataService.API_URL}items/${itemId}/linked-item-rules`;
        return lastValueFrom(this.http.get<ItemLinkRuleDTO[]>(asCompanion ? `${url}/as-companion` : url));
    }

    public saveItemLinkRule(itemId: number, rule: ItemLinkRuleInput, id?: number): Promise<ItemLinkRuleDTO> {
        const url = `${CoinageDataService.API_URL}items/${itemId}/linked-item-rules`;
        return lastValueFrom(id == null ? this.http.post<ItemLinkRuleDTO>(url, rule) : this.http.put<ItemLinkRuleDTO>(`${url}/${id}`, rule));
    }

    public deleteItemLinkRule(itemId: number, id: number): Promise<void> {
        return lastValueFrom(this.http.delete<void>(`${CoinageDataService.API_URL}items/${itemId}/linked-item-rules/${id}`));
    }

    public getLinkedItemCurrencies(): Promise<string[]> {
        return lastValueFrom(this.http.get<string[]>(`${CoinageDataService.API_URL}linked-items/currencies`));
    }

    public previewLinkedItems(request: LinkedItemPreviewRequest): Promise<LinkedItemOption[][]> {
        return lastValueFrom(this.http.post<LinkedItemOption[][]>(`${CoinageDataService.API_URL}linked-items/preview`, request));
    }

    public saveItemPackaging(itemId: number, input: ItemPackagingSaveInput, replacedId?: number): Promise<ItemPackagingDTO> {
        const url = `${CoinageDataService.API_URL}items/${itemId}/packaging`;
        return lastValueFrom(replacedId ? this.http.put<ItemPackagingDTO>(`${url}/${replacedId}`, input) : this.http.post<ItemPackagingDTO>(url, input));
    }

    public setItemPackagingState(itemId: number, id: number, action: 'prefer' | 'archive' | 'unarchive'): Promise<BaseResponseDTO> {
        return lastValueFrom(this.http.post<BaseResponseDTO>(`${CoinageDataService.API_URL}items/${itemId}/packaging/${id}/${action}`, {}));
    }

    public deleteItemPackaging(itemId: number, id: number): Promise<BaseResponseDTO> {
        return lastValueFrom(this.http.delete<BaseResponseDTO>(`${CoinageDataService.API_URL}items/${itemId}/packaging/${id}`));
    }

    public deleteTransfer(transferId: number): Observable<boolean> {
        return this.http.delete<boolean>(`${CoinageDataService.API_URL}transfer/${transferId}`);
    }

    public postSplitTransaction(transferId: number, request: SplitTransferDTO): Promise<BaseResponseDTO> {
        return lastValueFrom(this.http.post<BaseResponseDTO>(`${CoinageDataService.API_URL}transfer/${transferId}/split`, request));
    }

    /** @deprecated Use tags for new reports. */
    public getTotalPerCategory(year: number, month: number, day?: number): Observable<TotalInMonthByCategory[]> {
        return this.http.get<TotalInMonthByCategory[]>(`${CoinageDataService.API_URL}category/totalPerCategory/${year}/${month}${day ? '/' + day : ''}`);
    }

    public getAllItems(): Promise<ItemWithLastUsedPriceDTO[]> {
        return lastValueFrom(this.http.get<ItemWithLastUsedPriceDTO[]>(`${CoinageDataService.API_URL}items/all`));
    }

    public getItems(): Observable<ItemWithLastUsedPriceDTO[]> {
        return this.http.get<ItemWithLastUsedPriceDTO[]>(`${CoinageDataService.API_URL}items/all`);
    }

    public getItemsWithPackaging(): Observable<ItemWithPackagingDTO[]> {
        return this.http.get<ItemWithPackagingDTO[]>(`${CoinageDataService.API_URL}items/all/with-packaging`);
    }

    public getItemDetails(id: number): Promise<ItemDetailsDTO> {
        return lastValueFrom(this.http.get<ItemDetailsDTO>(`${CoinageDataService.API_URL}item/${id}`).pipe(map((i) => plainToInstance(ItemDetailsDTO, i))));
    }

    public getItemKinds(): Observable<ItemKindDTO[]> {
        return this.http.get<ItemKindDTO[]>(`${CoinageDataService.API_URL}items/kinds`);
    }

    public postCreateAdvancedTransfers(request: CreateMultipleTransfersDTO): Promise<BaseResponseDTO> {
        return lastValueFrom(this.http.post<BaseResponseDTO>(`${CoinageDataService.API_URL}transfer/createAdvanced`, request));
    }

    public async getServerDate(): Promise<Date> {
        const a = await lastValueFrom(this.http.get<Date>(`${CoinageDataService.API_URL}user/date`));
        console.log(a);
        return a;
    }

    public postBulkEditTransfers(request: BulkEditTransferDTO): Promise<BaseResponseDTO> {
        return lastValueFrom(this.http.post<BaseResponseDTO>(`${CoinageDataService.API_URL}transfers/bulk-edit`, request));
    }

    public postBulkDeleteTransfers(request: BulkDeleteTransferDTO): Promise<BaseResponseDTO> {
        return lastValueFrom(this.http.post<BaseResponseDTO>(`${CoinageDataService.API_URL}transfers/bulk-delete`, request));
    }

    // Schedule methods
    public getAllSchedules(): Observable<ScheduleDTO[]> {
        return this.http.get<ScheduleDTO[]>(`${CoinageDataService.API_URL}schedules/all`);
    }

    public getScheduleById(id: number): Promise<ScheduleDTO> {
        return lastValueFrom(this.http.get<ScheduleDTO>(`${CoinageDataService.API_URL}schedules/${id}`));
    }

    public postCreateSchedule(request: CreateScheduleDTO): Promise<BaseResponseDTO> {
        return lastValueFrom(this.http.post<BaseResponseDTO>(`${CoinageDataService.API_URL}schedules/create`, request));
    }

    public deleteSchedule(id: number): Promise<BaseResponseDTO> {
        return lastValueFrom(this.http.delete<BaseResponseDTO>(`${CoinageDataService.API_URL}schedules/${id}`));
    }

    // Receipt methods
    public getAllReceipts(): Observable<ReceiptDTO[]> {
        return this.http.get<ReceiptDTO[]>(`${CoinageDataService.API_URL}receipts/all`);
    }

    public confirmReceipt(receiptId: number, body: ConfirmReceiptDTO): Promise<BaseResponseDTO> {
        return lastValueFrom(this.http.post<BaseResponseDTO>(`${CoinageDataService.API_URL}receipt/${receiptId}/confirm`, body));
    }
}
