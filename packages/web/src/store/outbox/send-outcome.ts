import { ProblemType } from "@taxa/shared/api/problem"
import { TaxaApiError } from "@taxa/shared/api/taxa-client"

/** What to do with an operation the server didn't take (docs/offline.md, "Retries"). */
export enum SendOutcome {
  /** No answer, or not Taxa's: try again later, for as long as it takes. */
  UNREACHABLE = "UNREACHABLE",
  /** The server failed: try again, five times, then park it. */
  FAILED = "FAILED",
  /** Signed out: stop, keeping everything, till they sign in. */
  SIGNED_OUT = "SIGNED_OUT",
  /** This build is too old: stop, keeping everything, till it's updated. */
  TOO_OLD = "TOO_OLD",
  /** The world moved on (a repeat already done, an undo of what's changed since): drop it, and say so, unless something's written in it. */
  MOOT = "MOOT",
  /** A rule, a record gone, or a bug: keep it, with the reason, to try again or discard. */
  PARK = "PARK"
}

/** How many times the server may fail an operation before it's parked, so the rest can go. */
export const MOST_FAILURES = 5

const GATEWAY = new Set([502, 503, 504])

export const sendOutcomeOf = (error: unknown): SendOutcome => {
  // Not Taxa's answer (a proxy's page, say) is as good as none.
  if (!(error instanceof TaxaApiError) || !error.fromTaxa || GATEWAY.has(error.status)) return SendOutcome.UNREACHABLE
  if (error.status >= 500) return SendOutcome.FAILED
  switch (error.problem.type) {
    case ProblemType.UNAUTHENTICATED:
      return SendOutcome.SIGNED_OUT
    case ProblemType.CLIENT_TOO_OLD:
      return SendOutcome.TOO_OLD
    case ProblemType.VERSION_CONFLICT:
      return SendOutcome.MOOT
    case ProblemType.INVALID_REQUEST:
    case ProblemType.FORBIDDEN:
    case ProblemType.NOT_FOUND:
    case ProblemType.PREFIX_TAKEN:
    case ProblemType.SESSION_OPEN:
    case ProblemType.CURSOR_TOO_OLD:
      return SendOutcome.PARK
  }
}

/** The status the server would answer a problem with, for a refusal made on the device. */
export const statusOf = (type: ProblemType): number => {
  switch (type) {
    case ProblemType.UNAUTHENTICATED:
      return 401
    case ProblemType.FORBIDDEN:
      return 403
    case ProblemType.NOT_FOUND:
      return 404
    case ProblemType.VERSION_CONFLICT:
    case ProblemType.PREFIX_TAKEN:
    case ProblemType.SESSION_OPEN:
      return 409
    case ProblemType.CURSOR_TOO_OLD:
      return 410
    case ProblemType.CLIENT_TOO_OLD:
      return 426
    case ProblemType.INVALID_REQUEST:
      return 400
  }
}
