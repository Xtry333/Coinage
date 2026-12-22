import { Injectable } from '@nestjs/common';
import { EntityManager } from 'typeorm';

import { FilteredTransfersDTO, GetFilteredTransfersRequest, TransferDTO, TransferType } from '@app/interfaces';

import { CategoryDao } from '../daos/category.dao';
import { TransferDao } from '../daos/transfer.dao';
import { Transfer } from '../entities/Transfer.entity';
import { getTransferTags } from './tag-mapper';
import { prepareTransferForSave } from './transfers/transfer-amount';

@Injectable()
export class TransfersService {
    public constructor(
        private readonly transferDao: TransferDao,
        private readonly categoryDao: CategoryDao,
    ) {}

    public async getAllFilteredPagedDTO(filter: GetFilteredTransfersRequest): Promise<TransferDTO[]> {
        return (await this.transferDao.getAllFilteredPaged(filter)).map((t) => this.toTransferDTO(t));
    }

    public async getGroupedPage(filter: GetFilteredTransfersRequest, unit: 'week' | 'month'): Promise<FilteredTransfersDTO> {
        const periods = await this.transferDao.getFilteredPeriods(filter, unit);
        const pages: { first: string; last: string; size: number }[] = [];
        let totalCount = 0;
        for (const period of periods) {
            totalCount += period.size;
            const page = pages.at(-1);
            if (!page || page.size + period.size > filter.rowsPerPage) {
                pages.push({ ...period });
            } else {
                page.first = period.first;
                page.size += period.size;
            }
        }
        const current = pages[filter.page - 1];
        const transfers = current
            ? await this.getAllFilteredPagedDTO({
                  ...filter,
                  page: 1,
                  rowsPerPage: current.size,
                  date: { from: new Date(current.first), to: new Date(current.last) },
              })
            : [];
        return { transfers, totalCount, pageCount: pages.length };
    }

    public getAllFilteredCount(filter: GetFilteredTransfersRequest): Promise<number> {
        return this.transferDao.getAllFilteredCount(filter);
    }

    public async getRecentTransfersForUserDTO(userId: number, recentCount: number): Promise<TransferDTO[]> {
        return (await this.transferDao.getRecentlyEditedTransfersForUser(userId, recentCount)).map((t) => this.toTransferDTO(t));
    }

    public async saveTransfer(transfer: Transfer, manager?: EntityManager): Promise<Transfer> {
        prepareTransferForSave(transfer);
        const categoryId = transfer.categoryId ?? transfer.category.id;
        const category = manager ? await this.categoryDao.getById(categoryId, manager) : await this.categoryDao.getById(categoryId);
        if (category === null) {
            throw new Error('Category not found');
        }

        if (!transfer.name) {
            transfer.name = category.name;
        }

        return manager ? this.transferDao.save(transfer, manager) : this.transferDao.save(transfer);
    }

    private toTransferDTO(transfer: Transfer): TransferDTO {
        return {
            id: transfer.id,
            name: transfer.name,
            amount: transfer.amount,
            currency: transfer.currency.symbol,
            type: this.getTransferType(transfer).value,
            categoryId: transfer.category?.id,
            categoryName: transfer.category?.name,
            contractorId: transfer.contractor?.id ?? null,
            contractorName: transfer.contractor?.name ?? null,
            originAccountId: transfer.originAccountId,
            originAccountName: `${transfer.originAccount.name} [${transfer.currency.symbol}]`,
            date: transfer.date,
            receiptId: transfer.receiptId ?? null,
            isFlagged: transfer.isFlagged,
            tags: getTransferTags(transfer),
        };
    }

    private getTransferType(transfer: Transfer): TransferType {
        if (transfer.originAccount.userId === transfer.targetAccount?.userId) {
            return TransferType.INTERNAL;
        }
        if (transfer.originAccount.userId === transfer.ownerUserId) {
            return TransferType.OUTCOME;
        }
        return TransferType.INCOME;
    }
}
