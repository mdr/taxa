import { createMiddleware } from "hono/factory"
import { ProblemType } from "@taxa/shared/api/problem"
import {
  CLIENT_HEADER,
  ClientName,
  parseClient,
  requiredVersion,
  type ClientMinimums
} from "@taxa/shared/api/client-version"
import { LOG_CODES, type ServerLogger } from "../telemetry/log.ts"
import { ProblemError } from "./problem-error.ts"

const REMEDY: Record<ClientName, string> = {
  [ClientName.WEB]: "Reload the page to get the new version.",
  [ClientName.CLI]: "Upgrade taxa."
}

/** Answers 426 to a client older than the minimum for its kind; one that doesn't say what it is gets through. */
export const clientMinimum = (minimums: ClientMinimums, logger: ServerLogger): ReturnType<typeof createMiddleware> =>
  createMiddleware(async (context, next) => {
    const client = parseClient(context.req.header(CLIENT_HEADER))
    const required = requiredVersion(client, minimums)
    if (client && required) {
      logger.info(LOG_CODES.request.clientTooOld, "turned away a client that's too old", {
        client: client.name,
        version: client.version,
        required
      })
      throw new ProblemError(
        ProblemType.CLIENT_TOO_OLD,
        `This ${client.name} client (${client.version}) is too old: ${required} or newer is needed. ${REMEDY[client.name]}`
      )
    }
    await next()
  })
