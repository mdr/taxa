import { Undo2 } from "lucide-react"
import { useMemo } from "react"
import styles from "./CommentComposer.module.css"
import { commentComposerTestIds } from "./CommentComposerTestIds.ts"
import type { TaskId } from "@taxa/shared/ids"
import {
  useCommentActions,
  useCommentDraft,
  useCommentMode,
  useCommentPosting,
  useCommentProblem
} from "./comments-service.ts"
import { useDeletedCommentLast, useUndo } from "../../undo/undo-service.ts"
import { handleCommentKey } from "./comment-keys.ts"
import { MarkdownEditor } from "../../notes/editor/MarkdownEditor.tsx"

/**
 * Where a comment is written, under the timeline; and while deleting one is
 * the last change made, the offer to undo that.
 */
export const CommentComposer = ({ taskId }: { taskId: TaskId }) => {
  const { write, post, switchMode } = useCommentActions()
  const { undo } = useUndo()
  const draft = useCommentDraft()
  const posting = useCommentPosting()
  const deleted = useDeletedCommentLast(taskId)
  const problem = useCommentProblem()
  const mode = useCommentMode()
  // Emptied once it's sent, the editor then shows that.
  const shown = useMemo(() => ({ notes: draft }), [draft])
  return (
    <div className={styles.composer}>
      {deleted && (
        <p className={styles.deleted} role="status" data-testid={commentComposerTestIds.deleted}>
          Comment deleted.
          <button
            type="button"
            className={styles.restore}
            onClick={() => void undo()}
            aria-keyshortcuts="Meta+Z Control+Z"
            data-testid={commentComposerTestIds.restore}
            data-track="CommentComposer.restore"
          >
            <Undo2 size={14} aria-hidden /> Undo
          </button>
        </p>
      )}
      {problem && (
        <p className={styles.problem} role="alert" data-testid={commentComposerTestIds.problem}>
          {problem}
        </p>
      )}
      <div className={styles.form}>
        <MarkdownEditor
          label="Add a comment"
          placeholder="Add a comment: what's happened, or progress. Shift+Enter for a new line."
          modeTitle="Write comments as Markdown"
          mode={mode}
          shown={shown}
          source={draft}
          spellCheck
          boxed
          testIds={commentComposerTestIds}
          track="CommentComposer"
          onWrite={write}
          onWriteSource={write}
          onSwitchMode={switchMode}
          onKey={(event, context) =>
            handleCommentKey(
              event,
              context,
              () => void post(),
              () => context.blur()
            )
          }
        />
        <button
          type="button"
          className={styles.post}
          disabled={posting || draft.trim() === ""}
          onClick={() => void post()}
          aria-keyshortcuts="Enter"
          data-testid={commentComposerTestIds.post}
          data-track="CommentComposer.post"
        >
          Comment
        </button>
      </div>
    </div>
  )
}
