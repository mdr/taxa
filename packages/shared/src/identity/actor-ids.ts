import type { AgentId, UserId } from "../ids.ts"

/** The ids of an actor, as rows hold them. */
export interface ActorIds {
  userId: UserId
  agentId: AgentId | undefined
  agentContext: string | undefined
}
