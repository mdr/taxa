import type { Comment } from "@taxa/shared/comments/comment"
import { realClock } from "@taxa/shared/clock"
import { actorText } from "@taxa/shared/identity/actor-text"
import { Bot, Pencil, Trash2 } from "lucide-react"
import { useEffect, useMemo, useRef } from "react"
import styles from "./CommentCard.module.css"
import { commentCardTestIds } from "./CommentCardTestIds.ts"
import { useCommentActions, useCommentMode, useEditedBody } from "./comments-service.ts"
import { handleCommentKey } from "./comment-keys.ts"
import { MarkdownEditor, type MarkdownEditorHandle } from "../../notes/editor/MarkdownEditor.tsx"
import { browserTimeZone } from "../../dates/browser-time-zone.ts"
import { relativeTime } from "../../dates/relative-time.ts"
import { MarkdownView } from "../../notes/MarkdownView.tsx"

/** One comment in a task's timeline: who wrote it and when, and, for its author, ways to edit or delete it. */
export const CommentCard = ({ comment, mine }: { comment: Comment; mine: boolean }) => {
  const { startEditing, writeEdit, cancelEditing, saveEdit, remove, switchMode } = useCommentActions()
  const mode = useCommentMode()
  const edited = useEditedBody(comment.id)
  const editing = edited !== undefined
  // Asked to edit it: the field is where they'll type next.
  const field = useRef<MarkdownEditorHandle>(null)
  const shown = useMemo(() => ({ notes: edited ?? "" }), [edited])
  useEffect(() => {
    if (editing) field.current?.focus()
  }, [editing])
  const author = actorText(comment.author)
  return (
    <li className={styles.comment} data-testid={commentCardTestIds.comment} data-motion-id={comment.id}>
      <span className={styles.avatar} aria-hidden>
        {comment.author.agent ? <Bot size={12} /> : author.charAt(0)}
      </span>
      <div className={styles.card}>
        <div className={styles.header}>
          <span className={styles.author} data-testid={commentCardTestIds.author}>
            {author}
          </span>
          <time
            className={styles.when}
            dateTime={comment.createdAt}
            title={new Date(comment.createdAt).toLocaleString()}
          >
            {relativeTime(Date.parse(comment.createdAt), realClock.now(), browserTimeZone())}
          </time>
          {comment.editedAt && (
            <span className={styles.edited} data-testid={commentCardTestIds.edited}>
              edited
            </span>
          )}
          {mine && edited === undefined && (
            <span className={styles.actions}>
              <button
                type="button"
                className={styles.action}
                onClick={() => startEditing(comment)}
                aria-label="Edit this comment"
                title="Edit"
                data-testid={commentCardTestIds.edit}
                data-track="CommentCard.edit"
              >
                <Pencil size={14} aria-hidden />
              </button>
              <button
                type="button"
                className={styles.action}
                onClick={() => void remove(comment)}
                aria-label="Delete this comment"
                title="Delete"
                data-testid={commentCardTestIds.delete}
                data-track="CommentCard.delete"
              >
                <Trash2 size={14} aria-hidden />
              </button>
            </span>
          )}
        </div>
        {edited === undefined ? (
          <MarkdownView markdown={comment.body} className={styles.body} testId={commentCardTestIds.body} />
        ) : (
          <div className={styles.form}>
            <MarkdownEditor
              ref={field}
              label="Comment"
              placeholder="What the comment says"
              modeTitle="Write comments as Markdown"
              mode={mode}
              shown={shown}
              source={edited}
              spellCheck
              boxed
              testIds={commentCardTestIds}
              track="CommentCard"
              onWrite={writeEdit}
              onWriteSource={writeEdit}
              onSwitchMode={switchMode}
              onKey={(event, context) => handleCommentKey(event, context, () => void saveEdit(comment), cancelEditing)}
            />
            <span className={styles.buttons}>
              <button
                type="button"
                className={styles.save}
                onClick={() => void saveEdit(comment)}
                data-testid={commentCardTestIds.save}
                data-track="CommentCard.save"
              >
                Save
              </button>
              <button
                type="button"
                className={styles.cancel}
                onClick={cancelEditing}
                data-testid={commentCardTestIds.cancel}
                data-track="CommentCard.cancel"
              >
                Cancel
              </button>
            </span>
          </div>
        )}
      </div>
    </li>
  )
}
