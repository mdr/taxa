import { realClock, type Clock } from "@taxa/shared/clock"
import type { Ms } from "@taxa/shared/units"

/** Below this, the device's clock is taken as right: the `Date` header counts only whole seconds. */
const TRUSTED_SKEW: Ms = 5000

/**
 * The device's clock, corrected by the `Date` header of the server's last
 * answer (docs/offline.md, "Time"): what's done offline is stamped with when
 * it was done by the server's reckoning, so a device clock that's hours out
 * doesn't move a completion to another day.
 */
export class ServerClock implements Clock {
  #offset: Ms = 0
  readonly #device: Clock

  constructor(device: Clock = realClock) {
    this.#device = device
  }

  readonly now = (): number => this.#device.now() + this.#offset
  readonly setTimeout = (callback: () => void, delay: Ms): unknown => this.#device.setTimeout(callback, delay)
  readonly clearTimeout = (handle: unknown): void => this.#device.clearTimeout(handle)

  /** An answer from the server: its `Date` header, if it can be read, sets how far out the device is. */
  readonly heard = (response: Response): void => {
    const server = Date.parse(response.headers.get("date") ?? "")
    if (Number.isNaN(server)) return
    const offset = server - this.#device.now()
    this.#offset = Math.abs(offset) < TRUSTED_SKEW ? 0 : offset
  }

  /** `fetch`, noting the time of each answer. */
  readonly fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const response = await fetch(input, init)
    this.heard(response)
    return response
  }
}

/** The page's clock, by the server's reckoning. */
export const serverClock = new ServerClock()
