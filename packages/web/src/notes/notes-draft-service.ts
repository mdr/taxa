import { mergeText } from "@taxa/shared/kinds/text-merge"
import { normaliseNotes } from "./notes-markdown.ts"
import { NotesMode, type NotesModeStore } from "./notes-mode.ts"
import { AbstractService } from "../services/abstract-service.ts"
import type { Drafts } from "../local/drafts.ts"
import type { Analytics } from "../telemetry/analytics.ts"
import { ANALYTICS_CODES } from "../telemetry/codes.ts"

/** Where a record's unsaved notes are kept, and under what. */
export interface KeptDraft {
  drafts: Drafts
  key: string
}

/** Notes for the formatted editor to show in place of what it has: a new object each time. */
interface ShownNotes {
  notes: string
}

export interface NotesDraftState {
  mode: NotesMode
  /** The notes as last saved or received, normalised. */
  saved: string
  /** The notes as now written, normalised. */
  draft: string
  /** The Markdown field's text, as typed. */
  source: string
  /** Whether the person is in the notes, so changes from elsewhere wait. */
  writing: boolean
  shown: ShownNotes
}

interface NotesDraftActions {
  startWriting: () => void
  /** Saves what was written, on leaving the notes. */
  finishWriting: () => void
  /** The formatted editor's notes, as Markdown. */
  write: (notes: string) => void
  /** The Markdown field's text. */
  writeSource: (text: string) => void
  /** The notes as the server now has them. */
  receive: (notes: string) => void
  switchMode: () => void
  /** Saves what was written, on leaving the page. */
  dispose: () => void
}

/** Where a kept draft's base was kept, beside it, before both were kept together. */
const baseKey = (key: string): string => `${key}:base`

/** This page, among others open on the same notes: a draft it kept, it alone forgets. */
const PAGE = crypto.randomUUID()

/** A draft as kept: what's written, what it began from, and which page wrote it. Empty notes are kept too. */
interface KeptNotes {
  text: string
  base: string
  page: string
}

const read = (kept: string | undefined, oldBase: string | undefined): KeptNotes | undefined => {
  if (kept === undefined) return undefined
  try {
    const parsed = JSON.parse(kept) as Partial<KeptNotes>
    if (typeof parsed.text === "string" && typeof parsed.base === "string")
      return { text: parsed.text, base: parsed.base, page: parsed.page ?? "" }
  } catch {
    // Kept as it used to be: the text alone.
  }
  return { text: kept, base: oldBase ?? "", page: "" }
}

/**
 * One task's notes being written: saved as Markdown when you leave them, and
 * only if they changed, so opening notes an agent wrote never rewrites them.
 */
export class NotesDraftService extends AbstractService<NotesDraftState> implements NotesDraftActions {
  readonly #save: (notes: string, base: string) => Promise<unknown>
  readonly #modes: NotesModeStore
  readonly #analytics: Analytics
  readonly #kept: KeptDraft | undefined
  /** The draft when the person went into the notes, to tell whether they wrote anything. */
  #draftOnEntering = ""
  /** The notes as saved when the draft began: what's written is merged with changes made since. */
  #base: string

  /** `kept`: where unsaved notes are kept across a reload; brought back and saved if they were left there. */
  constructor(
    notes: string,
    save: (notes: string, base: string) => Promise<unknown>,
    modes: NotesModeStore,
    analytics: Analytics,
    kept?: KeptDraft
  ) {
    const saved = normaliseNotes(notes)
    super({ mode: modes.load(), saved, draft: saved, source: saved, writing: false, shown: { notes: saved } })
    this.#save = save
    this.#modes = modes
    this.#analytics = analytics
    this.#kept = kept
    this.#base = saved
    if (kept)
      void Promise.all([kept.drafts.recall(kept.key), kept.drafts.recall(baseKey(kept.key))]).then(([text, base]) =>
        this.#bringBack(read(text, base))
      )
  }

  /** Notes written and not saved before the page went: finished now, as leaving them would have, merged with changes since. */
  readonly #bringBack = (kept: KeptNotes | undefined): void => {
    if (kept === undefined || this.state.writing) return
    this.#base = normaliseNotes(kept.base)
    const notes = normaliseNotes(kept.text)
    this.setState({ draft: notes, source: notes, shown: { notes } })
    // Saved now as this page's: forgotten once it's safely queued.
    this.#keep()
    this.#saveDraft()
  }

  readonly startWriting = (): void => {
    this.#draftOnEntering = this.state.draft
    if (!this.state.writing) this.#base = this.state.saved
    this.setState({ writing: true })
  }

  readonly finishWriting = (): void => {
    const { draft, saved, mode } = this.state
    this.setState({ writing: false })
    if (draft === this.#draftOnEntering && draft !== saved) {
      // Nothing written, so a change received meanwhile isn't overwritten: it's shown.
      this.#base = saved
      this.setState({ draft: saved, source: saved, shown: { notes: saved } })
      this.#keep()
      return
    }
    this.#saveDraft()
    if (mode === NotesMode.MARKDOWN) this.setState({ source: this.state.draft })
  }

  readonly write = (notes: string): void => {
    // The editor reports its text as it's made, before anything's written: that's no change, and keeps a draft.
    if (notes === this.state.draft) return
    this.setState({ draft: notes })
    this.#keep()
    // Ticking a checklist item doesn't put you in the notes, so there's no leaving to wait for.
    if (!this.state.writing) this.#saveDraft()
  }

  readonly writeSource = (text: string): void => {
    this.setState({ source: text, draft: normaliseNotes(text) })
    this.#keep()
  }

  readonly receive = (notes: string): void => {
    const incoming = normaliseNotes(notes)
    if (incoming === this.state.saved) return
    this.setState({ saved: incoming })
    if (this.state.writing) return
    this.#base = incoming
    this.setState({ draft: incoming, source: incoming, shown: { notes: incoming } })
  }

  /** A link in the notes has been followed, out of the app. */
  readonly followedLink = (): void =>
    this.#analytics.track(ANALYTICS_CODES.notes.linkFollowed, "followed a link in notes")

  readonly switchMode = (): void => {
    const mode = this.state.mode === NotesMode.RICH ? NotesMode.MARKDOWN : NotesMode.RICH
    if (mode === NotesMode.MARKDOWN) this.setState({ mode, source: this.state.draft })
    else this.setState({ mode, shown: { notes: this.state.draft } })
    this.#modes.save(mode)
    this.#analytics.track(ANALYTICS_CODES.notes.modeSwitched, "switched how notes are written", { mode })
  }

  readonly dispose = (): void => this.#saveDraft()

  /**
   * Saves the draft, merged with any change to the notes made since it began
   * (docs/offline.md, "Text"): changes to different paragraphs are both kept;
   * where both changed the same one, what was written here is.
   */
  #saveDraft(): void {
    const { saved } = this.state
    const draft =
      saved === this.#base ? this.state.draft : normaliseNotes(mergeText(this.#base, saved, this.state.draft).text)
    if (draft !== this.state.draft) this.setState({ draft, source: draft, shown: { notes: draft } })
    this.#base = draft
    if (draft === saved) {
      this.#keep()
      return
    }
    this.setState({ saved: draft })
    // Kept till the save is queued on the device, then forgotten, unless more's been written since.
    // Begun from what's saved, which the draft now includes: from any earlier, the server would merge that in again.
    void this.#save(draft, saved).then((made) => {
      if (made !== undefined && this.state.draft === draft) this.#forget()
    })
  }

  /** Keeps the notes while they differ from what's saved, with what they began from, and forgets them once they don't. */
  #keep(): void {
    if (!this.#kept) return
    const { draft, saved } = this.state
    if (draft === saved) this.#forget()
    else {
      const kept: KeptNotes = { text: draft, base: this.#base, page: PAGE }
      this.#kept.drafts.keep(this.#kept.key, JSON.stringify(kept))
      this.#kept.drafts.forget(baseKey(this.#kept.key))
    }
  }

  /** Forgets the kept draft if it's this page's: another page's, written meanwhile, is left for it. */
  #forget(): void {
    if (!this.#kept) return
    this.#kept.drafts.forgetIf(this.#kept.key, (kept) => read(kept, undefined)?.page === PAGE)
  }
}
