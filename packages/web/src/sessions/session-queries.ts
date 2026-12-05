import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query"
import { sessionId } from "@taxa/shared/ids"
import { KindName } from "@taxa/shared/kinds/kind"
import type { CurrentSession, Session } from "@taxa/shared/sessions/session"
import type { Task } from "@taxa/shared/tasks/task"
import { useMemo } from "react"
import { queryKeys } from "../api/query-keys.ts"
import { taxaApi } from "../api/taxa-api.ts"
import { appStore } from "../store/app-store.ts"
import { failed, loaded, LOADING, useRecords, type Loaded } from "../store/store-hooks.ts"
import type { SessionRunListener } from "./run/session-run-service.ts"

/**
 * A session with its tasks as the copy has them now: a session holds the
 * tasks as they were when it last changed, and a task changing doesn't
 * change its session. Those its person can no longer see are left out.
 */
const withTasksNow = (session: Session, tasks: ReadonlyMap<string, Task>): Session => ({
  ...session,
  items: session.items.flatMap((item) => {
    const task = tasks.get(item.task.id)
    return task ? [{ ...item, task }] : []
  })
})

/** Your session under way, if any, from the page's copy. */
export const useCurrentSession = (): Loaded<CurrentSession> => {
  const sessions = useRecords(KindName.SESSION)
  const tasks = useRecords(KindName.TASK)
  return useMemo(() => {
    if (!sessions || !tasks) return LOADING
    const current = [...sessions.values()].find((session) => session.endedAt === undefined)
    return loaded({ session: current && withTasksNow(current, tasks) })
  }, [sessions, tasks])
}

/** A session, from the page's copy, or asked of the server if it's not there yet. */
export const useSession = (id: string): Loaded<Session> => {
  const sessions = useRecords(KindName.SESSION)
  const tasks = useRecords(KindName.TASK)
  const stored = sessions?.get(id)
  const fetched = useQuery({
    queryKey: queryKeys.session(id),
    queryFn: () => taxaApi.session(sessionId(id)),
    enabled: sessions !== undefined && stored === undefined
  })
  return useMemo(() => {
    if (!sessions || !tasks) return LOADING
    if (stored) return loaded(withTasksNow(stored, tasks))
    if (fetched.isError) return failed(fetched.error)
    return fetched.data ? loaded(fetched.data) : LOADING
  }, [sessions, tasks, stored, fetched.isError, fetched.error, fetched.data])
}

/**
 * A session's changed through the store, which shows it already, as it'll
 * be: the copy reads what else changed with it (the tasks it moved on). Not
 * put in the copy, which holds only what the server's said.
 */
export const sessionChanged = (queryClient: QueryClient, _session: Session): void => {
  void appStore.pull()
  void queryClient.invalidateQueries({ queryKey: queryKeys.allActivity })
}

export const useSessionListener = (): SessionRunListener => {
  const queryClient = useQueryClient()
  return useMemo(
    () => ({
      changed: (session) => sessionChanged(queryClient, session),
      stale: () => void appStore.pull()
    }),
    [queryClient]
  )
}
