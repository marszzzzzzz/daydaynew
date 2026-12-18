import { clearSessionCookie } from "./lib/cookies";
import { isDemoUnionId } from "./auth/session";
import { revokeSessions } from "./queries/users";
import { withDbRetry } from "./bootstrap";
import { createRouter, authedQuery, publicQuery } from "./middleware";
import type { PublicUser } from "@db/schema";

export const authRouter = createRouter({
  /** 目前登入用戶（唔會回傳 passwordHash 同 sessionVersion） */
  me: authedQuery.query(({ ctx }): PublicUser => {
    const { id, unionId, name, email, avatar, role, createdAt, updatedAt, lastSignInAt, onboardedAt } = ctx.user;
    return { id, unionId, name, email, avatar, role, createdAt, updatedAt, lastSignInAt, onboardedAt };
  }),
  /** 登出：清 cookie，同時令呢個戶口之前發出嘅登入全部失效（包括其他裝置） */
  logout: publicQuery.mutation(async ({ ctx }) => {
    clearSessionCookie(ctx);
    const { user } = ctx;
    // 示範戶口好多人共用，一個人登出唔應該踢走其他人
    if (user && !isDemoUnionId(user.unionId)) await withDbRetry(() => revokeSessions(user.id));
    return { success: true };
  }),
});
