import { TaxaApiError } from "@taxa/shared/api/taxa-client"
import { ProblemType } from "@taxa/shared/api/problem"
import { SIGN_IN_OUTCOME_PARAM, SIGN_IN_PATH, SIGN_OUT_PATH, SignInOutcome } from "@taxa/shared/identity/sign-in"
import { apiBase } from "../api/api-base.ts"

/** Taxa itself turned the page away for not being signed in. A 401 from anything else, a proxy say, means Taxa can't be reached, not that this person is signed out. */
export const isSignedOut = (error: unknown): boolean =>
  error instanceof TaxaApiError && error.status === 401 && error.problem.type === ProblemType.UNAUTHENTICATED

/** Where to start signing in, to come back to this page, without what the last try said. */
export const signInHref = (path: string, search: string): string => {
  const query = new URLSearchParams(search)
  query.delete(SIGN_IN_OUTCOME_PARAM)
  const rest = query.size > 0 ? `?${query}` : ""
  return `${apiBase()}${SIGN_IN_PATH}?then=${encodeURIComponent(`${path}${rest}`)}`
}

/** What the last try at signing in said, if it didn't work. */
const PROBLEMS: Record<string, string> = {
  [SignInOutcome.NOT_KNOWN]:
    "Taxa doesn't know that account. Sign in with one it does, or ask whoever runs Taxa to add you.",
  [SignInOutcome.FAILED]: "Signing in didn't work. Try again."
}

export const signInProblem = (search: string): string | undefined =>
  PROBLEMS[new URLSearchParams(search).get(SIGN_IN_OUTCOME_PARAM) ?? ""]

/** Ends this browser's session; rejects if the server can't be reached to end it. */
export const endSession = async (): Promise<void> => {
  const answer = await fetch(`${apiBase()}${SIGN_OUT_PATH}`, {
    method: "POST",
    credentials: "include",
    // As long as any request waits: past that, it's taken as unreachable.
    signal: AbortSignal.timeout(30_000)
  })
  if (!answer.ok && answer.status !== 401) throw new Error(`signing out answered ${answer.status}`)
}
