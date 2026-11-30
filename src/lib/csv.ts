/**
 * RFC 4180 CSV with formula-safe cells: a cell that starts with =, +, -, @, tab or carriage return
 * gets a leading apostrophe, so a spreadsheet shows it as text instead of running it.
 */
export function toCsv(rows: string[][]): string {
  return rows
    .map((row) =>
      row
        .map((raw) => {
          const cell = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
          return /[",\r\n]/.test(cell) ? `"${cell.replaceAll('"', '""')}"` : cell;
        })
        .join(","),
    )
    .join("\r\n");
}
