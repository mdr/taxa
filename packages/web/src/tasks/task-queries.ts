import type { Occurrence } from "@taxa/shared/tasks/occurrence"
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
  type UseMutationResult,
  type UseQueryResult
} from "@tanstack/react-query"
import type { Activity } from "@taxa/shared/activity/activity"
import type { Comment } from "@taxa/shared/comments/comment"
import type { Me } from "@taxa/shared/identity/actor"
import type { CreateTaskRequest, ListTasksQuery } from "@taxa/shared/tasks/task-requests"
import type { Task } from "@taxa/shared/tasks/task"
import { queryKeys } from "../api/query-keys.ts"
import { isPagePerson, taxaApi } from "../api/taxa-api.ts"
import { useUndo } from "../undo/undo-service.ts"
import { useMemo } from "react"
import { KindName } from "@taxa/shared/kinds/kind"
import { realClock } from "@taxa/shared/clock"
import { uuidv7 } from "@taxa/shared/ids"
import { TaskOp } from "@taxa/shared/tasks/kind/task-operations"
import { useToday } from "../dates/use-today.ts"
import { useDomains } from "../domains/domain-queries.ts"
import { useServiceState } from "../services/service-hooks.ts"
import { appStore } from "../store/app-store.ts"
import { failed, loaded, LOADING, useRecords, type Loaded } from "../store/store-hooks.ts"
import { storedList, taskNamed } from "./stored-tasks.ts"
import { keptAnswer } from "../local/kept-answers.ts"

/** The tasks a query finds, worked out from the page's copy; nothing while `enabled` is false. */
export const useTasks = (query: ListTasksQuery, enabled = true): Loaded<Task[]> => {
  const records = useServiceState(appStore, (state) => state.records)
  const domains = useDomains().data
  const today = useToday()
  const asked = JSON.stringify(query)
  return useMemo(
    () =>
      enabled && records && domains
        ? storedList(records, domains, JSON.parse(asked) as ListTasksQuery, today)
        : LOADING,
    [enabled, records, domains, asked, today]
  )
}

/** What a search finds: worked out at once, so nothing flickers while it's typed. */
export const useFoundTasks = (query: ListTasksQuery, enabled: boolean): Loaded<Task[]> => useTasks(query, enabled)

/**
 * A task, by ref or id, from the page's copy; asked of the server if it's
 * not there (yet: one just made elsewhere comes with the next pull). Nothing
 * while `enabled` is false.
 */
export const useTask = (ref: string, enabled = true): Loaded<Task> => {
  const tasks = useRecords(KindName.TASK)
  const stored = useMemo(() => (tasks ? taskNamed(tasks.values(), ref) : undefined), [tasks, ref])
  const fetched = useQuery({
    queryKey: queryKeys.task(ref),
    queryFn: () => taxaApi.task(ref),
    enabled: enabled && tasks !== undefined && stored === undefined
  })
  if (!enabled || !tasks) return LOADING
  if (stored) return loaded(stored)
  if (fetched.isError) return failed(fetched.error)
  return fetched.data ? loaded(fetched.data) : LOADING
}

export const useActivity = (ref: string): UseQueryResult<Activity[]> =>
  useQuery({ queryKey: queryKeys.activity(ref), queryFn: () => taxaApi.activity(ref) })

/** A task's comments, oldest first, those deleted left out: from the page's copy. */
export const useComments = (taskId: string): Loaded<Comment[]> => {
  const comments = useRecords(KindName.COMMENT)
  return useMemo(
    () =>
      comments
        ? loaded(
            [...comments.values()]
              .filter((comment) => comment.taskId === taskId && comment.deletedAt === undefined)
              .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
          )
        : LOADING,
    [comments, taskId]
  )
}

/** A repeating task's history, the latest first, kept up with its changes. */
export const useOccurrences = (task: Pick<Task, "id" | "version">): UseQueryResult<Occurrence[]> =>
  useQuery({
    queryKey: queryKeys.occurrences(task.id, task.version),
    queryFn: () => taxaApi.occurrences(task.id),
    placeholderData: keepPreviousData
  })

/** Who the page is signed in as. */
export const useMe = (): UseQueryResult<Me> =>
  useQuery({
    queryKey: queryKeys.me,
    queryFn: () =>
      keptAnswer(
        "me",
        () => taxaApi.me(),
        (me) => isPagePerson(me.user.id)
      )
  })

/** Adds a task: shown at once, with an id chosen here, and sent when the server can be reached. */
export const useCreateTask = (): UseMutationResult<Task, Error, CreateTaskRequest> => {
  const queryClient = useQueryClient()
  const { add } = useUndo()
  return useMutation({
    mutationFn: (request) =>
      add(async () => {
        const made = await appStore.change(KindName.TASK, TaskOp.CREATE, request.id ?? uuidv7(realClock.now()), request)
        void appStore.answer(made.id).then(
          () => queryClient.invalidateQueries({ queryKey: queryKeys.tags }),
          () => undefined
        )
        return made
      })
  })
}
