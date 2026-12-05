import type { KindName } from "@taxa/shared/kinds/kind"
import { useServiceState } from "../services/service-hooks.ts"
import { appStore } from "./app-store.ts"
import type { KindValues } from "./store-records.ts"

/** A kind's records in the copy, by id; nothing until the first copy is in. */
export const useRecords = <K extends KindName>(kind: K): ReadonlyMap<string, KindValues[K]> | undefined =>
  useServiceState(appStore, (state) => state.records?.[kind])

/** What a page reads from the copy: like a query's answer, so pages needn't care which it is. */
export type Loaded<T> =
  | { data: undefined; isPending: true; isError: false; error: undefined }
  | { data: T; isPending: false; isError: false; error: undefined }
  | { data: undefined; isPending: false; isError: true; error: Error }

export const loaded = <T>(data: T): Loaded<T> => ({ data, isPending: false, isError: false, error: undefined })

export const LOADING: Loaded<never> = { data: undefined, isPending: true, isError: false, error: undefined }

export const failed = (error: Error): Loaded<never> => ({ data: undefined, isPending: false, isError: true, error })
