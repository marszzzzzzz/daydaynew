import { useState } from "react";
import { toast } from "sonner";
import { askConfirm } from "@/components/AppDialog";
import { trpc } from "@/providers/trpc";
import { currentMonthStr, fmtMoney, todayStr } from "@/lib/format";
import { previousMonth } from "@contracts/statement";
import { summarisePayouts, type PayoutRow } from "@contracts/payout";
import { Field } from "../../ui";
import PayoutTable from "./PayoutTable";

type StatusFilter = "all" | "unpaid" | "paid";

const matches = (row: PayoutRow, month: string, status: StatusFilter): boolean =>
  (month === "" || row.month === month) && (status === "all" || (status === "paid") === (row.paid !== null));

/**
 * 租約管理 · 每月轉賬：每個租戶每個月嘅銷售總額，轉咗賬就撳「記錄已轉賬」，撳錯可以改返。
 * 只係記錄，唔會真係轉錢。
 */
export default function TenantPayouts() {
  const utils = trpc.useUtils();
  const lastMonth = previousMonth(currentMonthStr());
  const [month, setMonth] = useState(lastMonth);
  const [status, setStatus] = useState<StatusFilter>("all");
  const [paidAt, setPaidAt] = useState(todayStr());
  const list = trpc.shop.admin.listPayouts.useQuery();

  const refresh = () => void utils.shop.admin.listPayouts.invalidate();
  const onError = (e: { message: string }) => {
    toast.error(e.message);
    refresh();
  };
  const markPaid = trpc.shop.admin.markPayoutPaid.useMutation({
    onSuccess: (_r, v) => {
      toast.success(`${v.month} 已記錄轉賬 $${fmtMoney(v.expectedAmount)}`);
      refresh();
    },
    onError,
  });
  const markUnpaid = trpc.shop.admin.markPayoutUnpaid.useMutation({
    onSuccess: (_r, v) => {
      toast.success(`${v.month} 已改回未轉賬`);
      refresh();
    },
    onError,
  });

  const onPaid = async (r: PayoutRow) => {
    if (!paidAt) return toast.error("請輸入轉賬日期");
    const early = `${r.month} 未完，之後再有銷售就會同記錄嘅金額唔同。照樣記錄 ${r.tenantName} 已轉賬 $${fmtMoney(r.salesTotal)}？`;
    if (r.month >= currentMonthStr() && !(await askConfirm(early, { confirmLabel: "記錄已轉賬" }))) return;
    markPaid.mutate({ tenantId: r.tenantId, month: r.month, expectedAmount: r.salesTotal, paidAt });
  };
  const onUnpaid = async (r: PayoutRow) => {
    const msg = `將 ${r.tenantName} ${r.month} 改回未轉賬？之前記低嘅日期（${r.paid?.paidAt}）同金額（$${fmtMoney(r.paid?.amount)}）會刪走。`;
    if (await askConfirm(msg, { danger: true, confirmLabel: "改回未轉賬" })) markUnpaid.mutate({ tenantId: r.tenantId, month: r.month });
  };

  const all = list.data?.rows ?? [];
  const months = [...new Set([currentMonthStr(), lastMonth, ...all.map((r) => r.month)])].sort().reverse();
  const inMonth = all.filter((r) => matches(r, month, "all"));
  const summary = summarisePayouts(inMonth);
  const overall = summarisePayouts(all);
  const unassigned = (list.data?.unassigned ?? []).filter((u) => month === "" || u.month === month);
  const unassignedCount = unassigned.reduce((n, u) => n + u.count, 0);
  const unassignedAmount = unassigned.reduce((n, u) => n + Math.round(u.amount * 100), 0) / 100;

  return (
    <section className="mt-16" aria-labelledby="payout-title">
      <h2 id="payout-title" className="font-display text-xl font-black tracking-tight">每月轉賬</h2>
      <p className="mt-1 max-w-3xl text-[13px] leading-[1.8] text-ink/65">
        每個租戶每個月嘅銷售總額（唔扣租金）。轉咗賬俾租戶之後撳「記錄已轉賬」，撳錯可以改返。呢度只係記錄，唔會真係轉錢。
      </p>

      <div className="mt-5 flex flex-wrap items-end gap-5 border border-ink/25 p-5">
        <Field label="銷售月份">
          <select className="underline-input !w-auto min-w-[9rem] bg-transparent font-mono" value={month} onChange={(e) => setMonth(e.target.value)}>
            <option value="">全部月份</option>
            {months.map((m) => (
              <option key={m} value={m}>{m}</option>
            ))}
          </select>
        </Field>
        <Field label="狀態">
          <select className="underline-input !w-auto min-w-[7rem] bg-transparent" value={status} onChange={(e) => setStatus(e.target.value as StatusFilter)}>
            <option value="all">全部</option>
            <option value="unpaid">未轉賬</option>
            <option value="paid">已轉賬</option>
          </select>
        </Field>
        <Field label="轉賬日期（記錄時用）">
          <input type="date" className="underline-input !w-auto font-mono" value={paidAt} max={todayStr()} onChange={(e) => setPaidAt(e.target.value)} />
        </Field>
      </div>

      {!list.data ? (
        <p className="mt-6 text-[13px] text-ink/65">{list.error ? `載入唔到：${list.error.message}` : "載入中…"}</p>
      ) : (
        <>
          <p className="mt-5 text-[13.5px]">
            {month || "全部月份"}：<b className="text-tang-ink">未轉賬 ${fmtMoney(summary.unpaidAmount)}</b>（{summary.unpaidCount} 個） · 已轉賬 ${fmtMoney(summary.paidAmount)}（{summary.paidCount} 個）
          </p>
          {overall.unpaidCount > summary.unpaidCount && (
            <p className="mt-1 text-[12.5px] text-ink/65">
              連埋其他月份，總共未轉賬 ${fmtMoney(overall.unpaidAmount)}（{overall.unpaidCount} 個）。
              <button
                type="button"
                onClick={() => {
                  setMonth("");
                  setStatus("unpaid");
                }}
                className="row-action font-mono text-[11.5px] text-ochre-ink"
              >
                睇全部未轉賬
              </button>
            </p>
          )}
          {summary.changedCount > 0 && <p className="mt-1 text-[12.5px] text-tang-ink">有 {summary.changedCount} 個喺轉賬之後銷售有變，睇下面橙色字。</p>}
          <PayoutTable rows={inMonth.filter((r) => matches(r, month, status))} busy={markPaid.isPending || markUnpaid.isPending} onPaid={onPaid} onUnpaid={onUnpaid} />
          {unassignedCount > 0 && (
            <p className="mt-3 text-[12px] leading-[1.8] text-ink/65">
              另有 {unassignedCount} 筆格仔銷售（${fmtMoney(unassignedAmount)}）嗰日冇對應租約，唔知屬於邊個租戶，所以冇計入上面。
            </p>
          )}
        </>
      )}
    </section>
  );
}
