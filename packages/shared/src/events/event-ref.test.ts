import { describe, expect, it } from "vite-plus/test"
import { domainPrefix } from "../domains/domain.ts"
import { formatEventRef, parseEventLookup } from "./event-ref.ts"

describe("event refs", () => {
  it("are formatted prefix-E-number", () => {
    expect(formatEventRef(domainPrefix("H"), 7)).toBe("H-E7")
  })

  it.each(["H-E7", "h-e7", "WORK-E7", "E7", " e7 "])("read %j as event 7", (text) => {
    expect(parseEventLookup(text)).toEqual({ type: "NUMBER", number: 7 })
  })

  it("read a UUID as an id", () => {
    expect(parseEventLookup("0190A1B2-C3D4-7E5F-8A9B-0C1D2E3F4A5B")).toEqual({
      type: "ID",
      id: "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b"
    })
  })

  it.each(["", "H-E", "H-E0", "H-7", "7", "TOOLONG-E1", "H-E1.5", "HE7"])("reject %j", (text) => {
    expect(parseEventLookup(text)).toBeUndefined()
  })
})
