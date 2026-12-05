import type { TaxaClient } from "@taxa/shared/api/taxa-client"
import type { Logger } from "@taxa/shared/telemetry/log"
import { StoreService } from "../store/store-service.ts"
import type { WebLogCode } from "../telemetry/codes.ts"

/** A store over the real API, as someone's page has it: their copy, and changes queued and sent through it. */
export const realStore = async (client: TaxaClient, logger: Logger<WebLogCode>): Promise<StoreService> => {
  const store = new StoreService(client, logger, undefined, undefined, "test", {
    set: () => undefined,
    clear: () => undefined
  })
  const [me, domains] = await Promise.all([client.me(), client.domains()])
  store.know({ actor: { user: { id: me.user.id, name: me.user.name } }, timeZone: me.user.timeZone }, domains)
  await store.pull()
  return store
}
