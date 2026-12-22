import { formatDate } from '@angular/common';

import type { GetFilteredTransfersRequest } from '@app/interfaces';

export type TransferGrouping = NonNullable<GetFilteredTransfersRequest['groupBy']> | 'combined';

interface DatedRow {
    date: Date;
    isTodayMarkerRow?: boolean;
}

export interface TransferGroup<T> {
    key: string;
    label: string;
    rows: T[];
    count: number;
}

// Transfer dates are calendar dates serialized as midnight UTC. PostgreSQL weeks start on Monday.
export function groupTransfers<T extends DatedRow>(rows: T[], mode: TransferGrouping, locale: string): TransferGroup<T>[] {
    if (mode === 'combined') return [{ key: mode, label: '', rows, count: rows.length }];
    const groups = new Map<string, TransferGroup<T>>();
    const display = (date: Date, pattern: string) => formatDate(date, pattern, locale, 'UTC');
    let marker: T | undefined;
    for (const row of rows) {
        if (row.isTodayMarkerRow) {
            marker = row;
            continue;
        }
        const start = new Date(row.date);
        if (mode === 'month') start.setUTCDate(1);
        else start.setUTCDate(start.getUTCDate() - ((start.getUTCDay() + 6) % 7));
        const key = mode + start.toISOString().slice(0, 10);
        let group = groups.get(key);
        if (!group) {
            const end = new Date(start);
            end.setUTCDate(start.getUTCDate() + 6);
            const label =
                mode === 'month'
                    ? display(start, 'LLLL yyyy')
                    : display(start, start.getUTCFullYear() === end.getUTCFullYear() ? 'd MMM' : 'd MMM yyyy') + ' – ' + display(end, 'd MMM yyyy');
            group = { key, label, rows: [], count: 0 };
            groups.set(key, group);
        }
        if (marker) {
            group.rows.push(marker);
            marker = undefined;
        }
        group.rows.push(row);
        group.count++;
    }
    const result = Array.from(groups.values());
    if (marker) result.at(-1)?.rows.push(marker);
    return result;
}
