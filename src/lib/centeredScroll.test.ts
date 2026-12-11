import { describe, expect, test } from "vitest";
import { centeredScrollLeft } from "./centeredScroll";

describe("centeredScrollLeft", () => {
  test("將揀咗嘅分頁推到中間", () => {
    expect(centeredScrollLeft({ itemLeft: 543, itemWidth: 107, viewWidth: 375, contentWidth: 1800 })).toBe(409);
  });

  test("頭幾個分頁唔會推到負數", () => {
    expect(centeredScrollLeft({ itemLeft: 20, itemWidth: 80, viewWidth: 375, contentWidth: 1800 })).toBe(0);
  });

  test("最尾嘅分頁停喺盡頭", () => {
    expect(centeredScrollLeft({ itemLeft: 1680, itemWidth: 120, viewWidth: 375, contentWidth: 1800 })).toBe(1425);
  });

  test("全部放得落就唔使捲", () => {
    expect(centeredScrollLeft({ itemLeft: 200, itemWidth: 80, viewWidth: 900, contentWidth: 600 })).toBe(0);
  });
});
