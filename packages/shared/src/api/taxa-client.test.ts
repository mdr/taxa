import { describe, expect, it } from "vite-plus/test"
import { ProblemType } from "./problem.ts"
import { TaxaApiError, TaxaClient } from "./taxa-client.ts"

const answering = (status: number, body: string): TaxaClient =>
  new TaxaClient({ baseUrl: "", fetch: () => Promise.resolve(new Response(body, { status })) })

const refusal = (client: TaxaClient): Promise<unknown> => client.me().catch((error: unknown) => error)

describe("what the API answers when it won't", () => {
  it("is Taxa's problem, as it says", async () => {
    const error = await refusal(answering(404, JSON.stringify({ type: "NOT_FOUND", message: "No such task." })))
    expect(error).toMatchObject({ status: 404, fromTaxa: true, problem: { type: ProblemType.NOT_FOUND } })
  })

  it("is still Taxa's, with its message, when it's of a type this doesn't know", async () => {
    const error = await refusal(answering(422, JSON.stringify({ type: "SOMETHING_NEW", message: "Not like that." })))
    expect(error).toBeInstanceOf(TaxaApiError)
    expect(error).toMatchObject({ status: 422, fromTaxa: true, problem: { message: "Not like that." } })
  })

  it("isn't Taxa's when it's not a problem at all, such as a proxy's page", async () => {
    const error = await refusal(answering(403, "<html>Forbidden</html>"))
    expect(error).toMatchObject({ status: 403, fromTaxa: false })
  })
})
