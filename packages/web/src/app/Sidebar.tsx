import { CalendarClock, Inbox, Layers, Tag, Timer, Trash2 } from "lucide-react"
import { tagPath } from "../tags/tag-paths.ts"
import { useTags } from "../tags/tag-queries.ts"
import { Link, useLocation } from "wouter"
import { TaxaLogo } from "./TaxaLogo.tsx"
import styles from "./Sidebar.module.css"
import { sidebarTestIds } from "./SidebarTestIds.ts"
import { DomainBadge } from "../domains/DomainBadge.tsx"
import { NewDomainForm } from "../domains/NewDomainForm.tsx"
import { useDomains } from "../domains/domain-queries.ts"
import { useTasks } from "../tasks/task-queries.ts"
import { StatusIcon } from "../tasks/StatusIcon.tsx"
import { IN_PROGRESS_PATH } from "../tasks/in-progress.ts"
import { SOMEDAY_PATH, SOON_PATH, TODAY_PATH } from "../tasks/when/when-paths.ts"
import { BIN_PATH } from "../tasks/bin/bin-path.ts"
import { WHEN_ICONS } from "../tasks/when/when-choices.tsx"
import { When } from "@taxa/shared/tasks/when"
import { useEffect, useRef, type ReactNode } from "react"
import type { Domain } from "@taxa/shared/domains/domain"
import { TaskStatus } from "@taxa/shared/tasks/task"
import type { Session } from "@taxa/shared/sessions/session"
import { sessionTimeline } from "@taxa/shared/sessions/session-timeline"
import { useCurrentSession } from "../sessions/session-queries.ts"
import { SESSION_PATH } from "../sessions/session-paths.ts"
import { shortLeft } from "../sessions/session-text.ts"
import { useNow } from "../sessions/use-now.ts"
import { DEADLINES_PATH, isComingUp } from "../deadlines/deadlines.ts"
import { useToday } from "../dates/use-today.ts"
import { BuildVersion } from "./BuildVersion.tsx"
import { AppMenu } from "./AppMenu.tsx"

/** Time left on the task under way, or how far over it's run. */
const SessionLeft = ({ session }: { session: Session }) => {
  const now = useNow()
  const { current } = sessionTimeline(session, now)
  if (!current) return undefined
  return (
    <span
      className={`${styles.count} ${current.left < 0 ? styles.over : styles.left}`}
      aria-label={current.left < 0 ? "over time" : "left on this task"}
      data-testid={sidebarTestIds.sessionLeft}
    >
      {shortLeft(current.left)}
    </span>
  )
}

/** A list in the sidebar, with how many tasks it has, if any. */
const ListLink = ({
  href,
  icon,
  name,
  count,
  testId,
  countTestId
}: {
  href: string
  icon: ReactNode
  name: string
  count: number
  testId: string
  countTestId: string
}) => {
  const [location] = useLocation()
  return (
    <Link
      href={href}
      className={styles.link}
      aria-current={location === href ? "page" : undefined}
      data-testid={testId}
    >
      <span className={styles.linkIcon}>{icon}</span>
      <span className={styles.name}>{name}</span>
      {count > 0 && (
        <span className={styles.count} data-testid={countTestId}>
          {count}
        </span>
      )}
    </Link>
  )
}

/** Deadlines, with how many are overdue or due within the week, in red if any are overdue. */
const DeadlinesLink = () => {
  const [location] = useLocation()
  const today = useToday()
  const soon = (useTasks({ due: "true" }).data ?? []).filter((task) => isComingUp(task, today))
  const overdue = soon.filter(({ due }) => due !== undefined && due < today).length
  return (
    <Link
      href={DEADLINES_PATH}
      className={styles.link}
      aria-current={location === DEADLINES_PATH ? "page" : undefined}
      data-testid={sidebarTestIds.deadlines}
    >
      <CalendarClock size={16} className={styles.linkIcon} aria-hidden />
      <span className={styles.name}>Deadlines</span>
      {soon.length > 0 && (
        <span
          className={`${styles.count} ${overdue > 0 ? styles.overdue : ""}`}
          aria-label={`${soon.length} due within a week${overdue > 0 ? `, ${overdue} overdue` : ""}`}
          data-testid={sidebarTestIds.deadlinesCount}
          data-overdue={overdue > 0}
        >
          {soon.length}
        </span>
      )}
    </Link>
  )
}

/** One of the lists of what's meant for when. */
const WhenLink = ({
  when,
  href,
  name,
  testId,
  countTestId
}: {
  when: When
  href: string
  name: string
  testId: string
  countTestId: string
}) => {
  const tasks = useTasks({ when })
  const Icon = WHEN_ICONS[when]
  return (
    <ListLink
      href={href}
      icon={<Icon size={16} aria-hidden />}
      name={name}
      count={tasks.data?.length ?? 0}
      testId={testId}
      countTestId={countTestId}
    />
  )
}

/** The tags with tasks still to do, each a list. */
const SidebarTags = () => {
  const tags = (useTags().data ?? []).filter(({ openCount }) => openCount > 0)
  if (tags.length === 0) return undefined
  return (
    <>
      <p className={styles.section}>Tags</p>
      <ul className={styles.links}>
        {tags.map(({ name, openCount }) => (
          <li key={name}>
            <ListLink
              href={tagPath(name)}
              icon={<Tag size={16} aria-hidden />}
              name={name}
              count={openCount}
              testId={sidebarTestIds.tag}
              countTestId={sidebarTestIds.tagCount}
            />
          </li>
        ))}
      </ul>
    </>
  )
}

/**
 * The domains, each a list, and adding one. With only one, there's nothing to
 * tell apart or switch between: just a link to all its tasks.
 */
const SidebarDomains = ({
  domains,
  current
}: {
  domains: readonly Domain[]
  current: (href: string) => "page" | undefined
}) => {
  const [only] = domains
  if (only && domains.length === 1) {
    const href = `/domains/${only.prefix}`
    return (
      <Link
        href={href}
        className={styles.link}
        aria-current={current(href)}
        data-testid={sidebarTestIds.domain}
        data-domain={only.name}
      >
        <Layers size={16} className={styles.linkIcon} aria-hidden />
        <span className={styles.name}>All tasks</span>
      </Link>
    )
  }
  return (
    <>
      <p className={styles.section}>Domains</p>
      <ul className={styles.links}>
        {domains.map((domain) => {
          const href = `/domains/${domain.prefix}`
          return (
            <li key={domain.id}>
              <Link
                href={href}
                className={styles.link}
                aria-current={current(href)}
                data-testid={sidebarTestIds.domain}
                data-domain={domain.name}
              >
                <DomainBadge prefix={domain.prefix} />
                <span className={styles.name}>{domain.name}</span>
              </Link>
            </li>
          )
        })}
      </ul>
      <NewDomainForm />
    </>
  )
}

/** The lists; on a phone, `open` or folded away, `onClose` once one's chosen. */
export const Sidebar = ({ open, onClose }: { open: boolean; onClose: () => void }) => {
  const [location] = useLocation()
  const domains = useDomains()
  const inbox = useTasks({ inbox: "true" })
  const inProgress = useTasks({ status: TaskStatus.IN_PROGRESS })
  const inProgressCount = inProgress.data?.length ?? 0
  const current = (href: string) => (location === href ? "page" : undefined)
  const inboxCount = inbox.data?.length ?? 0
  const session = useCurrentSession().data?.session
  const nav = useRef<HTMLElement>(null)
  // Choosing a list, even the one already showing, by tap or key, is done with them.
  useEffect(() => {
    const chose = (event: MouseEvent): void => {
      if (event.target instanceof Element && event.target.closest("a")) onClose()
    }
    const element = nav.current
    element?.addEventListener("click", chose)
    return () => element?.removeEventListener("click", chose)
  }, [onClose])
  return (
    <nav id="lists" ref={nav} className={styles.sidebar} aria-label="Lists" data-open={open}>
      <p className={styles.brand}>
        <TaxaLogo size={22} />
        Taxa
      </p>
      <WhenLink
        when={When.TODAY}
        href={TODAY_PATH}
        name="Today"
        testId={sidebarTestIds.today}
        countTestId={sidebarTestIds.todayCount}
      />
      <WhenLink
        when={When.SOON}
        href={SOON_PATH}
        name="Soon"
        testId={sidebarTestIds.soon}
        countTestId={sidebarTestIds.soonCount}
      />
      <DeadlinesLink />
      <Link href="/" className={styles.link} aria-current={current("/")} data-testid={sidebarTestIds.inbox}>
        <Inbox size={16} className={styles.linkIcon} aria-hidden />
        <span className={styles.name}>Inbox</span>
        {inboxCount > 0 && (
          <span className={styles.count} data-testid={sidebarTestIds.inboxCount}>
            {inboxCount}
          </span>
        )}
      </Link>
      <Link
        href={IN_PROGRESS_PATH}
        className={styles.link}
        aria-current={current(IN_PROGRESS_PATH)}
        data-testid={sidebarTestIds.inProgress}
      >
        <span className={styles.linkIcon}>
          <StatusIcon status={TaskStatus.IN_PROGRESS} size={16} />
        </span>
        <span className={styles.name}>In progress</span>
        {inProgressCount > 0 && (
          <span className={styles.count} data-testid={sidebarTestIds.inProgressCount}>
            {inProgressCount}
          </span>
        )}
      </Link>
      <Link
        href={SESSION_PATH}
        className={styles.link}
        aria-current={current(SESSION_PATH)}
        data-testid={sidebarTestIds.session}
      >
        <Timer size={16} className={styles.linkIcon} aria-hidden />
        <span className={styles.name}>Session</span>
        {session && <SessionLeft session={session} />}
      </Link>
      <SidebarDomains domains={domains.data ?? []} current={current} />
      <WhenLink
        when={When.SOMEDAY}
        href={SOMEDAY_PATH}
        name="Someday"
        testId={sidebarTestIds.someday}
        countTestId={sidebarTestIds.somedayCount}
      />
      <SidebarTags />
      <Link href={BIN_PATH} className={styles.link} aria-current={current(BIN_PATH)} data-testid={sidebarTestIds.bin}>
        <Trash2 size={16} className={styles.linkIcon} aria-hidden />
        <span className={styles.name}>Bin</span>
      </Link>
      <div className={styles.foot}>
        <AppMenu />
        <BuildVersion />
      </div>
    </nav>
  )
}
