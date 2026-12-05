import { TaxaApiError } from "@taxa/shared/api/taxa-client"
import { ProblemType } from "@taxa/shared/api/problem"
import { AbstractService } from "../services/abstract-service.ts"

/** The server turned this build away for being too old. */
export const isClientTooOld = (error: unknown): boolean =>
  error instanceof TaxaApiError && error.problem.type === ProblemType.CLIENT_TOO_OLD

interface UpdateState {
  /** The server wants a newer build than this one. */
  needed: boolean
}

class UpdateService extends AbstractService<UpdateState> {
  readonly #reload: () => void

  constructor(reload: () => void) {
    super({ needed: false })
    this.#reload = reload
  }

  /** Says so if the error is the server turning this build away. */
  noteFailure = (error: unknown): void => {
    if (isClientTooOld(error)) this.setState({ needed: true })
  }

  /** Loads the newest build; the page's data is the server's, so nothing is lost. */
  update = (): void => this.#reload()
}

export const appUpdate = new UpdateService(() => globalThis.location.reload())
