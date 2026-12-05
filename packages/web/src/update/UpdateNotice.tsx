import { useServiceState } from "../services/service-hooks.ts"
import styles from "./UpdateNotice.module.css"
import { updateNoticeTestIds } from "./UpdateNoticeTestIds.ts"
import { appUpdate } from "./app-update.ts"

/** "A new version of Taxa is ready", when one is waiting for the person to finish writing. */
export const UpdateNotice = () => {
  const ready = useServiceState(appUpdate, ({ ready }) => ready)
  if (!ready) return undefined
  return (
    <div className={styles.notice} role="alert" data-testid={updateNoticeTestIds.notice}>
      <span>A new version of Taxa is ready.</span>
      <button
        type="button"
        className={styles.update}
        onClick={() => void appUpdate.update()}
        data-testid={updateNoticeTestIds.update}
        data-track="UpdateNotice.update"
      >
        Update
      </button>
    </div>
  )
}
