import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";
// @ts-expect-error 設定檔係純 JS，冇型別宣告
import tailwindConfig from "../../tailwind.config.js";

/** WCAG AA：細字同背景嘅對比度最少 4.5 */
const MIN_CONTRAST = 4.5;
/** 墨黑透明度低過呢個數，喺米紙底就唔夠 4.5 */
const MIN_INK_OPACITY = 65;
/** 米白透明度低過呢個數，喺黑底就唔夠 4.5 */
const MIN_CREAM_OPACITY = 50;

const SRC = path.resolve(import.meta.dirname, "..");
const colors = tailwindConfig.theme.extend.colors as unknown as Record<string, string>;

type Rgb = readonly [number, number, number];
const rgb = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as unknown as Rgb;
const channel = (v: number) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
const luminance = ([r, g, b]: Rgb) => 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
const mix = (top: Rgb, under: Rgb, alpha: number): Rgb => top.map((v, i) => v * alpha + under[i] * (1 - alpha)) as unknown as Rgb;
const contrast = (a: Rgb, b: Rgb) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

/** 自己寫嘅畫面檔案（shadcn 嘅 ui/ 用另一套 token，唔計） */
const sourceLines = readdirSync(SRC, { recursive: true, encoding: "utf8" })
  .filter((f) => /\.(tsx|css)$/.test(f) && !f.includes(`components${path.sep}ui`))
  .flatMap((f) =>
    readFileSync(path.join(SRC, f), "utf8")
      .split("\n")
      .map((text, i) => ({ at: `${f}:${i + 1}`, text })),
  );

const offenders = (isBad: (text: string) => boolean) => sourceLines.filter((l) => isBad(l.text)).map((l) => l.at);

const opacityBelow = (color: string, min: number) => (text: string) =>
  [...text.matchAll(new RegExp(`text-${color}/(\\d+)`, "g"))].some((m) => Number(m[1]) < min);

describe("細字對比度", () => {
  test.each(["ochre-ink", "tang-ink"])("%s 喺所有淺色底都夠 4.5", (name) => {
    const text = rgb(colors[name]);
    const grounds = [
      rgb(colors.cream),
      rgb(colors["cream-2"]),
      mix(rgb(colors.ochre), rgb(colors.cream), 0.15),
      mix(rgb(colors.ochre), rgb(colors["cream-2"]), 0.15),
    ];
    for (const ground of grounds) expect(contrast(text, ground)).toBeGreaterThanOrEqual(MIN_CONTRAST);
  });

  test("最淡嘅墨黑同米白字都夠 4.5", () => {
    const [ink, cream] = [rgb(colors.ink), rgb(colors.cream)];
    expect(contrast(mix(ink, cream, MIN_INK_OPACITY / 100), cream)).toBeGreaterThanOrEqual(MIN_CONTRAST);
    expect(contrast(mix(cream, ink, MIN_CREAM_OPACITY / 100), ink)).toBeGreaterThanOrEqual(MIN_CONTRAST);
  });

  test("冇畫面用太淡嘅墨黑字", () => {
    expect(offenders(opacityBelow("ink", MIN_INK_OPACITY))).toEqual([]);
  });

  test("冇畫面用太淡嘅米白字", () => {
    expect(offenders(opacityBelow("cream", MIN_CREAM_OPACITY))).toEqual([]);
  });

  test("橙色同淺金色唔直接用嚟寫細字", () => {
    expect(offenders((t) => /text-tang(?!-ink)/.test(t))).toEqual([]);
    // 24px 或以上嘅大字標準係 3.0，ochre-deep 有 3.8，可以用
    expect(offenders((t) => /text-ochre-deep/.test(t) && !/text-(2xl|[3-6]xl|\[44px\])/.test(t))).toEqual([]);
  });
});
