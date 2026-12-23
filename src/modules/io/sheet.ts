// Streaming readers for uploaded files, with the checks that run before any parsing.
import { createReadStream } from "node:fs";
import { open } from "node:fs/promises";
import { Transform } from "node:stream";
import { parse } from "csv-parse";
import ExcelJS from "exceljs";
import { unescapeCell } from "./cells";
import { MAX_CELL, MAX_COLUMNS } from "./contract";

export type SheetFormat = "csv" | "xlsx";
/** The file cannot be used; the message is a stable code shown to the user. */
export class BadFile extends Error {
  constructor(readonly code: "type" | "zip" | "bomb" | "rows" | "empty" | "read") {
    super(code);
  }
}

const MAX_UNZIPPED = 250 * 1024 * 1024;
const MAX_RATIO = 100;

/** Reads the zip directory only: rejects decompression bombs and non-spreadsheets. */
export function checkXlsx(data: Buffer): void {
  if (data.length < 22 || data.readUInt32LE(0) !== 0x04034b50) throw new BadFile("type");
  let end = -1;
  for (let i = data.length - 22; i >= Math.max(0, data.length - 22 - 0xffff); i--) {
    if (data.readUInt32LE(i) === 0x06054b50) {
      end = i;
      break;
    }
  }
  if (end < 0) throw new BadFile("zip");
  const entries = data.readUInt16LE(end + 10);
  let offset = data.readUInt32LE(end + 16);
  let total = 0;
  let workbook = false;
  for (let n = 0; n < entries; n++) {
    if (offset + 46 > data.length || data.readUInt32LE(offset) !== 0x02014b50) {
      throw new BadFile("zip");
    }
    const size = data.readUInt32LE(offset + 24);
    if (size === 0xffffffff) throw new BadFile("bomb");
    total += size;
    const nameLength = data.readUInt16LE(offset + 28);
    const name = data.toString("utf8", offset + 46, offset + 46 + nameLength);
    if (name === "xl/workbook.xml") workbook = true;
    offset += 46 + nameLength + data.readUInt16LE(offset + 30) + data.readUInt16LE(offset + 32);
  }
  if (!workbook) throw new BadFile("type");
  if (total > MAX_UNZIPPED || total > data.length * MAX_RATIO) throw new BadFile("bomb");
}

/** Extension and content must agree. */
export function sniffFormat(name: string, data: Buffer): SheetFormat {
  const extension = name.toLowerCase().split(".").pop();
  if (extension === "xlsx") {
    checkXlsx(data);
    return "xlsx";
  }
  if (extension === "csv" && data.length > 0 && !data.includes(0)) return "csv";
  throw new BadFile(data.length === 0 ? "empty" : "type");
}

/** UTF-8 unless a byte sequence proves otherwise; then Windows-1256 (old Persian Excel). */
async function csvEncoding(path: string): Promise<"utf-8" | "windows-1256"> {
  const decoder = new TextDecoder("utf-8", { fatal: true });
  try {
    for await (const chunk of createReadStream(path)) decoder.decode(chunk, { stream: true });
    decoder.decode();
    return "utf-8";
  } catch (e) {
    if (e instanceof TypeError) return "windows-1256";
    throw e;
  }
}

async function delimiterOf(path: string): Promise<string> {
  const file = await open(path);
  try {
    const { buffer, bytesRead } = await file.read(Buffer.alloc(8192), 0, 8192, 0);
    const line = buffer.toString("latin1", 0, bytesRead).split("\n")[0] ?? "";
    const count = (c: string) => line.split(c).length;
    return [",", ";", "\t"].reduce((a, b) => (count(b) > count(a) ? b : a));
  } finally {
    await file.close();
  }
}

async function* csvRows(path: string): AsyncGenerator<string[]> {
  const decoder = new TextDecoder(await csvEncoding(path));
  const decode = new Transform({
    readableObjectMode: false,
    transform(chunk, _, done) {
      done(null, decoder.decode(chunk, { stream: true }));
    },
    flush(done) {
      done(null, decoder.decode());
    },
  });
  const source = createReadStream(path);
  const parser = parse({
    delimiter: await delimiterOf(path),
    relax_column_count: true,
    skip_empty_lines: true,
    max_record_size: 200_000,
  });
  source.on("error", (e) => parser.destroy(e));
  source.pipe(decode).pipe(parser);
  try {
    for await (const record of parser) yield record as string[];
  } finally {
    source.destroy();
  }
}

function cellText(value: ExcelJS.CellValue): string {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value !== "object") return String(value);
  if ("richText" in value) return value.richText.map((r) => r.text).join("");
  if ("result" in value) return cellText(value.result as ExcelJS.CellValue);
  if ("text" in value) return cellText(value.text as ExcelJS.CellValue);
  return "";
}

/** The first worksheet only. */
async function* xlsxRows(path: string): AsyncGenerator<string[]> {
  const reader = new ExcelJS.stream.xlsx.WorkbookReader(path, {
    sharedStrings: "cache",
    worksheets: "emit",
    hyperlinks: "ignore",
    styles: "cache",
    entries: "ignore",
  });
  for await (const sheet of reader) {
    for await (const row of sheet) {
      // `values` is 1-based and sparse.
      const values = row.values as ExcelJS.CellValue[];
      yield Array.from({ length: Math.min(values.length - 1, MAX_COLUMNS) }, (_, i) =>
        cellText(values[i + 1]),
      );
    }
    return;
  }
}

/** Non-empty rows, header first, cells trimmed and bounded. */
export async function* readRows(path: string, format: SheetFormat): AsyncGenerator<string[]> {
  for await (const row of format === "csv" ? csvRows(path) : xlsxRows(path)) {
    const cells = row
      .slice(0, MAX_COLUMNS)
      .map((c) => unescapeCell(c.slice(0, MAX_CELL).replaceAll(String.fromCharCode(0), "")).trim());
    if (cells.some(Boolean)) yield cells;
  }
}
