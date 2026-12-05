import { realClock } from "@taxa/shared/clock"
import { useEffect } from "react"
import { useLocation } from "wouter"
import { useServiceState } from "../services/service-hooks.ts"
import { signInHref } from "../sign-in/sign-in.ts"
import { appStore } from "../store/app-store.ts"
import { appConnection } from "../store/connection.ts"
import type { QueuedOp } from "../store/outbox/queued-op.ts"
import { opText, parkedWhy, writtenText } from "../store/outbox/queued-op-text.ts"
import { SendOutcome } from "../store/outbox/send-outcome.ts"
import styles from "./SyncNotices.module.css"
import { syncNoticesTestIds } from "./SyncNoticesTestIds.ts"

/** How long a passing notice ("3 changes sent") stays. */
const PASSING_NOTICE_MS = 6000

/** Unsent this long, changes are worth a word: the browser may clear what a site keeps. */
const WAITING_MS = 3 * 24 * 60 * 60_000

const changes = (count: number): string => `${count} ${count === 1 ? "change" : "changes"}`

const dayOf = (at: number): string => new Date(at).toLocaleDateString(undefined, { weekday: "long" })

/** What's kept and unsent, said where it matters: offline, signed out, waiting long, or sent. */
const SendingNotice = ({ unsent }: { unsent: readonly QueuedOp[] }) => {
  const reachable = useServiceState(appConnection, ({ reachable }) => reachable)
  const stopped = useServiceState(appStore, ({ stopped }) => stopped)
  const [path] = useLocation()
  const oldest = unsent[0]?.madeAt
  if (stopped === SendOutcome.SIGNED_OUT)
    return (
      <p className={styles.notice} role="status" data-testid={syncNoticesTestIds.signedOut}>
        Signed out: {unsent.length > 0 ? `your ${changes(unsent.length)} are kept here. ` : ""}
        <a href={signInHref(path, globalThis.location.search)}>
          {unsent.length > 0 ? `Sign in to send ${unsent.length === 1 ? "it" : "them"}` : "Sign in"}
        </a>
        .
      </p>
    )
  if (!reachable)
    return (
      <p className={styles.notice} role="status" data-testid={syncNoticesTestIds.offline}>
        Offline: changes you make are kept on this device, and sent when Taxa can reach the server.
        {unsent.length > 0 && ` ${changes(unsent.length)} to send.`}
      </p>
    )
  if (oldest !== undefined && realClock.now() - oldest > WAITING_MS)
    return (
      <p className={styles.notice} role="status" data-testid={syncNoticesTestIds.waiting}>
        {changes(unsent.length)} {unsent.length === 1 ? "has" : "have"} been waiting since {dayOf(oldest)}.
      </p>
    )
  return undefined
}

/** A word that goes by itself: "3 changes sent", or why a change came to nothing. */
const PassingNotice = () => {
  const notice = useServiceState(appStore, ({ notice }) => notice)
  useEffect(() => {
    if (notice === undefined) return undefined
    const timer = setTimeout(appStore.dismissNotice, PASSING_NOTICE_MS)
    return () => clearTimeout(timer)
  }, [notice])
  if (notice === undefined) return undefined
  return (
    <p className={styles.passing} role="status" data-testid={syncNoticesTestIds.passing}>
      {notice}
    </p>
  )
}

/** Changes the server wouldn't take, kept whole till they're dealt with: they're nowhere else. */
const Parked = ({ parked }: { parked: readonly QueuedOp[] }) => {
  const records = useServiceState(appStore, ({ records }) => records)
  if (parked.length === 0) return undefined
  return (
    <section className={styles.parked} aria-labelledby="parked-heading" data-testid={syncNoticesTestIds.parked}>
      <h2 id="parked-heading" className={styles.heading}>
        Couldn't be sent
      </h2>
      <ul className={styles.list}>
        {parked.map((op) => (
          <li key={op.id} className={styles.item} data-testid={syncNoticesTestIds.parkedItem}>
            <span className={styles.what} data-testid={syncNoticesTestIds.parkedWhat}>
              {opText(op, records)}
            </span>
            <span className={styles.why} data-testid={syncNoticesTestIds.parkedWhy}>
              {parkedWhy(op)}
            </span>
            <span className={styles.actions}>
              <button
                type="button"
                onClick={() => appStore.retry(op.id)}
                data-testid={syncNoticesTestIds.retry}
                data-track="SyncNotices.retry"
              >
                Try again
              </button>
              <button
                type="button"
                onClick={() => void navigator.clipboard.writeText(writtenText(op))}
                data-testid={syncNoticesTestIds.copy}
                data-track="SyncNotices.copy"
              >
                Copy
              </button>
              <button
                type="button"
                onClick={() => appStore.discard(op.id)}
                data-testid={syncNoticesTestIds.discard}
                data-track="SyncNotices.discard"
              >
                Discard
              </button>
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** Everything the page has to say about sending what's made here (docs/offline.md, "What people still see"). */
export const SyncNotices = () => {
  const queue = useServiceState(appStore, ({ queue }) => queue)
  return (
    <>
      <SendingNotice unsent={queue.filter(({ parked }) => !parked)} />
      <PassingNotice />
      <Parked parked={queue.filter(({ parked }) => parked)} />
    </>
  )
}
