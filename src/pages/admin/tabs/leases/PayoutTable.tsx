import { fmtMoney } from "@/lib/format";
import type { PayoutRow } from "@contracts/payout";
import { ActionButton, EmptyRow } from "../../ui";

interface PayoutTableProps {
  rows: PayoutRow[];
  busy: boolean;
  onPaid: (row: PayoutRow) => void;
  onUnpaid: (row: PayoutRow) => void;
}

/** 每個租戶每個月一行：銷售總額、轉咗賬未、記錄掣。欄位夾埋兩行字，手機唔使打橫捲都撳到掣。 */
export default function PayoutTable({ rows, busy, onPaid, onUnpaid }: PayoutTableProps) {
  return (
    <div className="mt-4 overflow-x-auto">
      <table className="ledger-table w-full text-[13.5px]">
        <thead>
          <tr className="text-left">
            <th className="py-3 pr-3">租戶</th>
            <th className="py-3 pr-3 text-right sm:pr-8">銷售總額</th>
            <th className="py-3 pr-3">狀態</th>
            <th className="py-3 text-right">操作</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={`${r.tenantId}-${r.month}`} className="align-top transition-colors hover:bg-ochre/10">
              <td className="py-3 pr-3">
                {r.tenantName}
                <span className="block font-mono text-[11.5px] text-ink/65">{r.month}</span>
              </td>
              <td className="py-3 pr-3 text-right font-mono sm:pr-8">
                <b>${fmtMoney(r.salesTotal)}</b>
                <span className="block text-[11.5px] text-ink/65">{r.salesCount} 筆</span>
                {r.statementPayback !== null && <span className="block text-[11.5px] text-tang-ink">月結單係 ${fmtMoney(r.statementPayback)}</span>}
              </td>
              <td className="py-3 pr-3">
                <span className={`font-semibold ${r.paid ? "text-ink" : "text-tang-ink"}`}>{r.paid ? "✓ 已轉賬" : "未轉賬"}</span>
                {r.paid && <span className="block font-mono text-[11.5px] text-ink/65">{r.paid.paidAt}</span>}
                {r.paid && r.changeSincePaid !== 0 && (
                  <span className="block text-[11.5px] text-tang-ink">
                    轉咗 ${fmtMoney(r.paid.amount)}，之後銷售{r.changeSincePaid > 0 ? "多咗" : "少咗"} ${fmtMoney(Math.abs(r.changeSincePaid))}
                  </span>
                )}
              </td>
              <td className="py-3 text-right">
                {r.paid ? (
                  <button type="button" disabled={busy} onClick={() => onUnpaid(r)} aria-label={`${r.tenantName} ${r.month} 改回未轉賬`} className="row-action font-mono text-[11.5px] text-ink/65 disabled:opacity-40">
                    改回未轉賬
                  </button>
                ) : (
                  <ActionButton tone="ochre" disabled={busy} onClick={() => onPaid(r)}>
                    記錄已轉賬
                  </ActionButton>
                )}
              </td>
            </tr>
          ))}
          {rows.length === 0 && <EmptyRow colSpan={4} text="冇符合嘅記錄（冇銷售嘅租戶唔會列出）" />}
        </tbody>
      </table>
    </div>
  );
}
