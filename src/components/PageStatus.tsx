/** 轉頁時等緊畫面檔案 */
export function PageLoading() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-cream" role="status">
      <p className="font-mono text-[12px] uppercase tracking-[0.22em] text-ink/65">載入中…</p>
    </div>
  );
}

/** 畫面檔案載入唔到（通常係斷網） */
export function PageLoadFailed() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-6 bg-cream px-5 text-center text-ink" role="alert">
      <p className="text-[15px]">載入唔到呢一頁。請檢查網絡，再試一次。</p>
      <button
        onClick={() => window.location.reload()}
        className="border border-ink px-6 py-3 font-mono text-[12.5px] tracking-wide transition-colors hover:bg-ink hover:text-cream"
      >
        重新載入
      </button>
    </div>
  );
}
