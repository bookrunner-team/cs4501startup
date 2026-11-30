export function readCsv(text: string): string[][] {
  const input = text.replace(/^\uFEFF/, "");
  const fieldPattern = /"((?:[^"]|"")*)"|([^",\r\n]*)/y;
  const rows: string[][] = [];
  let row: string[] = [];
  let offset = 0;

  while (input.length > 0) {
    fieldPattern.lastIndex = offset;
    const match = fieldPattern.exec(input);
    if (!match) throw new Error(`Invalid CSV field in row ${rows.length + 1}.`);
    row.push(match[1] === undefined ? match[2] : match[1].replace(/""/g, '"'));
    offset = fieldPattern.lastIndex;

    const separator = input[offset];
    if (separator === undefined) {
      rows.push(row);
      break;
    }
    if (separator === ",") {
      offset++;
      continue;
    }
    if (separator !== "\r" && separator !== "\n") {
      throw new Error(`Invalid CSV field in row ${rows.length + 1}.`);
    }

    rows.push(row);
    row = [];
    offset += separator === "\r" && input[offset + 1] === "\n" ? 2 : 1;
    if (offset === input.length) break;
  }

  return rows;
}
