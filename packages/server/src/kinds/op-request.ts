import type { z } from "zod"
import { ProblemType } from "@taxa/shared/api/problem"
import { Refusal } from "@taxa/shared/kinds/operation"
import { ProblemError } from "../http/problem-error.ts"

/** A request checked against its operation's schema, with the schema's defaults filled in. */
export const checked = <Request>(schema: z.ZodType<Request>, request: unknown): Request => {
  const result = schema.safeParse(request)
  if (!result.success)
    throw new ProblemError(
      ProblemType.INVALID_REQUEST,
      result.error.issues.map(({ path, message }) => [path.join("."), message].filter(Boolean).join(": ")).join("; ")
    )
  return result.data
}

/** What a kind's pure rules come to, their refusals answered as problems. */
export const ruled = <Result>(rules: () => Result): Result => {
  try {
    return rules()
  } catch (error) {
    if (error instanceof Refusal) throw new ProblemError(error.type, error.message)
    throw error
  }
}

/** A record's name to start a sentence with: "that event" is "That event". */
export const sentenceOf = (name: string): string => name.charAt(0).toUpperCase() + name.slice(1)
