import { describe, expect, it } from "vite-plus/test"
import { OFFLINE_SIGN_OUT, SignOutService, type Unsent } from "./sign-out-service.ts"

/** A store with this many changes still unsent after a pull, and a sign-out that works or doesn't. */
const setUp = (
  unsent: Unsent,
  reachable = true
): { service: SignOutService; signedOut: string[]; forgot: string[]; counted: { unsent: Unsent } } => {
  const forgot: string[] = []
  const signedOut: string[] = []
  const counted = { unsent }
  const store = {
    pull: () => Promise.resolve(),
    unsent: () => Promise.resolve(counted.unsent)
  }
  const service = new SignOutService(
    store,
    () => {
      if (!reachable) return Promise.reject(new TypeError("Failed to fetch"))
      signedOut.push("signed out")
      return Promise.resolve()
    },
    () => {
      forgot.push("copy removed")
      return Promise.resolve()
    }
  )
  return { service, signedOut, forgot, counted }
}

describe("SignOutService", () => {
  it("signs out at once with nothing unsent", async () => {
    const { service, signedOut } = setUp(0)
    await service.ask()
    expect(signedOut).toEqual(["signed out"])
    expect(service.state.asking).toBeUndefined()
  })

  it("asks first when changes can't be sent, and signs out only if told to", async () => {
    const { service, signedOut } = setUp(3)
    await service.ask()
    expect(service.state.asking).toBe(3)
    service.cancel()
    expect([service.state.asking, signedOut]).toEqual([undefined, []])
    await service.ask()
    await service.confirm()
    expect(signedOut).toEqual(["signed out"])
  })

  it("says it can't sign out while the server can't be reached", async () => {
    const { service } = setUp(0, false)
    await service.ask()
    expect(service.state.problem).toBe(OFFLINE_SIGN_OUT)
  })

  it("removes the copy on the device when asked, offline", async () => {
    const { service, forgot } = setUp(0, false)
    await service.ask()
    await service.removeCopy()
    expect([forgot, service.state.problem]).toEqual([["copy removed"], undefined])
  })

  it("asks again, rather than signing out, if more changes were made while it asked", async () => {
    const { service, signedOut, counted } = setUp(1)
    await service.ask()
    counted.unsent = 2
    await service.confirm()
    expect([service.state.asking, signedOut]).toEqual([2, []])
    await service.confirm()
    expect(signedOut).toEqual(["signed out"])
  })

  it("asks, as about some changes, when it can't count those kept on the device", async () => {
    const { service, signedOut } = setUp("some")
    await service.ask()
    expect([service.state.asking, signedOut]).toEqual(["some", []])
    await service.confirm()
    expect(signedOut).toEqual(["signed out"])
  })
})
