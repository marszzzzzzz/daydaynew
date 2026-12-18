import { eq, sql } from "drizzle-orm";
import * as schema from "@db/schema";
import { getDb } from "./connection";

export async function findUserByUnionId(unionId: string) {
  const rows = await getDb().select().from(schema.users).where(eq(schema.users.unionId, unionId)).limit(1);
  return rows.at(0);
}

const nextSessionVersion = sql`${schema.users.sessionVersion} + 1`;

/** 令呢個戶口所有裝置嘅登入即刻失效 */
export async function revokeSessions(userId: number): Promise<void> {
  await getDb().update(schema.users).set({ sessionVersion: nextSessionVersion }).where(eq(schema.users.id, userId));
}

/** 換密碼，同時令所有舊登入失效；回傳新嘅登入版本 */
export async function replacePassword(userId: number, passwordHash: string): Promise<number> {
  const [row] = await getDb()
    .update(schema.users)
    .set({ passwordHash, sessionVersion: nextSessionVersion })
    .where(eq(schema.users.id, userId))
    .returning({ sessionVersion: schema.users.sessionVersion });
  if (!row) throw new Error(`replacePassword: user ${userId} not found`);
  return row.sessionVersion;
}
