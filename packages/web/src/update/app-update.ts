import { realClock } from "@taxa/shared/clock"
import { appDrafts } from "../local/app-drafts.ts"
import { appLogger } from "../telemetry/app-telemetry.ts"
import { UpdateService, type ReloadMemory } from "./update-service.ts"

const LAST_RELOAD = "taxa.lastUpdateReload"

/** For this tab: a reload keeps it, closing the tab forgets it. */
const sessionReloads: ReloadMemory = {
  last: () => {
    try {
      const stored = Number(sessionStorage.getItem(LAST_RELOAD))
      return stored > 0 ? stored : undefined
    } catch {
      return undefined
    }
  },
  note: (at) => {
    try {
      sessionStorage.setItem(LAST_RELOAD, String(at))
    } catch {
      // Not remembered; at worst, one more reload.
    }
  }
}

export const appUpdate = new UpdateService(
  () => globalThis.location.reload(),
  appDrafts,
  sessionReloads,
  () => realClock.now(),
  appLogger
)
