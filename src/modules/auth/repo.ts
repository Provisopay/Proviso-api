import { and, eq, gt, isNull } from "drizzle-orm";
import type { Db } from "../../db/client.ts";
import type { AuthChallenge, MemoryData, Session, User } from "../../db/memory.ts";
import { authChallenges, sessions, users } from "../../db/schema/index.ts";

// Database queries for auth. Task: A-03. Other modules must not import this file.
// Two versions with one interface: memory for tests and the mock server, Drizzle for
// a real database.

export interface AuthRepo {
  findUserByAddress(address: string): Promise<User | undefined>;
  findUserById(id: string): Promise<User | undefined>;
  createUser(user: User): Promise<User>;
  insertChallenge(challenge: AuthChallenge): Promise<void>;
  /**
   * Marks a challenge used and returns it, or undefined when it does not exist, was
   * already used, or has expired. One database statement, so two callers racing for the
   * same challenge cannot both win.
   */
  consumeChallenge(nonceHash: string, now: Date): Promise<AuthChallenge | undefined>;
  insertSession(session: Session): Promise<void>;
  findSession(tokenHash: string): Promise<(Session & { user: User }) | undefined>;
  deleteSession(tokenHash: string): Promise<void>;
  deleteSessionsForUser(userId: string): Promise<void>;
  deleteExpired(now: Date): Promise<void>;
}

export function memoryAuthRepo(data: MemoryData): AuthRepo {
  return {
    async findUserByAddress(address) {
      return data.users.first((u) => u.address === address);
    },
    async findUserById(id) {
      return data.users.get(id);
    },
    async createUser(user) {
      return data.users.insert(user);
    },
    async insertChallenge(challenge) {
      data.authChallenges.insert(challenge);
    },
    async consumeChallenge(nonceHash, now) {
      const found = data.authChallenges.get(nonceHash);
      if (
        found === undefined ||
        found.usedAt !== null ||
        found.expiresAt.getTime() <= now.getTime()
      ) {
        return undefined;
      }
      const used = { ...found, usedAt: now };
      data.authChallenges.put(used);
      return used;
    },
    async insertSession(session) {
      data.sessions.insert(session);
    },
    async findSession(tokenHash) {
      const session = data.sessions.get(tokenHash);
      if (session === undefined) return undefined;
      const user = data.users.get(session.userId);
      return user === undefined ? undefined : { ...session, user };
    },
    async deleteSession(tokenHash) {
      data.sessions.delete(tokenHash);
    },
    async deleteSessionsForUser(userId) {
      for (const s of data.sessions.find((s) => s.userId === userId))
        data.sessions.delete(s.tokenHash);
    },
    async deleteExpired(now) {
      for (const s of data.sessions.find((s) => s.expiresAt.getTime() <= now.getTime())) {
        data.sessions.delete(s.tokenHash);
      }
      for (const c of data.authChallenges.find((c) => c.expiresAt.getTime() <= now.getTime())) {
        data.authChallenges.delete(c.nonceHash);
      }
    },
  };
}

export function drizzleAuthRepo(db: Db): AuthRepo {
  return {
    async findUserByAddress(address) {
      return (await db.select().from(users).where(eq(users.address, address)).limit(1))[0];
    },
    async findUserById(id) {
      return (await db.select().from(users).where(eq(users.id, id)).limit(1))[0];
    },
    async createUser(user) {
      const [row] = await db.insert(users).values(user).returning();
      if (row === undefined) throw new Error("insert returned no row");
      return row;
    },
    async insertChallenge(challenge) {
      await db.insert(authChallenges).values(challenge);
    },
    async consumeChallenge(nonceHash, now) {
      const [row] = await db
        .update(authChallenges)
        .set({ usedAt: now })
        .where(
          and(
            eq(authChallenges.nonceHash, nonceHash),
            isNull(authChallenges.usedAt),
            gt(authChallenges.expiresAt, now),
          ),
        )
        .returning();
      return row;
    },
    async insertSession(session) {
      await db.insert(sessions).values(session);
    },
    async findSession(tokenHash) {
      const [row] = await db
        .select({ session: sessions, user: users })
        .from(sessions)
        .innerJoin(users, eq(users.id, sessions.userId))
        .where(eq(sessions.tokenHash, tokenHash))
        .limit(1);
      return row === undefined ? undefined : { ...row.session, user: row.user };
    },
    async deleteSession(tokenHash) {
      await db.delete(sessions).where(eq(sessions.tokenHash, tokenHash));
    },
    async deleteSessionsForUser(userId) {
      await db.delete(sessions).where(eq(sessions.userId, userId));
    },
    async deleteExpired(now) {
      const { lte } = await import("drizzle-orm");
      await db.delete(sessions).where(lte(sessions.expiresAt, now));
      await db.delete(authChallenges).where(lte(authChallenges.expiresAt, now));
    },
  };
}
