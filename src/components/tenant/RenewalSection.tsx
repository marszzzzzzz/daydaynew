import { useState } from "react";
import type { inferRouterOutputs } from "@trpc/server";
import type { AppRouter } from "../../../server/router";
import { toast } from "sonner";
import { trpc } from "@/providers/trpc";
import { askConfirm } from "@/components/AppDialog";
import { fmtMoney } from "@/lib/format";
import { RENEWAL_MESSAGE_MAX } from "@contracts/renewal";

const when = (d: Date | string) => new Date(d).toLocaleDateString("en-CA", { timeZone: "Asia/Hong_Kong" });

/** 租戶專區「租約 · 續約」：店主開放咗先顯示 */
export default function RenewalSection() {
  const data = trpc.shop.myRenewal.useQuery();
  const d = data.data;
  if (!d || !d.enabled) return null;

  return (
    <section className="mt-12" data-tour="renewal">
      <h2 className="font-display text-xl font-black tracking-tight">租約 · 續約</h2>
      <p className="mt-1 text-[12.5px] text-ink/55">想繼續租，可以喺度申請續約；續幾耐、租金由店主決定，批咗會喺度顯示。</p>
      <div className="mt-4 space-y-3">
        {d.leases.map((l) => (
          <LeaseCard key={l.leaseId} lease={l} />
        ))}
        {d.leases.length === 0 && <p className="border border-dashed border-ink/25 px-4 py-3 text-[12.5px] text-ink/55">而家冇生效中嘅租約。</p>}
      </div>
    </section>
  );
}

type Lease = NonNullable<inferRouterOutputs<AppRouter>["shop"]["myRenewal"]>["leases"][number];

function LeaseCard({ lease }: { lease: Lease }) {
  const utils = trpc.useUtils();
  const [message, setMessage] = useState("");
  const refresh = () => utils.shop.myRenewal.invalidate();
  const request = trpc.shop.requestRenewal.useMutation({
    onSuccess: () => {
      toast.success("已申請續約，店主處理後會喺度顯示結果");
      setMessage("");
      refresh();
    },
    onError: (e) => toast.error(e.message),
  });
  const cancel = trpc.shop.cancelRenewal.useMutation({
    onSuccess: () => {
      toast.success("已取消申請");
      refresh();
    },
    onError: (e) => toast.error(e.message),
  });

  const r = lease.request;
  const left = lease.daysLeft === 0 ? "今日到期" : `尚餘 ${lease.daysLeft} 日`;

  return (
    <div className="border border-ink/25 p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="font-mono text-[13.5px] font-semibold">格仔 {lease.gridCode}</p>
        <p className={`font-mono text-[12px] ${lease.daysLeft <= 30 ? "text-ochre-deep" : "text-ink/55"}`}>{left}</p>
      </div>
      <p className="mt-1 font-mono text-[12.5px] text-ink/65">
        租約 {lease.startDate} → {lease.endDate} · 月租 ${fmtMoney(lease.monthlyRent)}
      </p>

      {lease.renewedTo ? (
        <div className="mt-4 border-l-2 border-ink pl-3 text-[13px]">
          <p className="font-semibold">已續約 ✓</p>
          <p className="mt-0.5 font-mono text-[12.5px] text-ink/70">
            新租約 {lease.renewedTo.startDate} → {lease.renewedTo.endDate} · 月租 ${fmtMoney(lease.renewedTo.monthlyRent)}
          </p>
          {r?.reply && <p className="mt-1 text-[12.5px] text-ink/65">店主：{r.reply}</p>}
        </div>
      ) : r?.status === "pending" ? (
        <div className="mt-4 border-l-2 border-ochre-deep pl-3 text-[13px]">
          <p className="font-semibold text-ochre-deep">已申請續約，等店主處理</p>
          <p className="mt-0.5 font-mono text-[11.5px] text-ink/50">申請於 {when(r.requestedAt)}</p>
          {r.message && <p className="mt-1 text-[12.5px] text-ink/65">你嘅留言：{r.message}</p>}
          <button
            disabled={cancel.isPending}
            onClick={async () => {
              if (await askConfirm("取消呢個續約申請？", { confirmLabel: "取消申請", danger: true })) cancel.mutate({ id: r.id });
            }}
            className="mt-2 font-mono text-[11.5px] text-ink/55 underline-offset-2 hover:underline disabled:opacity-40"
          >
            取消申請
          </button>
        </div>
      ) : (
        <div className="mt-4">
          {r?.status === "rejected" && (
            <p className="mb-3 border-l-2 border-red-800/60 pl-3 text-[12.5px] text-ink/70">
              上次申請店主未批{r.reply ? `：${r.reply}` : "。"}
            </p>
          )}
          <textarea
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            maxLength={RENEWAL_MESSAGE_MAX}
            rows={2}
            placeholder="留言畀店主（可留空），例如想續幾耐"
            aria-label="續約留言"
            className="w-full border border-ink/30 bg-cream px-3 py-2 text-[13px] outline-none focus:border-ink"
          />
          <button
            disabled={request.isPending}
            onClick={async () => {
              if (await askConfirm(`申請續租格仔 ${lease.gridCode}？\n店主會決定續約期同租金，批咗會喺呢度顯示。`, { confirmLabel: "申請續約" })) {
                request.mutate({ leaseId: lease.leaseId, message: message.trim() || undefined });
              }
            }}
            className="mt-2 border border-ink bg-ink px-4 py-2 font-mono text-[12px] tracking-[0.08em] text-cream transition-colors hover:bg-ink/85 disabled:opacity-40"
          >
            {request.isPending ? "申請中…" : "申請續約"}
          </button>
        </div>
      )}
    </div>
  );
}
