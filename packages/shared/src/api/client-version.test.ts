import { describe, expect, it } from "vite-plus/test"
import { ClientName, clientHeader, isOlder, parseClient, parseMinimums, requiredVersion } from "./client-version.ts"

describe("client header", () => {
  it("is written and read back, with or without a build", () => {
    expect(clientHeader({ name: ClientName.WEB, version: "0.17.0", build: "abc1234" })).toBe("web/0.17.0+abc1234")
    expect(parseClient("web/0.17.0+abc1234")).toEqual({ name: ClientName.WEB, version: "0.17.0", build: "abc1234" })
    expect(parseClient("cli/0.16.0")).toEqual({ name: ClientName.CLI, version: "0.16.0", build: undefined })
  })

  it("is nothing when missing, malformed or from a client Taxa doesn't know", () => {
    for (const header of [undefined, "", "curl/8.4.0", "web", "web/latest", "web/1.2"])
      expect(parseClient(header), String(header)).toBeUndefined()
  })
})

describe("isOlder", () => {
  it("compares numbers, not text", () => {
    expect(isOlder("0.9.0", "0.10.0")).toBe(true)
    expect(isOlder("0.16.0", "0.16.0")).toBe(false)
    expect(isOlder("1.0.0", "0.99.9")).toBe(false)
    expect(isOlder("0.16.1", "0.17.0")).toBe(true)
  })
})

describe("minimums", () => {
  it("are read from the setting, per client, and refuse nonsense", () => {
    expect(parseMinimums("web/0.17.0, cli/0.16.0")).toEqual({ web: "0.17.0", cli: "0.16.0" })
    expect(parseMinimums("")).toEqual({})
    expect(() => parseMinimums("web/soon")).toThrow(/isn't a client and version/)
    expect(() => parseMinimums("fax/1.0.0")).toThrow(/isn't a client and version/)
  })

  it("name the version needed only for a client of that kind that's older", () => {
    const minimums = parseMinimums("web/0.17.0")
    expect(requiredVersion(parseClient("web/0.16.0"), minimums)).toBe("0.17.0")
    expect(requiredVersion(parseClient("web/0.17.0"), minimums)).toBeUndefined()
    expect(requiredVersion(parseClient("cli/0.1.0"), minimums)).toBeUndefined()
    expect(requiredVersion(undefined, minimums)).toBeUndefined()
  })
})
