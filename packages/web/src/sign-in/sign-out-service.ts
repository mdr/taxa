import { AbstractService } from "../services/abstract-service.ts"
import type { StoreService } from "../store/store-service.ts"

export interface SignOutState {
  /** How many changes haven't been sent, while asking whether to sign out and lose them. */
  asking: number | undefined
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
  readonly #store: Pick<StoreService, "pull" | "state">
  readonly #signOut: () => Promise<void>
  readonly #forget: () => Promise<void>

  /**
   * `signOut` ends the session and forgets this device's copy; it rejects if
   * the server can't be reached. `forget` forgets the copy alone, as can be
   * done offline.
   */
  constructor(store: Pick<StoreService, "pull" | "state">, signOut: () => Promise<void>, forget: () => Promise<void>) {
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
    const unsent = this.#store.state.queue.length
    if (unsent === 0) await this.#go()
    else this.setState({ asking: unsent, problem: undefined })
  }

  readonly cancel = (): void => this.setState({ asking: undefined, problem: undefined })

  /** Signs out all the same, losing what's unsent. */
  readonly confirm = async (): Promise<void> => {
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
