import { isIsoDate, isIsoTime, type IsoDate } from "@taxa/shared/dates/plain-date"
import { Firmness, WhenKind, type CreateEventRequest, type EventWhen } from "@taxa/shared/events/event"

/** When an event is, as a form holds it: empty strings for what's not filled in. */
export interface WhenDraft {
  kind: WhenKind
  /** At a time: its day. Whole days: the first. */
  date: IsoDate
  start: string
  end: string
  /** Whole days: the last, or empty for a single day. */
  until: string
}

/** An event being written, as its form holds it: empty strings for what's not filled in. */
export interface EventDraft extends WhenDraft {
  title: string
  firmness: Firmness
  /** The domain's id, or none to leave it to the server, when there's only one. */
  domain: string | undefined
  place: string
  notes: string
}

export const newDraft = (today: IsoDate, domain: string | undefined): EventDraft => ({
  title: "",
  kind: WhenKind.TIME,
  date: today,
  start: "",
  end: "",
  until: "",
  firmness: Firmness.FIRM,
  domain,
  place: "",
  notes: ""
})

/** The request a draft makes; or, if it can't be added yet, why, or nothing if it's just not finished. */
export type Drafted = { request: CreateEventRequest } | { problem: string | undefined }

/** A when as a form holds it, to change. */
export const whenDraftOf = (when: EventWhen): WhenDraft =>
  when.kind === WhenKind.TIME
    ? { kind: when.kind, date: when.date, start: when.start, end: when.end ?? "", until: "" }
    : { kind: when.kind, date: when.from, start: "", end: "", until: when.to === when.from ? "" : when.to }

/** The when a draft makes; or, if it can't be one yet, why, or nothing if it's just not finished. */
export const whenDrafted = (draft: WhenDraft): EventWhen | { problem: string | undefined } => {
  if (!isIsoDate(draft.date)) return { problem: undefined }
  if (draft.kind === WhenKind.DAYS) {
    if (draft.until === "") return { kind: WhenKind.DAYS, from: draft.date, to: draft.date }
    if (!isIsoDate(draft.until)) return { problem: undefined }
    if (draft.until < draft.date) return { problem: "The last day should be on or after the first." }
    return { kind: WhenKind.DAYS, from: draft.date, to: draft.until }
  }
  if (!isIsoTime(draft.start)) return { problem: undefined }
  if (draft.end === "") return { kind: WhenKind.TIME, date: draft.date, start: draft.start }
  if (!isIsoTime(draft.end)) return { problem: undefined }
  if (draft.end <= draft.start) return { problem: "It should end after it starts, on the same day." }
  return { kind: WhenKind.TIME, date: draft.date, start: draft.start, end: draft.end }
}

export const drafted = (draft: EventDraft): Drafted => {
  const when = whenDrafted(draft)
  if ("problem" in when) return when
  const title = draft.title.trim()
  if (title === "") return { problem: undefined }
  const place = draft.place.trim()
  const notes = draft.notes.trim()
  return {
    request: {
      title,
      when,
      firmness: draft.firmness,
      ...(draft.domain === undefined ? {} : { domain: draft.domain }),
      ...(place === "" ? {} : { place }),
      ...(notes === "" ? {} : { notes })
    }
  }
}
