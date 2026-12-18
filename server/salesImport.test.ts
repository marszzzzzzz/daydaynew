import { describe, expect, test } from "vitest";
import { MAX_SALE_AMOUNT, MAX_SALE_QUANTITY, parseImportRow, saleLimitError } from "./salesImport";

const row = { saleDate: "2026-12-01", saleTime: "", gridCode: "", productName: "手作皂", quantity: "2", unitPrice: "10.5", note: "" };

describe("parseImportRow", () => {
  test("正常一行：自動計總額，時間同備註留空", () => {
    expect(parseImportRow(row)).toEqual({
      ok: true,
      value: { saleDate: "2026-12-01", saleTime: null, rawGridCode: "", productName: "手作皂", quantity: 2, unitPrice: "10.50", totalAmount: "21.00", note: "" },
    });
  });

  test.each([
    ["日期", { saleDate: "01/12/2026" }, /日期格式錯誤/],
    ["時間", { saleTime: "25:99" }, /時間格式錯誤/],
    ["貨名空白", { productName: "  " }, /貨品名稱空白/],
    ["數量係 0", { quantity: "0" }, /數量錯誤/],
    ["數量太大", { quantity: "99999999999" }, /數量太大/],
    ["單價係負數", { unitPrice: "-1" }, /單價錯誤/],
    ["總額太大", { quantity: "1000", unitPrice: "99999999" }, /金額太大/],
  ])("%s → 報錯", (_label, patch, message) => {
    const result = parseImportRow({ ...row, ...patch });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toMatch(message);
  });
});

describe("saleLimitError", () => {
  test("啱啱到上限可以，超過就報錯", () => {
    expect(saleLimitError(MAX_SALE_QUANTITY, MAX_SALE_AMOUNT)).toBeNull();
    expect(saleLimitError(MAX_SALE_QUANTITY + 1, 1)).toMatch(/數量太大/);
    expect(saleLimitError(1, MAX_SALE_AMOUNT + 1)).toMatch(/金額太大/);
  });
});
