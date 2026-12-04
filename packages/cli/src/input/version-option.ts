import { stringOption, UsageError, type OptionValues } from "../command.ts"

export const VERSION_OPTION = { "if-version": { type: "string" } } as const

export const VERSION_HELP = "  --if-version N         Only if the task is still at version N (exit 3 if not)"

export const ifVersion = (values: OptionValues): number | undefined => {
  const text = stringOption(values, "if-version")
  if (text === undefined) return undefined
  const version = Number(text)
  if (!Number.isInteger(version) || version < 1)
    throw new UsageError(`--if-version must be a version number, not ${JSON.stringify(text)}.`)
  return version
}

/** The change an undo is for: --version N, its number in the log. */
export const undoVersion = (values: OptionValues, log: string): number => {
  const typed = stringOption(values, "version")
  if (typed === undefined) throw new UsageError(`Say which change to undo with --version N, its number in ${log}.`)
  const version = Number(typed)
  if (!Number.isInteger(version) || version < 1)
    throw new UsageError(`--version must be a change's number, not ${typed}.`)
  return version
}
