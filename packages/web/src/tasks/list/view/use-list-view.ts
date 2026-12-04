import { useMemo } from "react"
import { useLocation, useSearch } from "wouter"
import { ListType, type TaskList } from "../task-list.ts"
import { listViewSearch, parseListView, type ListView } from "./list-view.ts"

/** A list's filter, sort and group, kept in the address's search so they last a reload and can be linked to. */
export const useListView = (list: TaskList): { view: ListView; change: (view: ListView) => void; search: string } => {
  const search = useSearch()
  const [location, navigate] = useLocation()
  const deadlines = list.type === ListType.DEADLINES
  const view = useMemo(() => parseListView(search, deadlines), [search, deadlines])
  return {
    view,
    search,
    change: (next) => {
      const text = listViewSearch(next, deadlines)
      navigate(text === "" ? location : `${location}?${text}`, { replace: true })
    }
  }
}
