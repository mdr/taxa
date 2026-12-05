import type { QueryClient } from "@tanstack/react-query"
import type { TaskId } from "@taxa/shared/ids"
import { KindName } from "@taxa/shared/kinds/kind"
import type { Task } from "@taxa/shared/tasks/task"
import { queryKeys } from "../../api/query-keys.ts"
import type { StoreService } from "../../store/store-service.ts"

/** What the page knows of tasks: each as it's shown, and what's still asked of the server about them. */
export interface TaskCache {
  latest: (id: TaskId) => Task | undefined
  /** Asks again what the server alone knows, once it's taken a change: a task's timeline, and the tags. */
  refreshed: () => Promise<void>
}

export const storeTaskCache = (store: Pick<StoreService, "state">, queryClient: QueryClient): TaskCache => ({
  latest: (id) => store.state.records?.[KindName.TASK].get(id),
  refreshed: async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.allActivity }),
      queryClient.invalidateQueries({ queryKey: queryKeys.tags })
    ])
  }
})
