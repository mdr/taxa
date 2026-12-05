import type { QueryClient } from "@tanstack/react-query"
import type { TaskId } from "@taxa/shared/ids"
import { KindName } from "@taxa/shared/kinds/kind"
import type { Task } from "@taxa/shared/tasks/task"
import { queryKeys } from "../../api/query-keys.ts"
import type { StoreService } from "../../store/store-service.ts"

/** What the page knows of tasks: the latest version it has seen, and how to show a newer one. */
export interface TaskCache {
  latest: (id: TaskId) => Task | undefined
  show: (task: Task) => Promise<void>
}

/** The cache over the page's copy, and over what's still asked of the server: a task's timeline, the tags, sessions. */
export const storeTaskCache = (store: StoreService, queryClient: QueryClient): TaskCache => ({
  latest: (id) => store.state.records?.[KindName.TASK].get(id),
  show: async (task) => {
    // The copy never takes an older version over a newer: answers can come back out of order.
    store.put(KindName.TASK, task.id, task)
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.allActivity }),
      queryClient.invalidateQueries({ queryKey: queryKeys.tags }),
      // A session shows its tasks: one deleted leaves it.
      queryClient.invalidateQueries({ queryKey: queryKeys.allSessions })
    ])
  }
})
