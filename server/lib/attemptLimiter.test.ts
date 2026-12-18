import { describe, expect, test } from "vitest";
import { createAttemptLimiter } from "./attemptLimiter";

const WINDOW_MS = 1000;

describe("createAttemptLimiter", () => {
  test("上限之內放行，之後拒絕", () => {
    const limiter = createAttemptLimiter({ limit: 3, windowMs: WINDOW_MS, maxKeys: 10, now: () => 0 });
    const results = Array.from({ length: 5 }, () => limiter.tryAttempt("a"));
    expect(results).toEqual([true, true, true, false, false]);
  });

  test("唔同 key 分開計", () => {
    const limiter = createAttemptLimiter({ limit: 1, windowMs: WINDOW_MS, maxKeys: 10, now: () => 0 });
    expect(limiter.tryAttempt("a")).toBe(true);
    expect(limiter.tryAttempt("b")).toBe(true);
    expect(limiter.tryAttempt("a")).toBe(false);
  });

  test("時間過咗就重新計", () => {
    let now = 0;
    const limiter = createAttemptLimiter({ limit: 1, windowMs: WINDOW_MS, maxKeys: 10, now: () => now });
    limiter.tryAttempt("a");
    expect(limiter.tryAttempt("a")).toBe(false);
    now = WINDOW_MS;
    expect(limiter.tryAttempt("a")).toBe(true);
  });

  test("鎖住期間再試唔會延長時間", () => {
    let now = 0;
    const limiter = createAttemptLimiter({ limit: 1, windowMs: WINDOW_MS, maxKeys: 10, now: () => now });
    limiter.tryAttempt("a");
    now = WINDOW_MS - 1;
    expect(limiter.tryAttempt("a")).toBe(false);
    now = WINDOW_MS;
    expect(limiter.tryAttempt("a")).toBe(true);
  });

  test("成功之後清零", () => {
    const limiter = createAttemptLimiter({ limit: 1, windowMs: WINDOW_MS, maxKeys: 10, now: () => 0 });
    limiter.tryAttempt("a");
    limiter.clear("a");
    expect(limiter.tryAttempt("a")).toBe(true);
  });

  test("退回一次之後可以再試", () => {
    const limiter = createAttemptLimiter({ limit: 1, windowMs: WINDOW_MS, maxKeys: 10, now: () => 0 });
    limiter.tryAttempt("a");
    limiter.refund("a");
    expect(limiter.tryAttempt("a")).toBe(true);
    expect(limiter.tryAttempt("a")).toBe(false);
  });

  test("記錄太多時只丟最舊嗰個，唔會一次過解鎖所有人", () => {
    const limiter = createAttemptLimiter({ limit: 1, windowMs: WINDOW_MS, maxKeys: 2, now: () => 0 });
    limiter.tryAttempt("old");
    limiter.tryAttempt("mid");
    limiter.tryAttempt("new");
    expect(limiter.tryAttempt("mid")).toBe(false);
    expect(limiter.tryAttempt("new")).toBe(false);
  });
});
