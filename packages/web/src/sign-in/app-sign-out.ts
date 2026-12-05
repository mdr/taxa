import { forgetLocalDb } from "../local/app-local-db.ts"
import { appStore } from "../store/app-store.ts"
import { endSession } from "./sign-in.ts"
import { SignOutService } from "./sign-out-service.ts"

/** The page's signing out: the session ended, this device's copy forgotten, and a fresh start. */
export const appSignOut = new SignOutService(
  appStore,
  async () => {
    await endSession()
    await forgetLocalDb()
    globalThis.location.assign("/")
  },
  async () => {
    await forgetLocalDb()
    globalThis.location.assign("/")
  }
)
