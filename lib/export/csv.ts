export interface CsvColumn<T> {
  key: string;
  header: string;
  value?: (row: T) => unknown;
}

const FORMULA_PREFIX_RE = /^[=+\-@]/;
const IST_OFFSET_MS = 330 * 60 * 1000; // Asia/Kolkata is fixed UTC+05:30

/**
 * Formats a Date as YYYY-MM-DD in Asia/Kolkata local time.
 */
export function formatKolkataDate(date: Date = new Date()): string {
  return new Date(date.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
}

/**
 * Escapes a single CSV cell per RFC 4180 and blocks spreadsheet formula
 * injection by prefixing values starting with =, +, -, or @ with a single quote.
 */
export function escapeCsvCell(raw: unknown): string {
  if (raw === null || raw === undefined) {
    return "";
  }
  let text = String(raw);
  if (FORMULA_PREFIX_RE.test(text)) {
    text = `'${text}`;
  }
  if (/[",\r\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

/**
 * Serializes rows and columns to an RFC 4180 CSV string with CRLF line endings.
 */
export function toCsv<T>(
  rows: ReadonlyArray<T>,
  columns: ReadonlyArray<CsvColumn<T>>
): string {
  const headerLine = columns
    .map((column) => escapeCsvCell(column.header))
    .join(",");

  const dataLines = rows.map((row) =>
    columns
      .map((column) => {
        const cellValue = column.value
          ? column.value(row)
          : (row as Record<string, unknown>)[column.key];
        return escapeCsvCell(cellValue);
      })
      .join(",")
  );

  return [headerLine, ...dataLines].join("\r\n");
}
