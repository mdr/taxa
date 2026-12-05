import { useEffect, useRef, useState } from "react"
import { notesEditorTestIds } from "./NotesEditorTestIds.ts"
import { MarkdownEditor, type EditorKeyContext, type MarkdownEditorHandle } from "./editor/MarkdownEditor.tsx"
import { NotesDraftService } from "./notes-draft-service.ts"
import { appDrafts } from "../local/app-drafts.ts"
import { localNotesModeStore } from "./notes-mode.ts"
import { useServiceState } from "../services/service-hooks.ts"
import { appAnalytics } from "../telemetry/app-telemetry.ts"
import { FocusTarget, useFocusRequested, useShortcutActions } from "../shortcuts/shortcut-service.ts"

/** Escape and ⌘Enter leave the notes, which saves them. */
const leaveOnKey = (event: KeyboardEvent, { blur }: EditorKeyContext): boolean => {
  if (event.key !== "Escape" && !(event.key === "Enter" && (event.metaKey || event.ctrlKey))) return false
  blur()
  return true
}

/**
 * Notes, edited formatted or as Markdown, and saved as Markdown when you
 * leave them. Opening notes an agent wrote never rewrites them; only an edit does.
 */
export const NotesEditor = ({
  notes,
  save,
  draftKey
}: {
  notes: string
  /** Saves the notes, as changed from `base`: what's returned once it's kept, or undefined if it wasn't. */
  save: (notes: string, base: string) => Promise<unknown>
  /** What unsaved notes are kept under across a reload: `notes:<record id>`. */
  draftKey: string
}) => {
  const [draft] = useState(
    () => new NotesDraftService(notes, save, localNotesModeStore, appAnalytics, { drafts: appDrafts, key: draftKey })
  )
  const mode = useServiceState(draft, (state) => state.mode)
  const source = useServiceState(draft, (state) => state.source)
  const shown = useServiceState(draft, (state) => state.shown)
  const writing = useServiceState(draft, (state) => state.writing)
  const field = useRef<MarkdownEditorHandle>(null)

  const { focusTaken } = useShortcutActions()
  const focusWanted = useFocusRequested(FocusTarget.NOTES)
  useEffect(() => {
    if (!focusWanted) return
    field.current?.focus()
    focusTaken()
  }, [focusWanted, focusTaken])
  useEffect(() => draft.dispose, [draft])
  useEffect(() => draft.receive(notes), [draft, notes])

  return (
    <MarkdownEditor
      ref={field}
      label="Notes"
      placeholder="Add notes…"
      modeTitle="Write the notes as Markdown"
      mode={mode}
      shown={shown}
      source={source}
      // Spelling's marked while writing, not over notes that are only being read.
      spellCheck={writing}
      testIds={notesEditorTestIds}
      track="NotesEditor"
      onWrite={draft.write}
      onWriteSource={draft.writeSource}
      onSwitchMode={draft.switchMode}
      onFocus={draft.startWriting}
      onBlur={draft.finishWriting}
      onFollowLink={draft.followedLink}
      onKey={leaveOnKey}
    />
  )
}
