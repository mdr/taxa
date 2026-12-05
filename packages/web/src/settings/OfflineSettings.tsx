import { KindName } from "@taxa/shared/kinds/kind"
import { realClock } from "@taxa/shared/clock"
import { RefreshCw } from "lucide-react"
import { browserTimeZone } from "../dates/browser-time-zone.ts"
import { relativeTime } from "../dates/relative-time.ts"
import { useServiceState } from "../services/service-hooks.ts"
import { appStore } from "../store/app-store.ts"
import { appConnection } from "../store/connection.ts"
import styles from "./SettingsDialog.module.css"
import { settingsDialogTestIds } from "./SettingsDialogTestIds.ts"

const counted = (count: number, one: string): string => `${count} ${one}${count === 1 ? "" : "s"}`

/** What's kept on this device to read offline, when it last caught up, and a way to fetch it all again. */
export const OfflineSettings = () => {
  const records = useServiceState(appStore, ({ records }) => records)
  const caughtUpAt = useServiceState(appStore, ({ caughtUpAt }) => caughtUpAt)
  const reachable = useServiceState(appConnection, ({ reachable }) => reachable)
  const kept = records
    ? [
        counted(records[KindName.TASK].size, "task"),
        counted(records[KindName.EVENT].size, "event"),
        counted(records[KindName.COMMENT].size, "comment")
      ].join(", ")
    : "nothing yet"
  return (
    <section className={styles.section} aria-labelledby="settings-offline">
      <h3 id="settings-offline" className={styles.sectionHeading}>
        Offline
      </h3>
      <div className={styles.account}>
        <span data-testid={settingsDialogTestIds.offlineKept}>
          Kept on this device to read offline: {kept}.
          <span className={styles.settingNote}>
            {caughtUpAt === undefined
              ? "Not caught up with the server yet."
              : `Caught up ${relativeTime(caughtUpAt, realClock.now(), browserTimeZone())}.`}
          </span>
        </span>
        <button
          type="button"
          className={styles.signOut}
          disabled={!reachable}
          onClick={() => void appStore.copyAgain()}
          data-testid={settingsDialogTestIds.fetchAgain}
          data-track="SettingsDialog.fetchAgain"
        >
          <RefreshCw size={15} aria-hidden />
          Fetch it all again
        </button>
      </div>
    </section>
  )
}
