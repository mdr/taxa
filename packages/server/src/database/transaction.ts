import type { Db } from "./database.ts"

/** What Postgres says when it ends a transaction so another can go on: a deadlock, or a clash between serializable ones. */
const TRY_AGAIN = new Set(["40P01", "40001"])

/** How often a transaction's tried before its failure's given up on. */
const ATTEMPTS = 4

const codeOf = (error: unknown): string | undefined => {
  // The driver's error, perhaps wrapped by Drizzle's.
  for (let at = error, depth = 0; at && depth < 4; at = (at as { cause?: unknown }).cause, depth++) {
    const { code } = at as { code?: unknown }
    if (typeof code === "string") return code
  }
  return undefined
}

const pause = (attempt: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, Math.random() * 20 * attempt))

/**
 * Runs work in a transaction, and runs it again, from the start, when
 * Postgres ends it to let another go on: two changes each holding a row the
 * other wants, say. Nothing of it was kept, so doing it again is safe.
 */
export const transaction = async <Result>(db: Db, work: (tx: Db) => Promise<Result>): Promise<Result> => {
  for (let attempt = 1; ; attempt++) {
    try {
      return await db.transaction((tx) => work(tx))
    } catch (error) {
      if (attempt >= ATTEMPTS || !TRY_AGAIN.has(codeOf(error) ?? "")) throw error
      await pause(attempt)
    }
  }
}
