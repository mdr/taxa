import type { Task } from "@taxa/shared/tasks/task"

/** A task's page: by its ref, or by its id while it waits for the server to give it a number. */
export const taskPath = ({ id, ref, number }: Pick<Task, "id" | "ref" | "number">): string =>
  `/tasks/${number > 0 ? ref : id}`
