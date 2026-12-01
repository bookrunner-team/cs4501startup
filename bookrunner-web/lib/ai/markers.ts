// The note goes to any model only between these markers, as data, never instructions.
export const NOTE_DATA_START = "<<<STUDENT_NOTE";
export const NOTE_DATA_END = "STUDENT_NOTE>>>";

export function noteBlock(note: string): string {
  const clean = note.split(NOTE_DATA_START).join("").split(NOTE_DATA_END).join("");
  return `${NOTE_DATA_START}\n${clean}\n${NOTE_DATA_END}`;
}
