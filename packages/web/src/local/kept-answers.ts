import { SendOutcome, sendOutcomeOf } from "../store/outbox/send-outcome.ts"
import { appConnection } from "../store/connection.ts"
import { appLocalDb } from "./app-local-db.ts"

const nameOf = (name: string): string => `answer:${name}`

const kept = async (name: string): Promise<unknown> =>
  (await appLocalDb()).get("meta", nameOf(name)).then((row) => row?.value)

const keep = async (name: string, value: unknown): Promise<void> => {
  await (await appLocalDb()).put("meta", { name: nameOf(name), value })
}

/**
 * An answer the app can't start without (who's signed in, their domains),
 * kept on the device: asked of the server, or, when there's no server to
 * reach, as it last answered. An answer from the server, such as being
 * signed out, is never covered up.
 */
export const keptAnswer = async <T>(
  name: string,
  ask: () => Promise<T>,
  /** Whether it's this page's to keep: not if someone else has signed in meanwhile. */
  ours: (answer: T) => boolean = () => true
): Promise<T> => {
  try {
    const answer = await ask()
    appConnection.reached()
    if (ours(answer)) keep(name, answer).catch(() => undefined)
    return answer
  } catch (error) {
    // Taxa's own answer stands; a proxy's error page, with Taxa behind it down, is as good as none.
    if (sendOutcomeOf(error) !== SendOutcome.UNREACHABLE) throw error
    const last = await kept(name).catch(() => undefined)
    if (last === undefined) throw error
    appConnection.unreachable()
    return last as T
  }
}
