import type { z } from "zod"
import type { Instant, Version } from "@taxa/shared/units"
import type { EntityId } from "../activity/entity-id.ts"
import type { Caller } from "../auth/caller.ts"
import { ifMatchVersion } from "../http/if-match.ts"
import type { ChangeHeadersSchema } from "../http/openapi.ts"
import { applyOp, type Core } from "./apply-op.ts"
import type { ServerKind } from "./server-kind.ts"

/** What a request says beside its body. */
export interface Asking {
  /** Refused unless the record is at this version. */
  ifMatch?: Version | undefined
  /** Its Idempotency-Key: asked again with the same one, nothing happens twice. */
  key?: string | undefined
}

/** What a change's headers say: the version it expects, and the key that makes retrying it safe. */
export const askingOf = (headers: z.infer<typeof ChangeHeadersSchema>): Asking => ({
  ifMatch: ifMatchVersion(headers["if-match"]),
  key: headers["idempotency-key"]
})

/** One operation on a record, named by id or however its kind names it; the record as it is afterwards. */
export const opDoor = async <State extends object, Shown, Id extends EntityId>(
  core: Core,
  caller: Caller,
  serverKind: ServerKind<State, Shown, Id>,
  type: string,
  record: string,
  request: unknown,
  now: Instant,
  { ifMatch, key }: Asking = {}
): Promise<Shown> =>
  (await applyOp(core, caller, serverKind, { id: key, type, record, request, ifMatch, seen: undefined }, now)).record
