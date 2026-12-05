import { CHANGED_EVENT, CHANGES_STREAM_PATH, HELLO_EVENT } from "@taxa/shared/api/changes"

/** Following the changes someone can see, as a browser does, counting those told of. */
export class ChangeStream {
  readonly #abort: AbortController
  /** All it's been sent, as events can arrive split. */
  #sent = ""

  private constructor(abort: AbortController) {
    this.#abort = abort
  }

  /** Following, once the server has said so. */
  static async follow(httpUrl: string, secret: string): Promise<ChangeStream> {
    const abort = new AbortController()
    const response = await fetch(`${httpUrl}${CHANGES_STREAM_PATH}`, {
      headers: { authorization: `Bearer ${secret}` },
      signal: abort.signal
    })
    if (!response.ok || !response.body) throw new Error(`couldn't follow changes: ${response.status}`)
    const stream = new ChangeStream(abort)
    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
    const first = await reader.read()
    stream.#count(first.value ?? "")
    void stream.#readOn(reader)
    return stream
  }

  /** How many changes it's been told of so far. */
  get heard(): number {
    return this.#sent.split(`event: ${CHANGED_EVENT}\n`).length - 1
  }

  /** What the server said first: its build and the log's head. */
  get hello(): unknown {
    const data = new RegExp(`event: ${HELLO_EVENT}\ndata: (.*)\n`).exec(this.#sent)?.[1]
    return data === undefined ? undefined : (JSON.parse(data) as unknown)
  }

  close(): void {
    this.#abort.abort()
  }

  async #readOn(reader: ReadableStreamDefaultReader<string>): Promise<void> {
    try {
      for (;;) {
        const { value, done } = await reader.read()
        if (done) return
        this.#count(value)
      }
    } catch {
      // Closed.
    }
  }

  #count(text: string): void {
    this.#sent += text
  }
}
