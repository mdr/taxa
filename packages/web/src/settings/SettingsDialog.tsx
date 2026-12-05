import { LogOut, Monitor, Moon, Sun, X } from "lucide-react"
import { useEffect, useRef, type ReactNode } from "react"
import styles from "./SettingsDialog.module.css"
import { settingsDialogTestIds } from "./SettingsDialogTestIds.ts"
import { chooseTheme, Theme, useTheme } from "./theme.ts"
import { appSignOut } from "../sign-in/app-sign-out.ts"
import { useShortcutActions, useSingleKeys } from "../shortcuts/shortcut-service.ts"
import { useMe } from "../tasks/task-queries.ts"
import { appAnalytics } from "../telemetry/app-telemetry.ts"
import { ANALYTICS_CODES } from "../telemetry/codes.ts"
import { trackUi, UiEvent } from "../telemetry/ui-tracking.ts"
import { OfflineSettings } from "./OfflineSettings.tsx"

const MAC = navigator.userAgent.includes("Mac")

const THEMES: { theme: Theme; label: string; icon: ReactNode }[] = [
  { theme: Theme.SYSTEM, label: "System", icon: <Monitor size={15} aria-hidden /> },
  { theme: Theme.LIGHT, label: "Light", icon: <Sun size={15} aria-hidden /> },
  { theme: Theme.DARK, label: "Dark", icon: <Moon size={15} aria-hidden /> }
]

/** Light, dark or as the system has it, chosen for this browser. */
const Appearance = () => {
  const theme = useTheme()
  return (
    <fieldset className={styles.section}>
      <legend className={styles.sectionHeading}>Appearance</legend>
      <div className={styles.themes} role="radiogroup" aria-label="Theme">
        {THEMES.map(({ theme: choice, label, icon }) => (
          <label key={choice} className={styles.theme}>
            <input
              type="radio"
              name="theme"
              value={choice}
              checked={theme === choice}
              onChange={() => {
                chooseTheme(choice)
                appAnalytics.track(ANALYTICS_CODES.settings.themeChosen, `chose the ${choice} theme`, { theme: choice })
              }}
              data-testid={settingsDialogTestIds.theme}
              data-track="SettingsDialog.theme"
            />
            {icon}
            {label}
          </label>
        ))}
      </div>
      <p className={styles.note}>
        {theme === Theme.SYSTEM ? "Light or dark as your device is set, changing when it does." : "On this device."}
      </p>
    </fieldset>
  )
}

/** Who's signed in, and signing out: not in development, where no one signs in. */
const Account = () => {
  const me = useMe()
  if (!me.data?.signedIn) return undefined
  return (
    <section className={styles.section} aria-labelledby="settings-account">
      <h3 id="settings-account" className={styles.sectionHeading}>
        Account
      </h3>
      <div className={styles.account}>
        <span data-testid={settingsDialogTestIds.signedInAs}>Signed in as {me.data.user.name}</span>
        <button
          type="button"
          className={styles.signOut}
          onClick={() => void appSignOut.ask()}
          data-testid={settingsDialogTestIds.signOut}
          data-track="SettingsDialog.signOut"
        >
          <LogOut size={15} aria-hidden />
          Sign out
        </button>
      </div>
    </section>
  )
}

/** Each person's choices: how Taxa looks, its keys, and their account. */
export const SettingsDialog = () => {
  const { closeSettings, setSingleKeys } = useShortcutActions()
  const singleKeys = useSingleKeys()
  const dialog = useRef<HTMLDialogElement>(null)
  // Not closed on unmount: closing fires onClose, which in development's double effects shuts it at once.
  useEffect(() => {
    dialog.current?.showModal()
    trackUi(appAnalytics, UiEvent.OPENED, "SettingsDialog.dialog")
  }, [])
  return (
    <dialog
      ref={dialog}
      className={styles.dialog}
      onClose={closeSettings}
      aria-labelledby="settings-heading"
      data-testid={settingsDialogTestIds.dialog}
      data-track="SettingsDialog.dialog"
    >
      <div className={styles.header}>
        <h2 id="settings-heading" className={styles.heading}>
          Settings
        </h2>
        <button
          type="button"
          className={styles.close}
          onClick={() => dialog.current?.close()}
          aria-label="Close"
          data-testid={settingsDialogTestIds.close}
          data-track="SettingsDialog.close"
        >
          <X size={16} aria-hidden />
        </button>
      </div>
      <Appearance />
      <section className={styles.section} aria-labelledby="settings-keyboard">
        <h3 id="settings-keyboard" className={styles.sectionHeading}>
          Keyboard
        </h3>
        <label className={styles.setting}>
          <input
            type="checkbox"
            checked={singleKeys}
            onChange={(event) => setSingleKeys(event.target.checked)}
            data-testid={settingsDialogTestIds.singleKeys}
            data-track="SettingsDialog.singleKeys"
          />
          <span>
            Single-key shortcuts
            <span className={styles.settingNote}>
              Keys without {MAC ? "⌘" : "Ctrl"}, like C and G. Turn them off if they get in the way of a screen reader's
              keys.
            </span>
          </span>
        </label>
      </section>
      <OfflineSettings />
      <Account />
    </dialog>
  )
}
