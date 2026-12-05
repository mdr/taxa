import { QueryClient } from "@tanstack/react-query"
import { makeTask } from "@taxa/shared/test-support/make-task"
import type { Task } from "@taxa/shared/tasks/task"
import { KindName } from "@taxa/shared/kinds/kind"
import { describe, expect, it } from "vite-plus/test"
import { queryKeys } from "../../api/query-keys.ts"
import { StoreService } from "../../store/store-service.ts"
import { FakeStoreApi, put } from "../../test-support/fake-store-api.ts"
import { testTelemetry } from "../../test-support/test-telemetry.ts"
import { storeTaskCache } from "./task-cache.ts"

const task = makeTask({ title: "Fix the tap", version: 3 })

const storeWith = async (...tasks: Task[]): Promise<StoreService> => {
  const api = new FakeStoreApi()
  api.pages = [tasks.map((each) => put(KindName.TASK, each))]
  const store = new StoreService(api, testTelemetry().logger)
  await store.pull()
  return store
}

describe("storeTaskCache", () => {
  it("knows a task by the page's copy of it", async () => {
    const cache = storeTaskCache(await storeWith(task), new QueryClient())
    expect(cache.latest(task.id)).toEqual(task)
    expect(cache.latest(makeTask({ number: 2 }).id)).toBeUndefined()
  })

  it("has a task's timeline fetched again once a change is in", async () => {
    const queryClient = new QueryClient()
    const store = await storeWith(task)
    queryClient.setQueryData(queryKeys.activity(task.ref), [])

    await storeTaskCache(store, queryClient).refreshed()

    expect(queryClient.getQueryState(queryKeys.activity(task.ref))?.isInvalidated).toBe(true)
  })
})
