import { ChevronsUpDown, Keyboard, LogOut, Settings } from "lucide-react"
import styles from "./AppMenu.module.css"
import { appMenuTestIds } from "./AppMenuTestIds.ts"
import { appSignOut } from "../sign-in/app-sign-out.ts"
import { useShortcutActions } from "../shortcuts/shortcut-service.ts"
import { useMe } from "../tasks/task-queries.ts"
import { OptionList, type Option } from "../ui/OptionList.tsx"
import { Popover, PopoverLook } from "../ui/Popover.tsx"

const MAC = navigator.userAgent.includes("Mac")

enum AppAction {
  SETTINGS = "SETTINGS",
  SHORTCUTS = "SHORTCUTS",
  SIGN_OUT = "SIGN_OUT"
}

/** At the foot of the sidebar, whoever's using Taxa: settings, the keyboard's shortcuts, and signing out. */
export const AppMenu = () => {
  const me = useMe()
  const { openSettings, openHelp } = useShortcutActions()
  const name = me.data?.user.name ?? "Taxa"
  const options: Option[] = [
    {
      value: AppAction.SETTINGS,
      label: "Settings",
      icon: <Settings size={15} aria-hidden />,
      detail: MAC ? "⌘," : "Ctrl+,"
    },
    { value: AppAction.SHORTCUTS, label: "Keyboard shortcuts", icon: <Keyboard size={15} aria-hidden />, detail: "?" },
    ...(me.data?.signedIn
      ? [{ value: AppAction.SIGN_OUT, label: "Sign out", icon: <LogOut size={15} aria-hidden /> }]
      : [])
  ]
  const actions: Record<AppAction, () => void> = {
    [AppAction.SETTINGS]: openSettings,
    [AppAction.SHORTCUTS]: openHelp,
    [AppAction.SIGN_OUT]: () => void appSignOut.ask()
  }
  return (
    <Popover
      label="Taxa menu"
      look={PopoverLook.CHIP}
      triggerClassName={styles.trigger}
      testId={appMenuTestIds.menu}
      track={appMenuTestIds.menu}
      trigger={
        <>
          <span className={styles.avatar} aria-hidden>
            {name.slice(0, 1).toUpperCase()}
          </span>
          <span className={styles.name}>{name}</span>
          <ChevronsUpDown size={14} className={styles.chevron} aria-hidden />
        </>
      }
    >
      {(close) => (
        <OptionList
          track={appMenuTestIds.menu}
          options={options}
          onChoose={(value) => {
            close()
            actions[value as AppAction]()
          }}
        />
      )}
    </Popover>
  )
}
