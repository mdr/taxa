import { useEffect } from "react"
import { CHANGES_STREAM_PATH } from "@taxa/shared/api/changes"
import { queryClient } from "../app/query-client.ts"
import { realScheduler } from "../services/scheduler.ts"
import { appLogger } from "../telemetry/app-telemetry.ts"
import { apiBase } from "./api-base.ts"
import { queryKeys } from "./query-keys.ts"
import { LiveChanges } from "./live-changes.ts"

/** Which build the server runs changes only when it restarts, and it's asked for then. */
const [HEALTH] = queryKeys.health

/** While signed in, the page shows changes others make as they make them. */
export const useLiveChanges = (signedIn: boolean): void =>
  useEffect(() => {
    if (!signedIn) return undefined
    const live = new LiveChanges({
      connect: () => new EventSource(`${apiBase()}${CHANGES_STREAM_PATH}`, { withCredentials: true }),
      refresh: () => void queryClient.invalidateQueries({ predicate: ({ queryKey }) => queryKey[0] !== HEALTH }),
      scheduler: realScheduler,
      logger: appLogger
    })
    return live.stop
  }, [signedIn])
