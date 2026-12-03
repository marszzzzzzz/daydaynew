import { useState } from "react";
import type { inferRouterOutputs } from "@trpc/server";
import type { AppRouter } from "../../../../../server/router";
import { toast } from "sonner";
import { trpc } from "@/providers/trpc";
import { askConfirm, askPrompt } from "@/components/AppDialog";
import { fmtMoney } from "@/lib/format";
import { RENEWAL_REPLY_MAX, defaultRenewalEnd, nextDay } from "@contracts/renewal";

type Row = inferRouterOutputs<AppRouter>["shop"]["admin"]["listRenewals"][number];

const STATUS_LABEL: Record<Row["status"], string> = { pending: "處理緊", approved: "已批准", rejected: "已拒絕", cancelled: "租客取消" };
const when = (d: Date | string | null) => (d ? new Date(d).toLocaleDateString("en-CA", { timeZone: "Asia/Hong_Kong" }) : "—");
/** 已處理嘅申請最多顯示幾多個 */
const HISTORY_LIMIT = 20;

/** 05 租約管理：租客續約申請（店主喺 06 租戶管理逐個開放） */
export default function RenewalRequests() {
  const list = trpc.shop.admin.listRenewals.useQuery();
  const [showHistory, setShowHistory] = useState(false);
  const rows = list.data ?? [];
  if (rows.length === 0) return null;
  const pending = rows.filter((r) => r.status === "pending");
  const done = rows.filter((r) => r.status !== "pending");

  return (
    <div className="mt-8 border-2 border-ink p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-[15px] font-semibold">
          續約申請 {pending.length > 0 && <span className="ml-1 bg-ochre-deep px-2 py-0.5 font-mono text-[11.5px] text-cream">{pending.length} 個待處理</span>}
        </h3>
        <p className="text-[12px] text-ink/55">喺 06 租戶管理逐個開放。批准會開一份新租約（舊租約完結翌日開始），舊租約照舊到期。</p>
      </div>
      <div className="mt-4 space-y-4">
        {pending.map((r) => (
          <PendingRow key={r.id} row={r} />
        ))}
        {pending.length === 0 && <p className="text-[12.5px] text-ink/55">冇待處理嘅申請。</p>}
      </div>
      {done.length > 0 && (
        <div className="mt-5">
          <button onClick={() => setShowHistory(!showHistory)} className="font-mono text-[11.5px] text-ink/60 underline-offset-2 hover:underline">
            {showHistory ? "收起" : `已處理（${done.length}）`}
          </button>
          {showHistory && (
            <ul className="mt-2 divide-y divide-ink/10 text-[12.5px]">
              {done.slice(0, HISTORY_LIMIT).map((r) => (
                <li key={r.id} className="flex flex-wrap gap-x-4 gap-y-0.5 py-2">
                  <span className="font-mono">{when(r.decidedAt ?? r.requestedAt)}</span>
                  <span className="font-medium">{r.tenantName}</span>
                  <span className="font-mono">格仔 {r.gridCode}</span>
                  <span className={r.status === "approved" ? "font-semibold" : "text-ink/55"}>{STATUS_LABEL[r.status]}</span>
                  {r.reply && <span className="text-ink/55">回覆：{r.reply}</span>}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

function PendingRow({ row }: { row: Row }) {
  const utils = trpc.useUtils();
  const [startDate, setStartDate] = useState(nextDay(row.lease.endDate));
  const [endDate, setEndDate] = useState(defaultRenewalEnd(row.lease.endDate));
  const [rent, setRent] = useState(String(Number(row.lease.monthlyRent)));
  const [deposit, setDeposit] = useState(String(Number(row.lease.deposit)));
  const [freeDays, setFreeDays] = useState("0");
  const [reply, setReply] = useState("");

  const refresh = () => {
    utils.shop.admin.listRenewals.invalidate();
    utils.shop.admin.listLeases.invalidate();
    utils.shop.admin.leaseRentOverview.invalidate();
    utils.shop.admin.listGrids.invalidate();
    utils.shop.admin.stats.invalidate();
  };
  const approve = trpc.shop.admin.approveRenewal.useMutation({
    onSuccess: () => {
      toast.success(`已批准：${row.tenantName} 格仔 ${row.gridCode} 新租約 ${startDate} → ${endDate}`);
      refresh();
    },
    onError: (e) => toast.error(e.message),
  });
  const reject = trpc.shop.admin.rejectRenewal.useMutation({
    onSuccess: () => {
      toast.success("已拒絕，租客會見到你嘅回覆");
      refresh();
    },
    onError: (e) => toast.error(e.message),
  });
  const busy = approve.isPending || reject.isPending;

  const onApprove = async () => {
    const r = Number(rent);
    const dep = Number(deposit);
    const free = parseInt(freeDays, 10);
    if (!Number.isFinite(r) || r < 0 || !Number.isFinite(dep) || dep < 0 || !Number.isInteger(free) || free < 0) return toast.error("請檢查月租、按金、免租日數");
    if (endDate <= startDate) return toast.error("結束日期必須遲過開始日期");
    const ok = await askConfirm(`批准 ${row.tenantName} 續租格仔 ${row.gridCode}？\n新租約 ${startDate} → ${endDate} · 月租 $${fmtMoney(r)} · 按金 $${fmtMoney(dep)}${free ? ` · 免租 ${free} 日` : ""}`, { confirmLabel: "批准並開新租約" });
    if (ok) approve.mutate({ id: row.id, startDate, endDate, monthlyRent: r, deposit: dep, rentFreeDays: free, reply: reply.trim() || undefined });
  };
  const onReject = async () => {
    const text = await askPrompt(`拒絕 ${row.tenantName} 嘅續約申請？可以寫低原因畀租客睇（可留空）。`, reply, { confirmLabel: "拒絕" });
    if (text !== null) reject.mutate({ id: row.id, reply: text.trim() || undefined });
  };

  const input = "underline-input !py-1 font-mono text-[13px]";
  return (
    <div className="border border-ink/25 p-4">
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 text-[13px]">
        <span className="font-semibold">{row.tenantName}</span>
        <span className="font-mono">格仔 {row.gridCode}</span>
        <span className="font-mono text-ink/60">
          現租約 {row.lease.startDate} → {row.lease.endDate} · 月租 ${fmtMoney(row.lease.monthlyRent)}
        </span>
        <span className="font-mono text-[11.5px] text-ink/45">申請於 {when(row.requestedAt)}</span>
      </div>
      {row.message && <p className="mt-1 text-[12.5px] text-ink/70">租客留言：{row.message}</p>}
      <div className="mt-3 grid gap-3 sm:grid-cols-3 lg:grid-cols-6 lg:items-end">
        <label className="text-[11.5px] text-ink/60">
          新租約開始
          <input type="date" className={input} value={startDate} onChange={(e) => setStartDate(e.target.value)} />
        </label>
        <label className="text-[11.5px] text-ink/60">
          新租約結束
          <input type="date" className={input} value={endDate} onChange={(e) => setEndDate(e.target.value)} />
        </label>
        <label className="text-[11.5px] text-ink/60">
          月租
          <input className={input} inputMode="decimal" value={rent} onChange={(e) => setRent(e.target.value)} />
        </label>
        <label className="text-[11.5px] text-ink/60">
          按金
          <input className={input} inputMode="decimal" value={deposit} onChange={(e) => setDeposit(e.target.value)} />
        </label>
        <label className="text-[11.5px] text-ink/60">
          免租日數
          <input className={input} inputMode="numeric" value={freeDays} onChange={(e) => setFreeDays(e.target.value)} />
        </label>
        <label className="text-[11.5px] text-ink/60">
          回覆租客（可留空）
          <input className="underline-input !py-1 text-[13px]" maxLength={RENEWAL_REPLY_MAX} value={reply} onChange={(e) => setReply(e.target.value)} />
        </label>
      </div>
      <div className="mt-3 flex gap-3">
        <button disabled={busy} onClick={onApprove} className="border border-ink bg-ink px-4 py-1.5 font-mono text-[12px] text-cream hover:bg-ink/85 disabled:opacity-40">
          批准
        </button>
        <button disabled={busy} onClick={onReject} className="border border-red-800/60 px-4 py-1.5 font-mono text-[12px] text-red-800/80 hover:bg-red-800/5 disabled:opacity-40">
          拒絕
        </button>
      </div>
    </div>
  );
}
