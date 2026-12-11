const RELOADED_KEY = "page-reloaded";

type Options<T> = {
  storage: Pick<Storage, "getItem" | "setItem" | "removeItem">;
  reload: () => void;
  fallback: T;
};

/**
 * 分頁載入畫面檔案。部署新版之後，舊分頁要嘅檔案已經唔存在，所以失敗會自動重新載入一次；
 * 再失敗（例如斷網）就顯示 fallback，唔會無限重載。
 */
export async function loadPage<T>(load: () => Promise<T>, { storage, reload, fallback }: Options<T>): Promise<T> {
  try {
    const page = await load();
    storage.removeItem(RELOADED_KEY);
    return page;
  } catch (error) {
    console.error("畫面檔案載入失敗", error);
    if (storage.getItem(RELOADED_KEY)) return fallback;
    storage.setItem(RELOADED_KEY, "1");
    reload();
    // 頁面就快重新載入，唔好閃出 fallback
    return new Promise<T>(() => {});
  }
}
