export type SessionPayload = {
  unionId: string;
  /** 要同 users.sessionVersion 一樣先算有效 */
  sessionVersion: number;
};
