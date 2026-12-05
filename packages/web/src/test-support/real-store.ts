import type { TaxaClient } from "@taxa/shared/api/taxa-client"
import type { StoreApi } from "../store/store-service.ts"
import { realClock, type Clock } from "@taxa/shared/clock"
import type { Logger } from "@taxa/shared/telemetry/log"
import { StoreService } from "../store/store-service.ts"
import type { WebLogCode } from "../telemetry/codes.ts"
import { MemoryReplicaStorage } from "./memory-replica-storage.ts"

/** A store over the real API, as someone's page has it: their copy, and changes queued and sent through it. */
export const realStore = async (
  client: TaxaClient,
  logger: Logger<WebLogCode>,
  /** The network between, when not the client's own. */
  api: StoreApi = client,
  /** The server's, so what's made here is made when the server thinks it is. */
  clock: Clock = realClock
): Promise<StoreService> => {
  const storage = new MemoryReplicaStorage()
  const store = new StoreService(
    api,
    logger,
    // Kept on the device, as the page keeps it.
    () => Promise.resolve(storage),
    undefined,
    "test",
    { set: () => undefined, clear: () => undefined },
    clock
  )
  const [me, domains] = await Promise.all([client.me(), client.domains()])
  store.know({ actor: { user: { id: me.user.id, name: me.user.name } }, timeZone: me.user.timeZone }, domains)
  await store.pull()
  return store
}
