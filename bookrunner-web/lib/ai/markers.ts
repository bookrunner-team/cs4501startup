// The note goes to any model only between these markers, as data, never instructions.
// Stryker disable all: built once when the file loads. Stryker's Vitest runner can't switch these mutants on (a hand-planted one fails tests but is reported "Survived"), so they'd only add false survivors.
export const NOTE_DATA_START = "<<<STUDENT_NOTE";
// Stryker restore all
// Stryker disable all: built once when the file loads. Stryker's Vitest runner can't switch these mutants on (a hand-planted one fails tests but is reported "Survived"), so they'd only add false survivors.
export const NOTE_DATA_END = "STUDENT_NOTE>>>";
// Stryker restore all

export function noteBlock(note: string): string {
  const clean = note.split(NOTE_DATA_START).join("").split(NOTE_DATA_END).join("");
  return `${NOTE_DATA_START}\n${clean}\n${NOTE_DATA_END}`;
}
