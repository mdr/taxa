import { cp, mkdtemp, readFile, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { migrate } from "drizzle-orm/pglite/migrator"
import { describe, expect, it } from "vite-plus/test"
import { MIGRATIONS_FOLDER } from "./database.ts"

const NUMBERING = "0020_event_comment_numbers"

/** The migrations before the one that numbers events and comments. */
const migrationsBefore = async (): Promise<string> => {
  const folder = await mkdtemp(join(tmpdir(), "taxa-migrations-"))
  await cp(MIGRATIONS_FOLDER, folder, { recursive: true })
  const journalPath = join(folder, "meta", "_journal.json")
  const journal = JSON.parse(await readFile(journalPath, "utf8")) as { entries: { tag: string }[] }
  journal.entries = journal.entries.filter(({ tag }) => tag < NUMBERING)
  await writeFile(journalPath, JSON.stringify(journal))
  return folder
}

const ID = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`

describe("numbering existing events and comments", () => {
  it("gives events numbers, and each task's comments theirs, in the order they were made", async () => {
    const client = await PGlite.create()
    await migrate(drizzle(client), { migrationsFolder: await migrationsBefore() })
    const at = (minute: number): string => `2026-01-05T09:${String(minute).padStart(2, "0")}:00Z`
    await client.exec(`
      INSERT INTO users (id, name, time_zone, created_at) VALUES ('${ID(1)}', 'Ann', 'UTC', '${at(0)}');
      INSERT INTO domains (id, name, prefix, created_by, created_at, updated_at, version)
        VALUES ('${ID(2)}', 'Home', 'H', '${ID(1)}', '${at(0)}', '${at(0)}', 1);
      INSERT INTO tasks (id, domain_id, title, notes, status, priority, created_at, updated_at, version)
        VALUES ('${ID(3)}', '${ID(2)}', 'One', '', 'OPEN', 'NORMAL', '${at(0)}', '${at(0)}', 1),
               ('${ID(4)}', '${ID(2)}', 'Two', '', 'OPEN', 'NORMAL', '${at(0)}', '${at(0)}', 1);
      INSERT INTO events (id, domain_id, title, notes, "when", first_day, last_day, firmness, user_id, created_at, updated_at, version)
        VALUES ('${ID(12)}', '${ID(2)}', 'Second', '', '{}', '2026-01-06', '2026-01-06', 'FIRM', '${ID(1)}', '${at(2)}', '${at(2)}', 1),
               ('${ID(11)}', '${ID(2)}', 'First', '', '{}', '2026-01-06', '2026-01-06', 'FIRM', '${ID(1)}', '${at(1)}', '${at(1)}', 1);
      INSERT INTO comments (id, task_id, user_id, body, created_at, version)
        VALUES ('${ID(23)}', '${ID(3)}', '${ID(1)}', 'one-b', '${at(3)}', 1),
               ('${ID(21)}', '${ID(3)}', '${ID(1)}', 'one-a', '${at(1)}', 1),
               ('${ID(24)}', '${ID(4)}', '${ID(1)}', 'two-a', '${at(2)}', 1);
    `)

    await migrate(drizzle(client), { migrationsFolder: MIGRATIONS_FOLDER })

    const events = await client.query<{ title: string; number: number }>(
      "SELECT title, number FROM events ORDER BY number"
    )
    expect(events.rows).toEqual([
      { title: "First", number: 1 },
      { title: "Second", number: 2 }
    ])
    const comments = await client.query<{ body: string; number: number }>(
      "SELECT body, number FROM comments ORDER BY body"
    )
    expect(comments.rows).toEqual([
      { body: "one-a", number: 1 },
      { body: "one-b", number: 2 },
      { body: "two-a", number: 1 }
    ])
    await client.exec(
      `INSERT INTO events (id, domain_id, title, notes, "when", first_day, last_day, firmness, user_id, created_at, updated_at, version)
       VALUES ('${ID(13)}', '${ID(2)}', 'Third', '', '{}', '2026-01-06', '2026-01-06', 'FIRM', '${ID(1)}', '${at(4)}', '${at(4)}', 1)`
    )
    expect((await client.query<{ number: number }>("SELECT number FROM events WHERE title = 'Third'")).rows).toEqual([
      { number: 3 }
    ])
  })
})
