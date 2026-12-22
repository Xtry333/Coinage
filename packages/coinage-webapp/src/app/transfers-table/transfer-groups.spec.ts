import { groupTransfers } from './transfer-groups';

describe('transfer groups', () => {
    const rows = ['2026-01-05', '2026-01-04', '2025-12-29', '2025-12-28'].map((date) => ({ date: new Date(date) }));
    it('starts on Monday and keeps a cross-year week intact', () => {
        const groups = groupTransfers(rows, 'week', 'en-US');
        expect(groups.map((group) => group.count)).toEqual([1, 2, 1]);
        expect(groups[1].label).toBe('29 Dec 2025 – 4 Jan 2026');
        expect(groups.flatMap((group) => group.rows)).toEqual(rows);
    });
    it('separates January and December without counting the today marker', () => {
        const marker = { date: new Date(), isTodayMarkerRow: true };
        const groups = groupTransfers([rows[0], marker, ...rows.slice(1)], 'month', 'en-US');
        expect(groups.map((group) => group.label)).toEqual(['January 2026', 'December 2025']);
        expect(groups.map((group) => group.count)).toEqual([2, 2]);
        expect(groups[0].rows[1]).toBe(marker);
    });
    it('leaves the combined list in its original order', () => {
        expect(groupTransfers(rows, 'combined', 'en-US')[0].rows).toBe(rows);
    });
});
