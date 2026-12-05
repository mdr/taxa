import { ProblemType } from "@taxa/shared/api/problem"
import { TaxaApiError } from "@taxa/shared/api/taxa-client"
import { describe, expect, it } from "vite-plus/test"
import { SendOutcome, sendOutcomeOf } from "./send-outcome.ts"

const taxa = (status: number, type: ProblemType): TaxaApiError => new TaxaApiError(status, { type, message: "" })
const notTaxa = (status: number): TaxaApiError =>
  new TaxaApiError(status, { type: ProblemType.INVALID_REQUEST, message: `The server answered ${status}.` }, false)

describe("what's done with a change the server didn't take", () => {
  it("tries again when there's no answer, or not Taxa's, whatever its status", () => {
    expect(
      [new TypeError("Failed to fetch"), notTaxa(401), notTaxa(403), notTaxa(404), notTaxa(429), notTaxa(500)].map(
        sendOutcomeOf
      )
    ).toEqual(Array(6).fill(SendOutcome.UNREACHABLE))
    expect(sendOutcomeOf(taxa(503, ProblemType.INVALID_REQUEST))).toBe(SendOutcome.UNREACHABLE)
  })

  it("goes by Taxa's own problem otherwise", () => {
    expect(
      [
        taxa(500, ProblemType.INVALID_REQUEST),
        taxa(401, ProblemType.UNAUTHENTICATED),
        taxa(426, ProblemType.CLIENT_TOO_OLD),
        taxa(409, ProblemType.VERSION_CONFLICT),
        taxa(404, ProblemType.NOT_FOUND),
        taxa(400, ProblemType.INVALID_REQUEST)
      ].map(sendOutcomeOf)
    ).toEqual([
      SendOutcome.FAILED,
      SendOutcome.SIGNED_OUT,
      SendOutcome.TOO_OLD,
      SendOutcome.MOOT,
      SendOutcome.PARK,
      SendOutcome.PARK
    ])
  })
})
