import { useServiceState } from "../services/service-hooks.ts"
import { appConnection } from "../store/connection.ts"
import styles from "./OfflineNotice.module.css"
import { offlineNoticeTestIds } from "./OfflineNoticeTestIds.ts"

/** Says, while the server can't be reached, that what's shown is what was last kept, and changes won't save. */
export const OfflineNotice = () => {
  const reachable = useServiceState(appConnection, ({ reachable }) => reachable)
  if (reachable) return undefined
  return (
    <p className={styles.notice} role="status" data-testid={offlineNoticeTestIds.notice}>
      Offline: this is what was last kept on this device. Changes won't save until Taxa can reach the server.
    </p>
  )
}
