import { describe, expect, it } from "vite-plus/test"
import { placement } from "./Popover.tsx"

const WINDOW = 800

describe("placement", () => {
  it("goes below the trigger when it fits there", () => {
    expect(placement({ top: 100, bottom: 130 }, 300, WINDOW)).toEqual({ above: false, maxHeight: undefined })
  })

  it("goes above a trigger near the foot of the window, where it fits", () => {
    expect(placement({ top: 700, bottom: 730 }, 300, WINDOW)).toEqual({ above: true, maxHeight: undefined })
  })

  it("takes the side with more room, scrolling within it, when it fits neither", () => {
    expect(placement({ top: 500, bottom: 530 }, 700, WINDOW)).toEqual({ above: true, maxHeight: 486 })
    expect(placement({ top: 200, bottom: 230 }, 700, WINDOW)).toEqual({ above: false, maxHeight: 556 })
  })
})
