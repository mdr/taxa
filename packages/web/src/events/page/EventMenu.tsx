import type { Event } from "@taxa/shared/events/event"
import { Copy, Ellipsis, RotateCcw, Trash2 } from "lucide-react"
import { eventMenuTestIds } from "./EventMenuTestIds.ts"
import { EventChangeType, type EventChange } from "./event-page-service.ts"
import { appAnalytics } from "../../telemetry/app-telemetry.ts"
import { ANALYTICS_CODES } from "../../telemetry/codes.ts"
import { OptionList } from "../../ui/OptionList.tsx"
import { Popover, PopoverLook } from "../../ui/Popover.tsx"

enum MenuAction {
  COPY_ID = "COPY_ID",
  DELETE = "DELETE",
  RESTORE = "RESTORE"
}

/** Less frequent things to do with an event, behind ⋯. */
export const EventMenu = ({ event, change }: { event: Event; change: (change: EventChange) => void }) => (
  <Popover
    label="More actions"
    look={PopoverLook.ICON}
    testId={eventMenuTestIds.open}
    track="EventMenu.open"
    trigger={<Ellipsis size={18} aria-hidden />}
    alignEnd
  >
    {(close) => (
      <OptionList
        track="EventMenu.actions"
        options={[
          // An event has no ref: its id is what agents and the CLI know it by.
          { value: MenuAction.COPY_ID, label: "Copy its id", icon: <Copy size={15} aria-hidden /> },
          event.deletedAt
            ? { value: MenuAction.RESTORE, label: "Restore event", icon: <RotateCcw size={15} aria-hidden /> }
            : { value: MenuAction.DELETE, label: "Delete event", icon: <Trash2 size={15} aria-hidden />, danger: true }
        ]}
        onChoose={(action) => {
          close()
          const actions: Record<MenuAction, () => void> = {
            [MenuAction.COPY_ID]: () => {
              void navigator.clipboard.writeText(event.id)
              appAnalytics.track(ANALYTICS_CODES.event.idCopied, `copied the id of the event ${event.id}`, {
                eventId: event.id
              })
            },
            [MenuAction.DELETE]: () => change({ type: EventChangeType.DELETE }),
            [MenuAction.RESTORE]: () => change({ type: EventChangeType.RESTORE })
          }
          actions[action as MenuAction]()
        }}
      />
    )}
  </Popover>
)
