import { expect, type Page } from "@playwright/test"

/** The texts kept in the device's drafts store, read straight from IndexedDB. */
const keptTexts = (page: Page): Promise<string[]> =>
  page.evaluate(async () => {
    const name = (await indexedDB.databases()).find((db) => db.name?.startsWith("taxa-"))?.name
    if (name === undefined) return []
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const opening = indexedDB.open(name)
      opening.onsuccess = (): void => resolve(opening.result)
      opening.onerror = (): void => reject(new Error(String(opening.error)))
    })
    const kept = await new Promise<{ text: string }[]>((resolve, reject) => {
      const reading = db.transaction("drafts").objectStore("drafts").getAll()
      reading.onsuccess = (): void => resolve(reading.result as { text: string }[])
      reading.onerror = (): void => reject(new Error(String(reading.error)))
    })
    db.close()
    // Notes are kept with what they began from, as JSON: their text is what was written.
    const written = (text: string): string => {
      try {
        const parsed = JSON.parse(text) as { text?: unknown }
        return typeof parsed.text === "string" ? parsed.text : text
      } catch {
        return text
      }
    }
    return kept.map(({ text }) => written(text)).sort()
  })

/** The device comes to keep these drafts, and only these: what's written and not yet saved. */
export const expectDraftsKept = async (page: Page, texts: string[]): Promise<void> => {
  await expect.poll(() => keptTexts(page), "drafts kept on the device").toEqual([...texts].sort())
}
