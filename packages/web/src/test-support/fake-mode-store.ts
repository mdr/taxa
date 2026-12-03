import { NotesMode, type NotesModeStore } from "../notes/notes-mode.ts"

/** A choice of mode remembered only for the test. */
export class FakeModeStore implements NotesModeStore {
  constructor(public mode = NotesMode.RICH) {}
  readonly load = (): NotesMode => this.mode
  readonly save = (mode: NotesMode): void => {
    this.mode = mode
  }
}
