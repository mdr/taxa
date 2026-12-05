import { AbstractService } from "../services/abstract-service.ts"

export interface ConnectionState {
  /** Whether the server answered the last time it was asked: a failed request is the evidence, not the browser's guess. */
  reachable: boolean
}

/** Whether the page can reach the server, so it can say when what it shows is only what was last kept. */
export class Connection extends AbstractService<ConnectionState> {
  constructor() {
    super({ reachable: true })
  }

  readonly reached = (): void => {
    if (!this.state.reachable) this.setState({ reachable: true })
  }

  readonly unreachable = (): void => {
    if (this.state.reachable) this.setState({ reachable: false })
  }
}

export const appConnection = new Connection()
