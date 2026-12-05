import { describe, expect } from "vite-plus/test"
import { ClientName } from "@taxa/shared/api/client-version"
import { ProblemType } from "@taxa/shared/api/problem"
import { type TaxaApiError, TaxaClient } from "@taxa/shared/api/taxa-client"
import { expectProblem } from "../test-support/problems.ts"
import { useInProcessServer } from "../test-support/use-in-process-server.ts"

describe("client versions", () => {
  const it = useInProcessServer({ minimumClients: { web: "0.17.0" } })

  it("turn away a client older than its kind's minimum, saying what to do", async ({ server }) => {
    const matt = await server.user("Matt")
    const as = (name: ClientName, version: string): TaxaClient =>
      new TaxaClient({ baseUrl: server.httpUrl, apiKey: matt.secret, client: { name, version } })

    const problem = await expectProblem(as(ClientName.WEB, "0.16.0").me(), ProblemType.CLIENT_TOO_OLD)
    expect(problem.message).toContain("0.17.0 or newer is needed. Reload the page")
    const error = await as(ClientName.WEB, "0.16.9")
      .me()
      .catch((thrown: unknown) => thrown)
    expect((error as TaxaApiError).status).toBe(426)

    await as(ClientName.WEB, "0.17.0").me()
    await as(ClientName.CLI, "0.1.0").me()
  })

  it("let through a caller that doesn't say what it is", async ({ server }) => {
    const matt = await server.user("Matt")
    const response = await fetch(`${server.httpUrl}/api/me`, { headers: { authorization: `Bearer ${matt.secret}` } })
    expect(response.status).toBe(200)
  })
})
