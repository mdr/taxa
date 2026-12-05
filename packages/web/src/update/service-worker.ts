/// <reference types="vite-plugin-pwa/client" />
import { registerSW } from "virtual:pwa-register"
import { appDrafts } from "../local/app-drafts.ts"
import { appLogger } from "../telemetry/app-telemetry.ts"
import { LOG_CODES } from "../telemetry/codes.ts"
import { appUpdate } from "./app-update.ts"

/** How often an open app asks whether there's a new version, besides on coming back into view. */
const CHECK_EVERY_MS = 60 * 60 * 1000

/**
 * Registers the service worker, which keeps the app's own files so it opens
 * with no network (never the API's answers), and keeps it up to date: it
 * checks for a new version on coming into view and hourly, and a new one
 * waits until no one's writing (UpdateService). A tab whose files are taken
 * over by another tab's update reloads too, so old code never runs against
 * new files.
 */
export const startServiceWorker = (): void => {
  if (!("serviceWorker" in navigator)) return
  const container = navigator.serviceWorker
  const hadWorker = Boolean(container.controller)
  let reloading = false
  container.addEventListener("controllerchange", () => {
    if (!hadWorker || reloading) return
    reloading = true
    void appDrafts.flush().then(() => globalThis.location.reload())
  })
  const takeWaiting = registerSW({
    immediate: true,
    onNeedRefresh: () => appUpdate.available("the service worker has a new version"),
    onRegisteredSW: (_url, registration) => {
      if (!registration) return
      const check = (): void => void registration.update().catch(() => undefined)
      document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "visible") check()
        else appUpdate.hidden()
      })
      setInterval(check, CHECK_EVERY_MS)
    },
    onRegisterError: (error: unknown) =>
      appLogger.warn(LOG_CODES.update.failed, "the service worker couldn't be registered", { error: String(error) })
  })
  appUpdate.useWorker(() => {
    reloading = true
    return takeWaiting(true)
  })
}
