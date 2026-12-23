import type { Task } from "@taxa/shared/tasks/task"
import type { TaskId } from "@taxa/shared/ids"
import { Search } from "lucide-react"
import { useEffect, useRef, useState, type ReactNode, type Ref } from "react"
import { useRemoteChanges } from "../../live/use-remote-changes.ts"
import { useListMotion } from "../../live/list-motion.ts"
import styles from "./TaskListPage.module.css"
import { taskListPageTestIds } from "./TaskListPageTestIds.ts"
import { QuickCapture } from "./QuickCapture.tsx"
import { TaskRow } from "./row/TaskRow.tsx"
import { filedRequest } from "../filing/filing.ts"
import { UndoToast } from "./UndoToast.tsx"
import { ElsewhereMatches } from "./ElsewhereMatches.tsx"
import { ListSessionContext, ListSessionService } from "./list-session-service.ts"
import { listShortcuts } from "./list-shortcuts.ts"
import { Link, useLocation } from "wouter"
import { PLAN_TODAY_PATH } from "../when/when-paths.ts"
import { TodayAttention } from "../../days/TodayAttention.tsx"
import { TodayEvents } from "../../events/TodayEvents.tsx"
import { AddEvent } from "../../events/AddEvent.tsx"
import { TagRename } from "../../tags/TagRename.tsx"
import { useFollowOn } from "../follow-ons/follow-on-service.ts"
import { realScheduler } from "../../services/scheduler.ts"
import { appAnalytics } from "../../telemetry/app-telemetry.ts"
import { useUndo } from "../../undo/undo-service.ts"
import { ANALYTICS_CODES } from "../../telemetry/codes.ts"
import { useServiceState } from "../../services/service-hooks.ts"
import { TaskChangeType, useTaskChanges } from "../changes/task-changes-service.ts"
import { ShortcutScope, useShortcuts } from "../../shortcuts/shortcut-service.ts"
import { problemMessage } from "../../api/problem-message.ts"
import { todayHere, useToday } from "../../dates/use-today.ts"
import { useDomains } from "../../domains/domain-queries.ts"
import { EmptyList, ListIcon, listHeading, listWhen } from "./ListLooks.tsx"
import { capturesWhen, isHome, ListType, type TaskList } from "./task-list.ts"
import { openedMemoryFor } from "./opened-memory.ts"
import { GroupedTasks } from "./view/GroupedTasks.tsx"
import { FilteredOut, ListBar, ListMenus } from "./view/ListControls.tsx"
import { FinishedTasks } from "./FinishedTasks.tsx"
import { HiddenTasks } from "./HiddenTasks.tsx"
import { useViewedTasks } from "./view/use-viewed-tasks.ts"
import { type TaskGroup } from "./view/list-group.ts"
import { NO_FILTER } from "./view/list-view.ts"
import type { Domain } from "@taxa/shared/domains/domain"
import type { IsoDate } from "@taxa/shared/dates/plain-date"
import { DeadlinesComingUp } from "../../deadlines/DeadlinesComingUp.tsx"
import { SelectionContext, SelectionService } from "../select/selection-service.ts"
import { SelectButton, SelectionFooter } from "../select/SelectionFooter.tsx"
import { useBulkActions } from "../select/use-bulk-actions.ts"

/** Finds tasks in the list as you type; Escape clears it and leaves. */
const ListSearch = ({
  value,
  onSearch,
  input
}: {
  value: string
  onSearch: (text: string) => void
  input: Ref<HTMLInputElement>
}) => (
  <label className={styles.searchBox}>
    <Search size={15} aria-hidden />
    <input
      ref={input}
      type="search"
      className={styles.search}
      value={value}
      onChange={(event) => onSearch(event.target.value)}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return
        onSearch("")
        event.currentTarget.blur()
      }}
      placeholder="Search"
      aria-label="Search the list"
      data-testid={taskListPageTestIds.search}
      data-track="TaskListPage.search"
    />
  </label>
)

/** The tasks listed: one list, or for Deadlines, under when they're due. */
const ShownTasks = ({
  list,
  search,
  tasks,
  fresh,
  groups,
  today,
  domains,
  onFile,
  onDelete
}: {
  list: TaskList
  /** What it's searched for: searching, it shows other tasks, not tasks changed. */
  search: string
  /** Undefined while they're fetched. */
  tasks: readonly Task[] | undefined
  /** Fetched since the list was opened: before, they may be what was kept from an earlier visit, out of date. */
  fresh: boolean
  /** Under headings, if so. */
  groups: readonly TaskGroup[] | undefined
  today: IsoDate
  domains: readonly Domain[]
  onFile: ((task: Task) => void) | undefined
  onDelete: (task: Task) => void
}) => {
  const listed = useRef<HTMLUListElement>(null)
  useListMotion(
    () => listed.current ?? undefined,
    useRemoteChanges(`${JSON.stringify(list)} ${search}`, groups || !fresh ? undefined : tasks)
  )
  return groups ? (
    <div data-testid={taskListPageTestIds.tasks}>
      <GroupedTasks
        groups={groups}
        today={today}
        domains={domains}
        listedBy={listWhen(list)}
        listedTag={list.type === ListType.TAG ? list.name : undefined}
        countdown={list.type === ListType.DEADLINES}
        onFile={onFile}
        onDelete={onDelete}
      />
    </div>
  ) : (
    <ul ref={listed} className={styles.tasks} data-testid={taskListPageTestIds.tasks}>
      {(tasks ?? []).map((task) => (
        <TaskRow
          key={task.id}
          task={task}
          today={today}
          domains={domains}
          onFile={onFile}
          listedBy={listWhen(list)}
          listedTag={list.type === ListType.TAG ? list.name : undefined}
          onDelete={onDelete}
        />
      ))}
    </ul>
  )
}

/** What the list shows in place of its tasks when there's a problem, nothing found, or nothing to show; its tasks, as children, otherwise. */
const ListContent = ({
  list,
  error,
  noMatches,
  filteredOut,
  onClearFilters,
  empty,
  children
}: {
  list: TaskList
  error: string | undefined
  noMatches: string | undefined
  /** The filter is what leaves it empty. */
  filteredOut: boolean
  onClearFilters: () => void
  empty: boolean
  children: ReactNode
}) => {
  if (error !== undefined)
    return (
      <p className={styles.problem} role="alert" data-testid={taskListPageTestIds.error}>
        {error}
      </p>
    )
  if (noMatches)
    return (
      <p className={styles.noMatches} data-testid={taskListPageTestIds.noMatches}>
        {noMatches}
      </p>
    )
  if (empty && filteredOut) return <FilteredOut onClear={onClearFilters} />
  if (empty)
    return (
      <div className={styles.empty} data-testid={taskListPageTestIds.empty}>
        <EmptyList list={list} />
      </div>
    )
  return children
}

/** On Today: adds an event, and plans the day, which empty it offers as its main action instead. */
const TodayActions = ({ list, empty }: { list: TaskList; empty: boolean }) =>
  list.type === ListType.TODAY && (
    <>
      <AddEvent className={styles.addEvent} />
      {!empty && (
        <Link href={PLAN_TODAY_PATH} className={styles.planToday} data-testid={taskListPageTestIds.planToday}>
          Plan today
        </Link>
      )}
    </>
  )

/** A list of tasks: the Inbox, a domain's, or everything in progress. */
export const TaskListPage = ({ list }: { list: TaskList }) => {
  const domainPrefix = list.type === ListType.DOMAIN ? list.prefix : undefined
  const home = isHome(list)
  const capturesFor = capturesWhen(list)
  // A session for each visit: the routes give each list its own page.
  const changes = useTaskChanges()
  const history = useUndo()
  const [session] = useState(
    () => new ListSessionService(changes, history, realScheduler, appAnalytics, todayHere, openedMemoryFor(list))
  )
  useEffect(() => session.dispose, [session])
  const ticked = useServiceState(session, (state) => state.ticked)
  const undoable = useServiceState(session, (state) => state.undoable)
  const undoes = useServiceState(session, (state) => state.undoes)
  const search = useServiceState(session, (state) => state.search)
  const searchBox = useRef<HTMLInputElement>(null)
  /** The order the list was last shown in, to keep ticked tasks in their places. */
  const lastShown = useRef<readonly TaskId[]>([])
  const domains = useDomains()
  const today = useToday()
  const [showCompleted, setShowCompleted] = useState(false)
  const [showHidden, setShowHidden] = useState(false)
  const domain = domains.data?.find(({ prefix }) => prefix === domainPrefix?.toUpperCase())
  const {
    view,
    changeView,
    viewSearch,
    tasks,
    openCount,
    hidden,
    found,
    groups,
    inOrder,
    tagsHere,
    filtering,
    inList
  } = useViewedTasks(list, {
    home,
    ticked,
    lastShown: lastShown.current,
    search,
    showCompleted,
    today
  })
  const { open: shown, completed: earlierFound, completedOpen } = found
  useEffect(() => {
    lastShown.current = (shown ?? []).map(({ id }) => id)
  })
  const listed = [...inOrder, ...(showHidden ? hidden : []), ...(completedOpen ? earlierFound : [])]
  const listedIds = useRef<readonly TaskId[]>([])
  listedIds.current = listed.map(({ id }) => id)
  const [selection] = useState(() => new SelectionService(() => listedIds.current))
  const bulk = useBulkActions(selection, listed, today)
  const [, navigate] = useLocation()
  const { start: startFollowOn } = useFollowOn()
  /** On Today, what else there is to do, but not while searching it. */
  const todayExtras = list.type === ListType.TODAY && !search
  const remove = (task: Task): void =>
    void session.delete(
      task,
      inOrder.map(({ id }) => id)
    )
  // Filed, a task leaves the Inbox, the highlight going on past it; elsewhere it stays, and can go back.
  const file = (task: Task): void =>
    void (list.type === ListType.INBOX
      ? session.file(
          task,
          filedRequest(task),
          inOrder.map(({ id }) => id)
        )
      : changes.change(task, { type: TaskChangeType.UPDATE, request: filedRequest(task) }))
  useShortcuts(
    ShortcutScope.PAGE,
    listShortcuts(
      listed,
      session,
      {
        open: (task) => {
          session.rememberOpened(task)
          navigate(`/tasks/${task.ref}`)
        },
        followOn: startFollowOn,
        remove,
        file,
        movable: (domains.data ?? []).length > 1,
        select: {
          selecting: () => selection.state.selecting,
          toggle: (task) => selection.toggle(task.id),
          toggleAll: selection.toggleAll,
          stop: selection.stop
        }
      },
      () => {
        if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
      },
      () => searchBox.current?.focus()
    )
  )
  return (
    <ListSessionContext.Provider value={session}>
      <SelectionContext.Provider value={selection}>
        <section className={styles.page} aria-labelledby="list-heading">
          <header className={styles.header}>
            <ListIcon list={list} domain={domain} />
            <h1 id="list-heading" className={styles.heading} data-testid={taskListPageTestIds.heading}>
              {listHeading(list, domain)}
            </h1>
            {openCount > 0 && (
              <span className={styles.count}>{filtering ? `${inOrder.length} of ${openCount}` : openCount}</span>
            )}
            <ListMenus list={list} view={view} onChange={changeView} tags={tagsHere} />
            <ListSearch value={search} onSearch={session.search} input={searchBox} />
            {list.type === ListType.TAG && <TagRename name={list.name} />}
            {listed.length > 0 && <SelectButton />}
            <TodayActions list={list} empty={shown?.length === 0} />
          </header>
          <ListBar list={list} view={view} onChange={changeView} tags={tagsHere} />
          {(home || capturesFor !== undefined) && (
            <QuickCapture domainPrefix={domain?.prefix} when={capturesFor} highlight={session.highlight} />
          )}
          {todayExtras && <TodayEvents />}
          <ListContent
            list={list}
            error={tasks.isError ? problemMessage(tasks.error) : undefined}
            noMatches={found.noMatches}
            filteredOut={filtering && openCount > 0}
            onClearFilters={() => changeView({ ...view, filter: NO_FILTER })}
            empty={shown?.length === 0}
          >
            <ShownTasks
              list={list}
              search={`${search}?${viewSearch}`}
              tasks={shown}
              fresh={tasks.isFetchedAfterMount}
              groups={groups}
              today={today}
              domains={domains.data ?? []}
              onFile={list.type === ListType.INBOX ? file : undefined}
              onDelete={remove}
            />
          </ListContent>
          <HiddenTasks
            tasks={hidden}
            open={showHidden}
            onToggle={() => setShowHidden(!showHidden)}
            today={today}
            domains={domains.data ?? []}
            listedBy={listWhen(list)}
            listedTag={list.type === ListType.TAG ? list.name : undefined}
            onDelete={remove}
          />
          <FinishedTasks
            tasks={earlierFound}
            open={completedOpen}
            onToggle={() => {
              if (!completedOpen)
                appAnalytics.track(ANALYTICS_CODES.list.completedShown, "showed finished tasks", {
                  domainPrefix: domain?.prefix
                })
              setShowCompleted(!completedOpen)
            }}
            today={today}
            domains={domains.data ?? []}
            onFile={list.type === ListType.INBOX ? file : undefined}
            onDelete={remove}
          />
          <ElsewhereMatches
            search={search}
            inList={inList}
            today={today}
            domains={domains.data ?? []}
            onDelete={remove}
          />
          {todayExtras && <DeadlinesComingUp />}
          {todayExtras && <TodayAttention />}
          <SelectionFooter listed={listed} today={today} domains={domains.data ?? []} bulk={bulk}>
            {undoable && <UndoToast task={undoable} undoes={undoes} />}
          </SelectionFooter>
        </section>
      </SelectionContext.Provider>
    </ListSessionContext.Provider>
  )
}
