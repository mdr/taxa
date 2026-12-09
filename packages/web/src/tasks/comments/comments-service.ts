import { realClock } from "@taxa/shared/clock"
import type { AddCommentRequest, Comment, EditCommentRequest } from "@taxa/shared/comments/comment"
import { CommentOp } from "@taxa/shared/comments/kind/comment-operations"
import { uuidv7, type CommentId } from "@taxa/shared/ids"
import { CoreOp, KindName } from "@taxa/shared/kinds/kind"
import type { Task } from "@taxa/shared/tasks/task"
import type { Made, StoreChanges } from "../../store/store-service.ts"
import { normaliseNotes } from "../../notes/notes-markdown.ts"
import { NotesMode, type NotesModeStore } from "../../notes/notes-mode.ts"
import { problemMessage } from "../../api/problem-message.ts"
import { AbstractService } from "../../services/abstract-service.ts"
import { createServiceContext, useService, useServiceState } from "../../services/service-hooks.ts"
import type { UndoActions } from "../../undo/undo-service.ts"
import type { Analytics } from "../../telemetry/analytics.ts"
import { ANALYTICS_CODES, type AnalyticsCode } from "../../telemetry/codes.ts"
import type { Drafts } from "../../local/drafts.ts"

/** How comments are changed: through the store, shown at once and sent when the server can be reached. */
export interface CommentsApi {
  addComment: (taskId: string, request: AddCommentRequest) => Promise<Made<KindName.COMMENT>>
  /** `base` is the comment as it was when editing began: what the server merges the edit from. */
  editComment: (id: CommentId, request: EditCommentRequest, base: string) => Promise<Made<KindName.COMMENT>>
  deleteComment: (id: CommentId) => Promise<Made<KindName.COMMENT>>
}

/** Comments changed through the store. */
export const storeComments = (store: StoreChanges): CommentsApi => ({
  addComment: (taskId, { body }) =>
    store.change(KindName.COMMENT, CommentOp.CREATE, uuidv7(realClock.now()), { task: taskId, body }),
  editComment: (id, { body }, base) =>
    store.change(KindName.COMMENT, CommentOp.EDIT, id, { body }, { base: { body: base } }),
  deleteComment: (id) => store.change(KindName.COMMENT, CoreOp.DELETE, id, {})
})

/** The tab's history of changes, which comments' changes join, to undo. */
export type CommentHistory = Pick<UndoActions, "changeComment">

export interface CommentsState {
  /** How comments are written: the same choice as for notes. */
  mode: NotesMode
  /** The comment being written, as Markdown. */
  draft: string
  /** Waiting for the server to add it. */
  posting: boolean
  /** The comment being edited, what it said then, and what it says so far. */
  editing: { id: CommentId; base: string; body: string } | undefined
  /** Why the last change couldn't be made. */
  problem: string | undefined
}

export interface CommentsActions {
  write: (draft: string) => void
  post: () => Promise<void>
  startEditing: (comment: Comment) => void
  writeEdit: (body: string) => void
  cancelEditing: () => void
  saveEdit: (comment: Comment) => Promise<void>
  remove: (comment: Comment) => Promise<void>
  switchMode: () => void
}

/** Writing, editing and deleting one task's comments, each change in the tab's history to undo. */
export class CommentsService extends AbstractService<CommentsState> implements CommentsActions {
  readonly #api: CommentsApi
  readonly #history: CommentHistory
  readonly #task: Pick<Task, "id" | "ref">
  readonly #analytics: Analytics
  readonly #modes: NotesModeStore
  readonly #drafts: Drafts | undefined

  constructor(
    api: CommentsApi,
    history: CommentHistory,
    task: Pick<Task, "id" | "ref">,
    analytics: Analytics,
    modes: NotesModeStore,
    drafts?: Drafts
  ) {
    super({ mode: modes.load(), draft: "", posting: false, editing: undefined, problem: undefined })
    this.#api = api
    this.#history = history
    this.#task = task
    this.#analytics = analytics
    this.#modes = modes
    this.#drafts = drafts
    // A comment written and not sent before the page went comes back, unless writing has begun again.
    void drafts?.recall(this.#draftKey).then((text) => {
      if (text !== undefined && this.state.draft === "") this.setState({ draft: text })
    })
  }

  /** What an unsent comment on this task is kept under across a reload. */
  get #draftKey(): string {
    return `comment:${this.#task.id}`
  }

  readonly write = (draft: string): void => {
    // The editor reports its text as it's made, before anything's written: that's no change, and keeps a draft.
    if (draft === this.state.draft) return
    this.setState({ draft })
    this.#drafts?.keep(this.#draftKey, draft)
  }

  /** Adds the comment written so far, if there's anything in it. */
  readonly post = async (): Promise<void> => {
    const { draft, posting } = this.state
    if (posting || draft.trim() === "") return
    this.setState({ posting: true, problem: undefined })
    await this.#attempt(
      async () => {
        const added = await this.#history.changeComment({
          id: undefined,
          make: () => this.#api.addComment(this.#task.id, { body: draft }),
          label: `Commented on ${this.#task.ref}`
        })
        this.#track(ANALYTICS_CODES.comment.added, "commented", added)
        this.setState({ draft: "" })
        this.#drafts?.forget(this.#draftKey)
      },
      () => this.setState({ posting: false })
    )
  }

  readonly startEditing = (comment: Comment): void =>
    this.setState({ editing: { id: comment.id, base: comment.body, body: comment.body }, problem: undefined })

  readonly writeEdit = (body: string): void => {
    const { editing } = this.state
    if (editing) this.setState({ editing: { ...editing, body } })
  }

  readonly cancelEditing = (): void => this.setState({ editing: undefined, problem: undefined })

  /** Saves the edit, refused if someone changed it since it was shown. */
  readonly saveEdit = async (comment: Comment): Promise<void> => {
    const { editing } = this.state
    if (!editing || editing.id !== comment.id) return
    // Compared as the editor would write both, so opening a comment an agent wrote never rewrites it.
    if (normaliseNotes(editing.body) === normaliseNotes(comment.body) || editing.body.trim() === "") {
      this.cancelEditing()
      return
    }
    await this.#attempt(async () => {
      const edited = await this.#history.changeComment({
        id: comment.id,
        make: () => this.#api.editComment(comment.id, { body: editing.body }, editing.base),
        label: `Edited a comment on ${this.#task.ref}`
      })
      this.#track(ANALYTICS_CODES.comment.edited, "edited a comment", edited)
      this.setState({ editing: undefined })
    })
  }

  readonly remove = async (comment: Comment): Promise<void> => {
    await this.#attempt(async () => {
      const deleted = await this.#history.changeComment({
        id: comment.id,
        make: () => this.#api.deleteComment(comment.id),
        label: `Deleted a comment on ${this.#task.ref}`,
        deletes: true
      })
      this.#track(ANALYTICS_CODES.comment.deleted, "deleted a comment", deleted)
      this.setState({ editing: undefined })
    })
  }

  readonly switchMode = (): void => {
    const mode = this.state.mode === NotesMode.RICH ? NotesMode.MARKDOWN : NotesMode.RICH
    this.setState({ mode })
    this.#modes.save(mode)
    this.#analytics.track(ANALYTICS_CODES.comment.modeSwitched, "switched how comments are written", { mode })
  }

  async #attempt(change: () => Promise<void>, always: () => void = () => undefined): Promise<void> {
    this.setState({ problem: undefined })
    try {
      await change()
    } catch (error) {
      this.setState({ problem: problemMessage(error) })
    }
    always()
  }

  #track(code: AnalyticsCode, msg: string, comment: Comment): void {
    this.#analytics.track(code, msg, { taskId: this.#task.id, commentId: comment.id })
  }
}

export const CommentsContext = createServiceContext<CommentsService>()

export const useCommentActions = (): CommentsActions => useService(CommentsContext)

export const useCommentDraft = (): string => useServiceState(useService(CommentsContext), (state) => state.draft)

export const useCommentMode = (): NotesMode => useServiceState(useService(CommentsContext), (state) => state.mode)

export const useCommentPosting = (): boolean => useServiceState(useService(CommentsContext), (state) => state.posting)

/** What the comment says so far, while it's being edited. */
export const useEditedBody = (id: CommentId): string | undefined =>
  useServiceState(useService(CommentsContext), (state) => (state.editing?.id === id ? state.editing.body : undefined))

export const useCommentProblem = (): string | undefined =>
  useServiceState(useService(CommentsContext), (state) => state.problem)
