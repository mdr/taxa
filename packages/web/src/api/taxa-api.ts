import { ClientName } from "@taxa/shared/api/client-version"
import webPackage from "../../package.json"
import { browserTimeZone } from "../dates/browser-time-zone.ts"
import { TaxaClient } from "@taxa/shared/api/taxa-client"
import { apiBase } from "./api-base.ts"
import { serverClock } from "./server-clock.ts"
import { ownChanges } from "../tasks/changes/own-changes.ts"

/** The commit this build was made from, when the Nix build says. */
const built: unknown = import.meta.env["VITE_TAXA_BUILD"]
const builtAs = typeof built === "string" ? built : undefined

/** Whose page this is, once it's known: requests as anyone else are refused. */
let pagePerson: string | undefined

/** The page is this person's: what it sends and keeps is for them alone. */
export const expectPerson = (id: string): void => {
  pagePerson = id
}

/** Whether an answer about who's signed in is about this page's person, or the page doesn't know yet. */
export const isPagePerson = (id: string): boolean => pagePerson === undefined || pagePerson === id

/** The page signs in as the development login, so it sends no API key. */
export const taxaApi = new TaxaClient({
  baseUrl: apiBase(),
  timeZone: browserTimeZone,
  client: { name: ClientName.WEB, version: webPackage.version, build: builtAs },
  changed: ownChanges.note,
  fetch: serverClock.fetch,
  timeout: 30_000,
  person: () => pagePerson
})
