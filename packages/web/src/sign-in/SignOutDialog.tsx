import { useEffect, useRef } from "react"
import { useServiceState } from "../services/service-hooks.ts"
import { appAnalytics } from "../telemetry/app-telemetry.ts"
import { trackUi, UiEvent } from "../telemetry/ui-tracking.ts"
import { appSignOut } from "./app-sign-out.ts"
import { OFFLINE_SIGN_OUT, type Unsent } from "./sign-out-service.ts"
import styles from "./SignOutDialog.module.css"
import { signOutDialogTestIds } from "./SignOutDialogTestIds.ts"

const changes = (count: Unsent): string =>
  count === "some" ? "Some changes may not have" : `${count} ${count === 1 ? "change hasn't" : "changes haven't"}`

/** Asks before signing out loses changes that haven't been sent, or says why it couldn't sign out. */
const Question = ({ asking, problem }: { asking: Unsent | undefined; problem: string | undefined }) => {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    dialog.current?.showModal()
    trackUi(appAnalytics, UiEvent.OPENED, "SignOutDialog.dialog")
  }, [])
  return (
    <dialog
      ref={dialog}
      className={styles.dialog}
      onClose={appSignOut.cancel}
      aria-labelledby="sign-out-heading"
      data-testid={signOutDialogTestIds.dialog}
      data-track="SignOutDialog.dialog"
    >
      <h2 id="sign-out-heading" className={styles.heading} data-testid={signOutDialogTestIds.heading}>
        {asking === undefined ? problem : `${changes(asking)} been sent. Sign out and lose them?`}
      </h2>
      {asking !== undefined && (
        <p className={styles.detail}>They're kept on this device, and nowhere else, until Taxa can send them.</p>
      )}
      <div className={styles.actions}>
        <button
          type="button"
          className={styles.cancel}
          onClick={() => dialog.current?.close()}
          autoFocus
          data-testid={signOutDialogTestIds.cancel}
          data-track="SignOutDialog.cancel"
        >
          {asking === undefined ? "OK" : "Keep them"}
        </button>
        {problem === OFFLINE_SIGN_OUT && (
          <button
            type="button"
            className={styles.confirm}
            onClick={() => void appSignOut.removeCopy()}
            data-testid={signOutDialogTestIds.removeCopy}
            data-track="SignOutDialog.removeCopy"
          >
            Remove the offline copy from this device
          </button>
        )}
        {asking !== undefined && (
          <button
            type="button"
            className={styles.confirm}
            onClick={() => void appSignOut.confirm()}
            data-testid={signOutDialogTestIds.confirm}
            data-track="SignOutDialog.confirm"
          >
            Sign out and lose them
          </button>
        )}
      </div>
    </dialog>
  )
}

export const SignOutDialog = () => {
  const asking = useServiceState(appSignOut, (state) => state.asking)
  const problem = useServiceState(appSignOut, (state) => state.problem)
  if (asking === undefined && problem === undefined) return undefined
  return <Question asking={asking} problem={problem} />
}
