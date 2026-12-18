/**
 * 次數限制：時間窗內每個 key 最多試 limit 次。
 * 一定要喺驗證「之前」叫 tryAttempt：如果驗完先計，同時送出嘅請求會全部避過上限。
 * 只存喺記憶體，所以 Vercel 每個 instance 各自計。
 */
export interface AttemptLimiterOptions {
  limit: number;
  windowMs: number;
  /** 最多記幾多個 key；超過就丟最舊嗰個 */
  maxKeys: number;
  now?: () => number;
}

export interface AttemptLimiter {
  /** 計一次；未超過上限就回 true */
  tryAttempt: (key: string) => boolean;
  /** 退回一次（例如資料庫斷線，根本未驗到） */
  refund: (key: string) => void;
  /** 驗證成功，次數清零 */
  clear: (key: string) => void;
}

interface Entry {
  count: number;
  startedAt: number;
}

export function createAttemptLimiter({ limit, windowMs, maxKeys, now = Date.now }: AttemptLimiterOptions): AttemptLimiter {
  const entries = new Map<string, Entry>();

  const start = (key: string) => {
    // 先刪後加，令 Map 次序跟返開始時間，最舊嗰個一定排第一
    entries.delete(key);
    entries.set(key, { count: 1, startedAt: now() });
    if (entries.size <= maxKeys) return;
    const oldest = entries.keys().next().value;
    if (oldest !== undefined) entries.delete(oldest);
  };

  return {
    tryAttempt(key) {
      const entry = entries.get(key);
      if (!entry || now() - entry.startedAt >= windowMs) {
        start(key);
        return true;
      }
      if (entry.count >= limit) return false;
      entries.set(key, { ...entry, count: entry.count + 1 });
      return true;
    },
    refund(key) {
      const entry = entries.get(key);
      if (entry) entries.set(key, { ...entry, count: Math.max(0, entry.count - 1) });
    },
    clear(key) {
      entries.delete(key);
    },
  };
}
