import { execFile } from "node:child_process"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { promisify } from "node:util"
import pg from "pg"
import { taskId, type TaskId } from "@taxa/shared/ids"
import { CHANGE_LOG_LOCK } from "../changes/change-log.ts"
import { connectPostgres } from "../database/postgres-database.ts"
import type { Database } from "../database/database.ts"

const run = promisify(execFile)

/**
 * A real Postgres for specs about changes made at the same moment: PGlite
 * has one connection, so its transactions can't overlap. Needs `initdb` and
 * `pg_ctl`, which the dev shells have. Reached by a socket in its own
 * folder, so it takes no port.
 */
export class PostgresCluster {
  readonly #folder: string
  #databases = 0

  private constructor(folder: string) {
    this.#folder = folder
  }

  static async start(): Promise<PostgresCluster> {
    const folder = await mkdtemp(join(tmpdir(), "taxa-pg-"))
    const data = join(folder, "data")
    await run("initdb", ["-D", data, "-U", "taxa", "--auth=trust", "--encoding=UTF8", "--no-locale", "--no-sync"])
    const options = `-k ${folder} -p 5432 -c listen_addresses='' -c fsync=off`
    await run("pg_ctl", ["-D", data, "-l", join(folder, "log"), "-o", options, "-w", "start"])
    return new PostgresCluster(folder)
  }

  #url(database: string): string {
    return `socket:${this.#folder}?db=${database}&user=taxa&port=5432`
  }

  async #connect(database: string): Promise<pg.Client> {
    const client = new pg.Client({ connectionString: this.#url(database) })
    await client.connect()
    return client
  }

  /** A fresh database with the schema in place, and ways to hold up the changes made in it. */
  async database(): Promise<{
    database: Database
    hold: () => Promise<HeldChanges>
    pauseDeleting: (id: TaskId) => Promise<HeldChanges>
  }> {
    const name = `test_${++this.#databases}`
    const admin = await this.#connect("postgres")
    await admin.query(`create database ${name}`)
    await admin.end()
    const database = await connectPostgres(this.#url(name))
    return {
      database,
      hold: async () => HeldChanges.start(await this.#connect(name), CHANGE_LOG_LOCK),
      pauseDeleting: async (id) => {
        const client = await this.#connect(name)
        await client.query(`create function paused_deleting() returns trigger language plpgsql as $$
          begin perform pg_advisory_xact_lock(${PAUSE_LOCK}); return new; end $$`)
        await client.query(`create trigger paused_deleting before update on tasks for each row
          when (old.id = '${taskId(id)}' and old.deleted_at is null and new.deleted_at is not null)
          execute function paused_deleting()`)
        return HeldChanges.start(client, PAUSE_LOCK)
      }
    }
  }

  async stop(): Promise<void> {
    await run("pg_ctl", ["-D", join(this.#folder, "data"), "-m", "immediate", "-w", "stop"])
    await rm(this.#folder, { recursive: true })
  }
}

/** A lock no change takes, which a test holds to pause one partway. */
const PAUSE_LOCK = 7_340_299

/**
 * Changes held partway while a lock's held here: every change just before
 * it commits, with all it's locked, by holding the lock it takes last; or
 * one paused by a trigger that waits for a lock of its own.
 */
export class HeldChanges {
  readonly #client: pg.Client

  private constructor(client: pg.Client) {
    this.#client = client
  }

  static async start(client: pg.Client, lock: number): Promise<HeldChanges> {
    await client.query("select pg_advisory_lock($1)", [lock])
    return new HeldChanges(client)
  }

  /** How many changes are waiting, for this or for each other. */
  async waiting(): Promise<number> {
    const { rows } = await this.#client.query<{ waiting: number }>(
      `select count(*)::int as waiting from pg_stat_activity
       where datname = current_database() and wait_event_type = 'Lock'`
    )
    return rows[0]?.waiting ?? 0
  }

  async release(): Promise<void> {
    await this.#client.end()
  }
}
