import { AbstractService } from "../services/abstract-service.ts"
import type { StoreService } from "../store/store-service.ts"

/** How many changes haven't been sent: "some" where what's kept on the device can't be read to count them. */
export type Unsent = number | "some"

export interface SignOutState {
  /** How many changes haven't been sent, while asking whether to sign out and lose them. */
  asking: Unsent | undefined
  /** Why it couldn't sign out. */
  problem: string | undefined
}

/** Signing out offline can't end the session: the page can't clear the cookie that holds it. */
export const OFFLINE_SIGN_OUT =
  "Can't sign out while Taxa can't reach the server. Try again once it can, or remove the offline copy from this device now."

/**
 * Signing out, which deletes what's kept on this device: what's unsent is
 * sent first, and if any can't be, they're asked whether to lose it
 * (docs/offline.md, "Signing in, offline").
 */
export class SignOutService extends AbstractService<SignOutState> {
  readonly #store: Pick<StoreService, "pull" | "unsent">
  readonly #signOut: () => Promise<void>
  readonly #forget: () => Promise<void>

  /**
   * `signOut` ends the session and forgets this device's copy; it rejects if
   * the server can't be reached. `forget` forgets the copy alone, as can be
   * done offline.
   */
  constructor(store: Pick<StoreService, "pull" | "unsent">, signOut: () => Promise<void>, forget: () => Promise<void>) {
    super({ asking: undefined, problem: undefined })
    this.#store = store
    this.#signOut = signOut
    this.#forget = forget
  }

  /** Offline, what's kept on this device is removed, though the session can't be ended till the server's reached. */
  readonly removeCopy = async (): Promise<void> => {
    this.setState({ asking: undefined, problem: undefined })
    await this.#forget()
  }

  readonly ask = async (): Promise<void> => {
    await this.#store.pull()
    const unsent = await this.#store.unsent()
    if (unsent === 0) await this.#go()
    else this.setState({ asking: unsent, problem: undefined })
  }

  readonly cancel = (): void => this.setState({ asking: undefined, problem: undefined })

  /** Signs out all the same, losing what's unsent. */
  readonly confirm = async (): Promise<void> => {
    const { asking } = this.state
    // Counted again, here and in other tabs: more made while asking are asked about, not lost unasked.
    const unsent = await this.#store.unsent()
    if (unsent !== 0 && (unsent === "some" ? asking !== "some" : typeof asking !== "number" || unsent > asking)) {
      this.setState({ asking: unsent })
      return
    }
    this.setState({ asking: undefined })
    await this.#go()
  }

  async #go(): Promise<void> {
    try {
      await this.#signOut()
    } catch {
      this.setState({ problem: OFFLINE_SIGN_OUT })
    }
  }
}
