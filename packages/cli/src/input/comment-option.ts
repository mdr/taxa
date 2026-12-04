import { stringOption, type OptionValues } from "../command.ts"

export const COMMENT_OPTION = { comment: { type: "string" } } as const

export const COMMENT_HELP =
  "  --comment TEXT        A comment to save with the change, shown with it in the timeline: why, or what happened"

export const commentOption = (values: OptionValues): { comment?: string } => {
  const comment = stringOption(values, "comment")
  return comment === undefined ? {} : { comment }
}
