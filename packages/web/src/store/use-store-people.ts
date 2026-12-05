import { useEffect } from "react"
import { useDomains } from "../domains/domain-queries.ts"
import { useMe } from "../tasks/task-queries.ts"
import { appStore } from "./app-store.ts"

/** Tells the store who's making changes here and their domains, as they're known: applying a change on the device needs both. */
export const useStorePeople = (): void => {
  const me = useMe().data
  const domains = useDomains().data
  useEffect(() => {
    if (!me || !domains) return
    appStore.know({ actor: { user: { id: me.user.id, name: me.user.name } }, timeZone: me.user.timeZone }, domains)
  }, [me, domains])
}
