import { useServiceState } from "../services/service-hooks.ts"
import styles from "./UpdateNotice.module.css"
import { updateNoticeTestIds } from "./UpdateNoticeTestIds.ts"
import { appUpdate } from "./update-service.ts"

/** "A new version of Taxa is ready", once the server has turned this build away. */
export const UpdateNotice = () => {
  const needed = useServiceState(appUpdate, ({ needed }) => needed)
  if (!needed) return undefined
  return (
    <div className={styles.notice} role="alert" data-testid={updateNoticeTestIds.notice}>
      <span>A new version of Taxa is ready.</span>
      <button
        type="button"
        className={styles.update}
        onClick={appUpdate.update}
        data-testid={updateNoticeTestIds.update}
        data-track="UpdateNotice.update"
      >
        Update
      </button>
    </div>
  )
}
