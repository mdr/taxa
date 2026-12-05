import type { TaxaClient } from "@taxa/shared/api/taxa-client"
import { realClock } from "@taxa/shared/clock"
import { uuidv7 } from "@taxa/shared/ids"
import { KindName } from "@taxa/shared/kinds/kind"
import { SessionOp } from "@taxa/shared/sessions/kind/session-kind"
import type { StoreService } from "../store/store-service.ts"

/** What the session services ask of the API. */
export type SessionApi = Pick<TaxaClient, "createSession" | "updateSession">

/**
 * Sessions through the store: started, moved on and ended at once, with the
 * tasks they move, kept on the device and sent when the server can be reached.
 */
export const storeSessions = (store: Pick<StoreService, "change">): SessionApi => ({
  createSession: async (request) =>
    (await store.change(KindName.SESSION, SessionOp.CREATE, request.id ?? uuidv7(realClock.now()), request)).value,
  updateSession: async (id, request) => (await store.change(KindName.SESSION, SessionOp.UPDATE, id, request)).value
})
