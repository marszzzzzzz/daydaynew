import { describe, expect, test, vi } from "vitest";
import { loadPage } from "./loadPage";

const fakeStorage = (initial: Record<string, string> = {}) => {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  };
};
const page = { default: () => null };
const fallback = { default: () => null };

describe("loadPage", () => {
  test("正常載入就直接用", async () => {
    const reload = vi.fn();
    await expect(loadPage(async () => page, { storage: fakeStorage(), reload, fallback })).resolves.toBe(page);
    expect(reload).not.toHaveBeenCalled();
  });

  test("部署新版後舊檔案唔見咗：自動重新載入一次", async () => {
    const reload = vi.fn();
    void loadPage(() => Promise.reject(new Error("chunk 404")), { storage: fakeStorage(), reload, fallback });
    await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
  });

  test("重新載入過都仲係失敗：顯示提示，唔會無限重載", async () => {
    const reload = vi.fn();
    const storage = fakeStorage({ "page-reloaded": "1" });
    await expect(loadPage(() => Promise.reject(new Error("offline")), { storage, reload, fallback })).resolves.toBe(fallback);
    expect(reload).not.toHaveBeenCalled();
  });

  test("載入成功就清返記號，下次部署仲可以自動重載", async () => {
    const storage = fakeStorage({ "page-reloaded": "1" });
    await loadPage(async () => page, { storage, reload: vi.fn(), fallback });
    expect(storage.getItem("page-reloaded")).toBeNull();
  });
});
