import { describe, expect } from "vite-plus/test"
import { ProblemType } from "@taxa/shared/api/problem"
import type { CreateTaskRequest } from "@taxa/shared/tasks/task-requests"
import { OPENAPI_PATH } from "../app.ts"
import { expectProblem } from "../test-support/problems.ts"
import { useInProcessServer } from "../test-support/use-in-process-server.ts"

interface JsonSchema {
  $ref?: string
  type?: string | string[]
  properties?: Record<string, JsonSchema>
  additionalProperties?: boolean | JsonSchema
  items?: JsonSchema
  anyOf?: JsonSchema[]
  oneOf?: JsonSchema[]
  allOf?: JsonSchema[]
}

interface OpenApi {
  paths: Record<string, Record<string, { requestBody?: { content: Record<string, { schema: JsonSchema }> } }>>
  components?: { schemas?: Record<string, JsonSchema> }
}

/** Where in a request body an object would accept fields it doesn't name. */
const lenientObjects = (spec: OpenApi, schema: JsonSchema, at: string, seen: Set<string>): string[] => {
  if (schema.$ref) {
    if (seen.has(schema.$ref)) return []
    seen.add(schema.$ref)
    const name = schema.$ref.replace("#/components/schemas/", "")
    return lenientObjects(spec, spec.components?.schemas?.[name] ?? {}, name, seen)
  }
  const isObject = schema.type === "object" || schema.properties !== undefined
  const here = isObject && schema.properties !== undefined && schema.additionalProperties !== false ? [at] : []
  const inside = [
    ...Object.entries(schema.properties ?? {}).map(([key, child]) => lenientObjects(spec, child, `${at}.${key}`, seen)),
    schema.items ? lenientObjects(spec, schema.items, `${at}[]`, seen) : [],
    ...[...(schema.anyOf ?? []), ...(schema.oneOf ?? []), ...(schema.allOf ?? [])].map((each) =>
      lenientObjects(spec, each, at, seen)
    )
  ]
  return [...here, ...inside.flat()]
}

describe("request bodies", () => {
  const it = useInProcessServer()

  it("name every field they accept, so a field the server doesn't know is refused, not ignored", async ({ server }) => {
    const spec = (await (await fetch(`${server.httpUrl}${OPENAPI_PATH}`)).json()) as OpenApi
    const lenient = Object.entries(spec.paths).flatMap(([path, operations]) =>
      Object.entries(operations).flatMap(([method, operation]) =>
        Object.values(operation.requestBody?.content ?? {}).flatMap(({ schema }) =>
          lenientObjects(spec, schema, `${method.toUpperCase()} ${path}`, new Set())
        )
      )
    )
    expect(lenient).toEqual([])
  })

  it("refuse a field the server doesn't know, saying which", async ({ server }) => {
    const matt = await server.user("Matt")
    await matt.addDomain("Personal", "M")
    const misnamed = { title: "Renew the TV licence", domain: "M", estimate: 30 } as CreateTaskRequest

    const problem = await expectProblem(matt.client.createTask(misnamed), ProblemType.INVALID_REQUEST)
    expect(problem.message).toContain("estimate")
    expect(await matt.client.tasks()).toEqual([])
  })
})
