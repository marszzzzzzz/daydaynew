/**
 * 續約：租客申請、店主批准後開一份新租約（舊租約完結翌日開始）。
 * 純函數，前後端共用，方便測試。日期一律 YYYY-MM-DD（UTC 計，唔受時區影響）。
 */

export type RenewalStatus = "pending" | "approved" | "rejected" | "cancelled";

/** 租客留言上限 */
export const RENEWAL_MESSAGE_MAX = 500;
/** 店主回覆上限 */
export const RENEWAL_REPLY_MAX = 500;

const DAY_MS = 86_400_000;
const parse = (d: string) => Date.parse(d + "T00:00:00Z");
const fmt = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export function nextDay(date: string): string {
  return fmt(parse(date) + DAY_MS);
}

/** 預設續一年（2 月 29 日 → 翌年 2 月 28 日） */
export function defaultRenewalEnd(oldEndDate: string): string {
  const [y, m, d] = oldEndDate.split("-").map(Number);
  const lastDay = new Date(Date.UTC(y + 1, m, 0)).getUTCDate();
  return `${y + 1}-${String(m).padStart(2, "0")}-${String(Math.min(d, lastDay)).padStart(2, "0")}`;
}

type Period = { startDate: string; endDate: string };

/** 兩段日期（包頭包尾）有冇重疊 */
export function leasesOverlap(a: Period, b: Period): boolean {
  return a.startDate <= b.endDate && b.startDate <= a.endDate;
}

/** 由 today 去 date 仲有幾多日（負數 = 已過） */
export function daysUntil(date: string, today: string): number {
  return Math.round((parse(date) - parse(today)) / DAY_MS);
}

export function latestRequest<T extends { id: number }>(requests: readonly T[]): T | undefined {
  return requests.reduce<T | undefined>((best, r) => (!best || r.id > best.id ? r : best), undefined);
}

/**
 * 租客頁面顯示嘅租約：未完結嘅；續約出嚟、但舊租約仲未完嘅新租約唔另外顯示
 * （舊租約卡會寫「已續約至…」）。按完結日期排。
 */
export function visibleRenewalLeases<T extends Period & { id: number }>(leases: readonly T[], successorIds: readonly number[], today: string): T[] {
  const current = leases.filter((l) => l.endDate >= today);
  const shownIds = new Set(current.map((l) => l.id));
  const hidden = new Set(
    successorIds.filter((id) => {
      const lease = current.find((l) => l.id === id);
      // 新租約未開始 = 舊租約仲生效緊，由舊租約代表
      return lease && lease.startDate > today && shownIds.has(id);
    }),
  );
  return current.filter((l) => !hidden.has(l.id)).sort((a, b) => a.endDate.localeCompare(b.endDate));
}
