import { describe, expect, it } from "vite-plus/test"
import { placeLink, PlaceLinkKind } from "./place-link.ts"

const MAPS = "https://www.google.com/maps/search/?api=1&query="

describe("placeLink", () => {
  it("searches Google Maps for an address, or anything else without a web address", () => {
    expect(placeLink("12 High St, Edinburgh")).toEqual({
      kind: PlaceLinkKind.MAP,
      href: `${MAPS}12%20High%20St%2C%20Edinburgh`
    })
    expect(placeLink("Room 3")).toEqual({ kind: PlaceLinkKind.MAP, href: `${MAPS}Room%203` })
    expect(placeLink("meet.google.com/abc")?.kind).toBe(PlaceLinkKind.MAP)
    expect(placeLink("http://")?.kind).toBe(PlaceLinkKind.MAP)
  })

  it("links to a web address in the place instead, the first, without the stop after it", () => {
    expect(placeLink("https://zoom.us/j/1")).toEqual({ kind: PlaceLinkKind.WEB, href: "https://zoom.us/j/1" })
    expect(placeLink("Zoom https://zoom.us/j/1.")).toEqual({ kind: PlaceLinkKind.WEB, href: "https://zoom.us/j/1" })
    expect(placeLink("HTTPS://X.example/a")).toEqual({ kind: PlaceLinkKind.WEB, href: "HTTPS://X.example/a" })
  })

  it("gives no link for a place too long for Maps to take", () => {
    expect(placeLink("é".repeat(1000))).toBeUndefined()
  })
})
