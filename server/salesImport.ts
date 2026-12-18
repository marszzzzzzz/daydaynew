/** 標準銷售 CSV 嘅逐行檢查（純計算，唔掂資料庫） */

/** 一行最多幾多件；資料庫欄位係 32-bit 整數，呢個上限主要攔截打錯數 */
export const MAX_SALE_QUANTITY = 100_000;
/** 一行最多幾多錢；資料庫欄位係 numeric(12,2) */
export const MAX_SALE_AMOUNT = 10_000_000;

export interface ImportRow {
  saleDate: string;
  saleTime?: string;
  gridCode: string;
  productName: string;
  quantity: string;
  unitPrice: string;
  note?: string;
}

export interface ParsedImportRow {
  saleDate: string;
  saleTime: string | null;
  rawGridCode: string;
  productName: string;
  quantity: number;
  unitPrice: string;
  totalAmount: string;
  note: string;
}

export type ImportRowResult = { ok: true; value: ParsedImportRow } | { ok: false; message: string };

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

const fail = (message: string): ImportRowResult => ({ ok: false, message });

/** 數量或者金額大過上限就回錯誤訊息，正常回 null */
export function saleLimitError(quantity: number, totalAmount: number): string | null {
  if (quantity > MAX_SALE_QUANTITY) return `數量太大：${quantity}（上限 ${MAX_SALE_QUANTITY}）`;
  if (totalAmount > MAX_SALE_AMOUNT) return `金額太大：${totalAmount}（上限 ${MAX_SALE_AMOUNT}）`;
  return null;
}

export function parseImportRow(row: ImportRow): ImportRowResult {
  const saleTime = (row.saleTime ?? "").trim();
  const productName = row.productName.trim();
  const quantity = parseInt(row.quantity, 10);
  const price = Number(row.unitPrice);

  if (!DATE_RE.test(row.saleDate)) return fail(`日期格式錯誤：${row.saleDate}`);
  if (saleTime && !TIME_RE.test(saleTime)) return fail(`時間格式錯誤：${saleTime}（須為 HH:MM）`);
  if (!productName) return fail("貨品名稱空白");
  if (!Number.isFinite(quantity) || quantity < 1) return fail(`數量錯誤：${row.quantity}`);
  if (!Number.isFinite(price) || price < 0) return fail(`單價錯誤：${row.unitPrice}`);
  const limitError = saleLimitError(quantity, quantity * price);
  if (limitError) return fail(limitError);

  return {
    ok: true,
    value: {
      saleDate: row.saleDate,
      saleTime: saleTime || null,
      rawGridCode: row.gridCode.trim(),
      productName,
      quantity,
      unitPrice: price.toFixed(2),
      totalAmount: (quantity * price).toFixed(2),
      note: (row.note ?? "").trim(),
    },
  };
}
