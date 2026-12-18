import { z } from "zod";
import { TRPCError } from "@trpc/server";
import { and, eq, isNull } from "drizzle-orm";
import { users, tenants } from "@db/schema";
import { createRouter, publicQuery, adminQuery, authedQuery } from "./middleware";
import { getDb } from "./queries/connection";
import { setSessionCookie } from "./lib/cookies";
import { signSessionToken } from "./auth/session";
import type { SessionPayload } from "./auth/types";
import { createAttemptLimiter } from "./lib/attemptLimiter";
import { replacePassword } from "./queries/users";
import { withDbRetry } from "./bootstrap";
import { hashPassword, verifyPassword } from "./password";
import { DEMO_OWNER, DEMO_TENANT, DEMO_TENANT_LINK_NAME, ensureDemoAccounts, findRealOwner } from "../db/seed-lib";
import { env } from "./lib/env";
import { PASSWORD_MAX, PASSWORD_MIN } from "@contracts/onboarding";

/** 登入失敗限制：同一 IP + 用戶名 15 分鐘內錯 8 次就暫時鎖住 */
const passwordAttempts = createAttemptLimiter({ limit: 8, windowMs: 15 * 60 * 1000, maxKeys: 10_000 });

function clientIp(req: Request) {
  return req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || "local";
}

/** 驗密碼一定要經呢度：先計次數再驗，啱咗就清零 */
async function withAttemptLimit<T>(key: string, verify: () => Promise<T>): Promise<T> {
  if (!passwordAttempts.tryAttempt(key)) {
    throw new TRPCError({ code: "TOO_MANY_REQUESTS", message: "登入失敗次數太多，請 15 分鐘後再試" });
  }
  try {
    const result = await verify();
    passwordAttempts.clear(key);
    return result;
  } catch (e) {
    // 資料庫斷線唔係估錯密碼，唔好累人被鎖
    if (!(e instanceof TRPCError) || e.code === "INTERNAL_SERVER_ERROR") passwordAttempts.refund(key);
    throw e;
  }
}

/** 發出登入 cookie */
async function startSession(ctx: { req: Request; resHeaders: Headers }, { unionId, sessionVersion }: SessionPayload): Promise<void> {
  setSessionCookie(ctx, await signSessionToken({ unionId, sessionVersion }));
}

const usernameSchema = z
  .string()
  .min(3, "用戶名最少 3 個字符")
  .max(32, "用戶名最長 32 個字符")
  .regex(/^[\p{L}\p{N}_.-]+$/u, "用戶名只可以用中英文、數字、_ . -");
const passwordSchema = z
  .string()
  .min(PASSWORD_MIN, `密碼最少 ${PASSWORD_MIN} 個字符`)
  .max(PASSWORD_MAX, `密碼最長 ${PASSWORD_MAX} 個字符`);

function toUnionId(username: string) {
  return `local:${username.toLowerCase()}`;
}

export const accountRouter = createRouter({
  /** 公開設定：登入頁用嚟決定顯唔顯示 Demo 按鈕 */
  config: publicQuery.query(async () => {
    const hasOwner = await withDbRetry(async () => Boolean(await findRealOwner(getDb()))).catch(() => true);
    return { demoMode: env.demoMode, hasOwner };
  }),

  /** 自助註冊：一律係租客（唯讀）。店主戶口只可以由 OWNER_USERNAME 環境變數或 npm run owner:create 建立 */
  register: publicQuery
    .input(
      z.object({
        username: usernameSchema,
        password: passwordSchema,
        name: z.string().min(1, "請輸入顯示名稱").max(50, "名稱最長 50 字"),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const unionId = toUnionId(input.username);

      if (unionId.startsWith("local:demo-")) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "用戶名唔可以用 demo- 開頭" });
      }

      const user = await withDbRetry(async () => {
        const db = getDb();
        const existing = await db.select({ id: users.id }).from(users).where(eq(users.unionId, unionId)).limit(1);
        if (existing.length > 0) {
          throw new TRPCError({ code: "CONFLICT", message: "呢個用戶名已被註冊" });
        }
        const passwordHash = await hashPassword(input.password);
        const [row] = await db
          .insert(users)
          .values({ unionId, name: input.name.trim(), passwordHash, role: "user", lastSignInAt: new Date() })
          .onConflictDoNothing({ target: users.unionId })
          .returning();
        // 同一刻有人用同名註冊咗：唔可以發對方戶口嘅登入
        if (!row) throw new TRPCError({ code: "CONFLICT", message: "呢個用戶名已被註冊" });
        return row;
      });
      await startSession(ctx, user);

      return { ok: true, role: "user" as const };
    }),

  /** 用戶名 + 密碼登入 */
  login: publicQuery
    .input(z.object({ username: z.string().min(1, "請輸入用戶名"), password: z.string().min(1, "請輸入密碼") }))
    .mutation(async ({ ctx, input }) => {
      const unionId = toUnionId(input.username.trim());
      if (!env.demoMode && unionId.startsWith("local:demo-")) {
        throw new TRPCError({ code: "UNAUTHORIZED", message: "用戶名或密碼錯誤" });
      }

      const user = await withAttemptLimit(`${clientIp(ctx.req)}|${unionId}`, () =>
        withDbRetry(async () => {
          const db = getDb();
          const rows = await db.select().from(users).where(eq(users.unionId, unionId)).limit(1);
          const u = rows[0];
          if (!u?.passwordHash || !(await verifyPassword(input.password, u.passwordHash))) {
            throw new TRPCError({ code: "UNAUTHORIZED", message: "用戶名或密碼錯誤" });
          }
          await db.update(users).set({ lastSignInAt: new Date() }).where(eq(users.id, u.id));
          return u;
        }),
      );
      await startSession(ctx, user);

      return { ok: true, role: user.role };
    }),

  /** Demo 試用登入：只限 DEMO_MODE=true；正式環境一律拒絕 */
  demoLogin: publicQuery
    .input(z.object({ kind: z.enum(["owner", "tenant"]) }))
    .mutation(async ({ ctx, input }) => {
      if (!env.demoMode) {
        throw new TRPCError({ code: "FORBIDDEN", message: "示範模式已關閉" });
      }
      const acc = input.kind === "owner" ? DEMO_OWNER : DEMO_TENANT;
      const unionId = toUnionId(acc.username);

      const user = await withDbRetry(async () => {
        const db = getDb();
        await ensureDemoAccounts(db);
        const rows = await db.select().from(users).where(eq(users.unionId, unionId)).limit(1);
        const u = rows[0];
        if (!u) {
          throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Demo 戶口建立失敗，請稍後再試" });
        }
        // 租戶 Demo：確保有連結嘅租戶檔案，冇就即場連
        if (input.kind === "tenant") {
          const [profile] = await db.select().from(tenants).where(eq(tenants.name, DEMO_TENANT_LINK_NAME)).limit(1);
          if (profile && profile.userId !== u.id) {
            await db.update(tenants).set({ userId: u.id }).where(eq(tenants.id, profile.id));
          }
        }
        await db.update(users).set({ lastSignInAt: new Date() }).where(eq(users.id, u.id));
        return u;
      });

      await startSession(ctx, user);

      return { ok: true, role: user.role };
    }),

  /** 店主直接開店員／租客戶口（v2 三級角色：admin 店主 / staff 店員 / user 租客） */
  createAccount: adminQuery
    .input(
      z.object({
        username: usernameSchema,
        password: passwordSchema,
        name: z.string().min(1, "請輸入顯示名稱").max(50),
        role: z.enum(["staff", "user"], { message: "角色只可以係店員（staff）或租客（user）" }),
      }),
    )
    .mutation(async ({ input }) => {
      const unionId = toUnionId(input.username);
      if (unionId.startsWith("local:demo-")) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "用戶名唔可以用 demo- 開頭" });
      }
      return withDbRetry(async () => {
        const db = getDb();
        const [dup] = await db.select({ id: users.id }).from(users).where(eq(users.unionId, unionId)).limit(1);
        if (dup) {
          throw new TRPCError({ code: "CONFLICT", message: "呢個用戶名已被註冊" });
        }
        const passwordHash = await hashPassword(input.password);
        const [row] = await db
          .insert(users)
          .values({ unionId, name: input.name, passwordHash, role: input.role, lastSignInAt: new Date() })
          .returning({ id: users.id });
        return { ok: true as const, id: row.id, role: input.role };
      });
    }),

  /** 店主重設店員／租客密碼（冇 email，所以由店主代為重設）；對方所有裝置即刻登出 */
  resetPassword: adminQuery
    .input(z.object({ userId: z.number(), password: passwordSchema }))
    .mutation(async ({ input }) => {
      return withDbRetry(async () => {
        const db = getDb();
        const [u] = await db.select().from(users).where(eq(users.id, input.userId)).limit(1);
        if (!u) throw new TRPCError({ code: "NOT_FOUND", message: "搵唔到呢個戶口" });
        if (u.role === "admin") {
          throw new TRPCError({ code: "BAD_REQUEST", message: "店主密碼請用 npm run owner:create 重設" });
        }
        await replacePassword(u.id, await hashPassword(input.password));
        return { ok: true as const };
      });
    }),

  /** 自己改密碼（租戶第一次登入引導會用）；其他裝置會登出，呢部機保持登入。demo 戶口唔准改 */
  changePassword: authedQuery
    .input(z.object({ currentPassword: z.string().min(1, "請輸入舊密碼").max(PASSWORD_MAX), newPassword: passwordSchema }))
    .mutation(async ({ ctx, input }) => {
      if (ctx.user.unionId.startsWith("local:demo-")) {
        throw new TRPCError({ code: "FORBIDDEN", message: "示範戶口唔可以改密碼" });
      }
      if (input.newPassword === input.currentPassword) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "新密碼要同舊密碼唔一樣" });
      }
      const sessionVersion = await withAttemptLimit(`pw:${ctx.user.id}`, () =>
        withDbRetry(async () => {
          const [u] = await getDb().select().from(users).where(eq(users.id, ctx.user.id)).limit(1);
          if (!u?.passwordHash || !(await verifyPassword(input.currentPassword, u.passwordHash))) {
            throw new TRPCError({ code: "BAD_REQUEST", message: "舊密碼唔啱，請再試（即係店主俾你嘅密碼）" });
          }
          return replacePassword(u.id, await hashPassword(input.newPassword));
        }),
      );
      await startSession(ctx, { unionId: ctx.user.unionId, sessionVersion });
      return { ok: true as const };
    }),

  /** 完成第一次登入引導（只記第一次完成時間；重睇教學唔會改） */
  completeOnboarding: authedQuery.mutation(async ({ ctx }) => {
    return withDbRetry(async () => {
      await getDb()
        .update(users)
        .set({ onboardedAt: new Date() })
        .where(and(eq(users.id, ctx.user.id), isNull(users.onboardedAt)));
      return { ok: true as const };
    });
  }),

  /** 店主改變現有戶口角色（user ↔ staff；admin 唔准改，店主得一個） */
  setUserRole: adminQuery
    .input(z.object({ userId: z.number(), role: z.enum(["staff", "user"]) }))
    .mutation(async ({ input }) => {
      return withDbRetry(async () => {
        const db = getDb();
        const [u] = await db.select().from(users).where(eq(users.id, input.userId)).limit(1);
        if (!u) throw new TRPCError({ code: "NOT_FOUND", message: "搵唔到呢個戶口" });
        if (u.role === "admin") {
          throw new TRPCError({ code: "BAD_REQUEST", message: "店主戶口唔可以改角色" });
        }
        await db.update(users).set({ role: input.role, updatedAt: new Date() }).where(eq(users.id, input.userId));
        return { ok: true as const };
      });
    }),
});
