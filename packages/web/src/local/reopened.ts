/** Errors WebKit gives a transaction it aborted, or a connection it lost, as it suspends the app. */
const LOST = new Set(["AbortError", "InvalidStateError", "UnknownError"])

const lost = (error: unknown): boolean => error instanceof DOMException && LOST.has(error.name)

/**
 * A call on the device's database that, failing as a lost or closed
 * connection does, closes it (`reopen`) and runs once more, on a fresh one.
 */
export const reopenedOnce =
  <A extends unknown[], R>(call: (...args: A) => Promise<R>, reopen: () => void) =>
  async (...args: A): Promise<R> => {
    try {
      return await call(...args)
    } catch (error) {
      if (!lost(error)) throw error
      reopen()
      return await call(...args)
    }
  }
