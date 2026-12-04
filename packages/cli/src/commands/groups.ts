import type { CommandGroup } from "../command.ts"
import { AGENT_COMMANDS, DOMAIN_COMMANDS, KEY_COMMANDS } from "./account-commands.ts"
import { CHECKLIST_COMMANDS } from "./checklist-commands.ts"
import { COMMENT_COMMANDS } from "./comment-commands.ts"
import { EVENT_COMMANDS } from "./event-commands.ts"
import { PLAN_COMMANDS } from "./plan-commands.ts"
import { SESSION_COMMANDS } from "./session-commands.ts"
import { STATUS_COMMANDS } from "./status-commands.ts"
import { TAG_COMMANDS } from "./tag-commands.ts"
import { TASK_COMMANDS } from "./task-commands.ts"

/** Every command but the few that stand alone, by what it's about: `taxa <name> <command>`. */
export const GROUPS: CommandGroup[] = [
  { name: "task", summary: "Add, find, change and finish tasks", commands: [...TASK_COMMANDS, ...STATUS_COMMANDS] },
  { name: "event", summary: "Things happening at a time or on some days", commands: EVENT_COMMANDS, formerly: "show" },
  { name: "comment", summary: "Comments on tasks", commands: COMMENT_COMMANDS, formerly: "add" },
  { name: "checklist", summary: "A task's checklist", commands: CHECKLIST_COMMANDS, formerly: "show" },
  { name: "tag", summary: "Tags on tasks", commands: TAG_COMMANDS },
  { name: "plan", summary: "The order of a day's tasks", commands: PLAN_COMMANDS },
  { name: "session", summary: "A block of time to work through tasks in", commands: SESSION_COMMANDS },
  { name: "domain", summary: "Your domains, such as Home or Work", commands: DOMAIN_COMMANDS },
  { name: "agent", summary: "Agents that act for you", commands: AGENT_COMMANDS },
  { name: "key", summary: "API keys, yours and your agents'", commands: KEY_COMMANDS }
]
