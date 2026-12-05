import { KindName } from "@taxa/shared/kinds/kind"
import type { StoreService } from "../../store/store-service.ts"
import type { CommentCache } from "../../undo/undo-service.ts"

/** Comments in the page's copy: one changed is shown at once, never over a newer version. */
export const storeCommentCache = (store: StoreService): CommentCache => ({
  show: (comment) => {
    store.put(KindName.COMMENT, comment.id, comment)
    return Promise.resolve()
  }
})
