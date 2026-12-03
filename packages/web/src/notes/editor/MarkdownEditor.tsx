import { EditorContent, useEditor, useEditorState, type Editor } from "@tiptap/react"
import { Placeholder } from "@tiptap/extensions"
import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type Ref } from "react"
import styles from "./MarkdownEditor.module.css"
import prose from "../prose.module.css"
import { NotesToolbar } from "../NotesToolbar.tsx"
import { LinkBar } from "../LinkBar.tsx"
import { LinkForm } from "../LinkForm.tsx"
import { isWebAddress } from "../link-address.ts"
import { applyLink, linkDraftAt, removeLink, type LinkDraft } from "../notes-links.ts"
import { documentToNotes, notesToDocument, NOTES_EXTENSIONS } from "../notes-markdown.ts"
import { NotesMode } from "../notes-mode.ts"
import { useRedrawRefs, useTaskRefLinks } from "../use-task-ref-links.ts"

/** The test ids of one editor's parts, so several can be on a page. */
interface MarkdownEditorTestIds {
  root: string
  editor: string
  markdownMode: string
  markdown: string
}

/** What whoever shows an editor can ask of it. */
export interface MarkdownEditorHandle {
  /** Puts the cursor in whichever field the mode shows. */
  focus: () => void
}

/** What a key's handler can do to the editor it was pressed in. */
export interface EditorKeyContext {
  /** The formatted editor, when that's where the key was pressed. */
  editor: Editor | undefined
  blur: () => void
  /** Does what Enter does in the formatted editor: a new paragraph, or the next list item. */
  pressEnter: () => void
}

interface MarkdownEditorProps {
  /** What's being written, for assistive technology: "Notes". */
  label: string
  placeholder: string
  modeTitle: string
  mode: NotesMode
  /** Markdown for the formatted editor to show in place of what it has: a new object each time. */
  shown: { notes: string }
  /** The Markdown field's text. */
  source: string
  spellCheck: boolean
  /** In a bordered box with its toolbar always showing, rather than blending into the page. */
  boxed?: boolean
  testIds: MarkdownEditorTestIds
  /** The component's name in its controls' `data-track`. */
  track: string
  /** The formatted editor's text, as Markdown. */
  onWrite: (markdown: string) => void
  onWriteSource: (text: string) => void
  onSwitchMode: () => void
  onFocus?: () => void
  onBlur?: () => void
  onFollowLink?: () => void
  /** A key pressed in either field; true if that dealt with it. */
  onKey: (event: KeyboardEvent, context: EditorKeyContext) => boolean
  ref?: Ref<MarkdownEditorHandle>
}

/** A textarea as tall as its text. */
const useAutoHeight = (text: string, least: number) => {
  const field = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => {
    const element = field.current
    if (!element) return
    element.style.height = "auto"
    element.style.height = `${Math.max(element.scrollHeight, least)}px`
  }, [text, least])
  return field
}

/**
 * Markdown, written formatted with a toolbar and links, or as its source.
 * What's written, and when it's saved, belong to whoever shows it.
 */
export const MarkdownEditor = (props: MarkdownEditorProps) => {
  const { label, placeholder, modeTitle, mode, shown, source, spellCheck, boxed = false, testIds, track, ref } = props
  const sourceField = useAutoHeight(source, boxed ? 62 : 120)
  const [linking, setLinking] = useState<LinkDraft | undefined>()
  // The editor's handlers are set once, so they reach what's current through these.
  const latest = useRef(props)
  latest.current = props
  const openLinkForm = useRef<() => void>(() => undefined)
  const current = useRef<Editor | undefined>(undefined)
  const pressingEnter = useRef(false)
  const refLinks = useTaskRefLinks({ editing: true, onFollow: () => latest.current.onFollowLink?.() })
  const editor = useEditor({
    extensions: [...NOTES_EXTENSIONS, refLinks, Placeholder.configure({ placeholder })],
    content: notesToDocument(shown.notes),
    shouldRerenderOnTransaction: false,
    editorProps: {
      attributes: {
        class: `${prose.prose} ${styles.prose}`,
        role: "textbox",
        "aria-multiline": "true",
        "aria-label": label,
        "data-testid": testIds.editor
      },
      handleKeyDown: (view, event) => {
        if (pressingEnter.current) return false
        if (event.key === "k" && (event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey) {
          event.preventDefault()
          openLinkForm.current()
          return true
        }
        return latest.current.onKey(event, {
          editor: current.current,
          blur: () => view.dom.blur(),
          pressEnter: () => {
            pressingEnter.current = true
            current.current?.commands.enter()
            pressingEnter.current = false
          }
        })
      },
      // A link isn't followed by a click, which places the cursor to edit it, but by ⌘-click.
      handleClick: (view, position, event) => {
        if (!(event.metaKey || event.ctrlKey)) return false
        const link = view.state.doc
          .resolve(position)
          .marks()
          .find((mark) => mark.type.name === "link")
        if (!link) return false
        const href = String(link.attrs["href"])
        if (isWebAddress(href)) window.open(href, "_blank", "noopener,noreferrer")
        else window.location.assign(href)
        latest.current.onFollowLink?.()
        return true
      }
    },
    onUpdate: ({ editor: updated }) => {
      // Hidden, it isn't what's being written.
      if (latest.current.mode === NotesMode.RICH) latest.current.onWrite(documentToNotes(updated.getJSON()))
    },
    onFocus: () => latest.current.onFocus?.(),
    onBlur: () => latest.current.onBlur?.()
  })
  current.current = editor

  useRedrawRefs(editor)
  openLinkForm.current = () => setLinking(linkDraftAt(editor))
  const linkHere = useEditorState({
    editor,
    selector: ({ editor: now }) =>
      now.isFocused && now.isActive("link") ? String(now.getAttributes("link")["href"] ?? "") : undefined
  })
  const closeLinkForm = (): void => {
    setLinking(undefined)
    editor.commands.focus()
  }

  useImperativeHandle(
    ref,
    () => ({
      focus: (): void => {
        if (mode === NotesMode.RICH) editor.commands.focus("end")
        else {
          const field = sourceField.current
          field?.focus()
          field?.setSelectionRange(field.value.length, field.value.length)
        }
      }
    }),
    [mode, editor, sourceField]
  )
  useEffect(() => {
    editor.view.dom.spellcheck = spellCheck
  }, [editor, spellCheck])
  useEffect(() => {
    if (mode !== NotesMode.RICH || documentToNotes(editor.getJSON()) === shown.notes) return
    editor.commands.setContent(notesToDocument(shown.notes), { emitUpdate: false })
  }, [editor, shown, mode])

  return (
    <section className={`${styles.root} ${boxed ? styles.boxed : ""}`} aria-label={label} data-testid={testIds.root}>
      <div className={styles.header}>
        {mode === NotesMode.RICH && <NotesToolbar editor={editor} onLink={() => openLinkForm.current()} />}
        <button
          type="button"
          className={styles.mode}
          aria-pressed={mode === NotesMode.MARKDOWN}
          onClick={props.onSwitchMode}
          title={modeTitle}
          data-testid={testIds.markdownMode}
          data-track={`${track}.markdownMode`}
        >
          Markdown
        </button>
      </div>
      {mode === NotesMode.RICH && linking && (
        <LinkForm
          draft={linking}
          onSave={(text, address) => {
            setLinking(undefined)
            applyLink(editor, text, address)
          }}
          onRemove={() => {
            setLinking(undefined)
            removeLink(editor)
          }}
          onCancel={closeLinkForm}
        />
      )}
      <EditorContent editor={editor} hidden={mode !== NotesMode.RICH} />
      {mode === NotesMode.RICH && !linking && linkHere !== undefined && (
        <LinkBar href={linkHere} onEdit={() => openLinkForm.current()} onRemove={() => removeLink(editor)} />
      )}
      {mode === NotesMode.MARKDOWN && (
        <textarea
          ref={sourceField}
          className={styles.source}
          value={source}
          onChange={(event) => props.onWriteSource(event.target.value)}
          onFocus={props.onFocus}
          onBlur={props.onBlur}
          spellCheck={spellCheck}
          onKeyDown={(event) => {
            const field = event.currentTarget
            props.onKey(event.nativeEvent, {
              editor: undefined,
              blur: () => field.blur(),
              pressEnter: () => undefined
            })
          }}
          placeholder={placeholder}
          aria-label={`${label}, in Markdown`}
          data-testid={testIds.markdown}
          data-track={`${track}.markdown`}
        />
      )}
    </section>
  )
}
