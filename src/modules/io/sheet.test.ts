import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import ExcelJS from "exceljs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { escapeCell, unescapeCell } from "./cells";
import { autoMap, parseSupplierRow } from "./fields";
import { BadFile, checkXlsx, readRows, type SheetFormat, sniffFormat } from "./sheet";

let dir: string;
beforeAll(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "sheet-"));
});
afterAll(() => rm(dir, { recursive: true, force: true }));

async function read(data: Uint8Array | string, format: SheetFormat) {
  const file = path.join(dir, `f.${format}`);
  await writeFile(file, data);
  const rows: string[][] = [];
  for await (const row of readRows(file, format)) rows.push(row);
  return rows;
}

async function xlsx(rows: (string | number)[][]) {
  const workbook = new ExcelJS.Workbook();
  workbook.addWorksheet("s").addRows(rows);
  return Buffer.from(await workbook.xlsx.writeBuffer());
}

describe("readRows", () => {
  it("reads UTF-8 CSV with a BOM, quotes and semicolons", async () => {
    expect(await read('\ufeffنام;شهر\n"آرد; سپید";تبریز\n\n', "csv")).toEqual([
      ["نام", "شهر"],
      ["آرد; سپید", "تبریز"],
    ]);
  });

  it("detects Windows-1256", async () => {
    // "نام" and "سلام" in Windows-1256.
    const data = Buffer.from([0xe4, 0xc7, 0xe3, 0x0a, 0xd3, 0xe1, 0xc7, 0xe3, 0x0a]);
    expect(await read(data, "csv")).toEqual([["نام"], ["سلام"]]);
  });

  it("reads the first worksheet of an xlsx, numbers included", async () => {
    const data = await xlsx([
      ["name", "mobile"],
      ["آرد", 9121234567],
    ]);
    expect(await read(data, "xlsx")).toEqual([
      ["name", "mobile"],
      ["آرد", "9121234567"],
    ]);
  });
});

describe("upload checks", () => {
  it("requires the content to match the extension", async () => {
    expect(() => sniffFormat("a.xlsx", Buffer.from("name\nx"))).toThrow(BadFile);
    expect(() => sniffFormat("a.csv", Buffer.from([0x50, 0x4b, 0, 0]))).toThrow(BadFile);
    expect(() => sniffFormat("a.xls", Buffer.from("x"))).toThrow(BadFile);
    expect(sniffFormat("a.XLSX", await xlsx([["a"]]))).toBe("xlsx");
  });

  it("rejects a decompression bomb from the zip directory", async () => {
    const data = await xlsx([["a".repeat(30_000)]]);
    // Claim that the first entry unpacks to 2 GB.
    const entry = data.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
    data.writeUInt32LE(2_000_000_000, entry + 24);
    expect(() => checkXlsx(data)).toThrow("bomb");
  });
});

describe("fields", () => {
  it("escapes formulas and undoes it on the way back", () => {
    for (const value of ["=1+1", "+98912", "-2", "@x", "\tx"]) {
      expect(escapeCell(value)).toBe(`'${value}`);
      expect(unescapeCell(escapeCell(value))).toBe(value);
    }
    expect(escapeCell("آرد")).toBe("آرد");
    expect(unescapeCell("'quoted'")).toBe("'quoted'");
  });

  it("maps Persian and English headers and validates a row", () => {
    const mapping = autoMap("suppliers", ["نام", "نوع", "موبايل", "email"]);
    expect(mapping).toEqual({ name: 0, type: 1, mobile: 2, email: 3 });
    const good = parseSupplierRow(mapping, ["آرد سپید", "تولیدکننده", "۰۹۱۲۱۲۳۴۵۶۷، 12", "bad"]);
    expect(good.row.type).toBe("manufacturer");
    expect(good.row.contacts.map((c) => c.norm)).toEqual(["+989121234567", null, null]);
    expect(good.issues.every((i) => i.code === "invalid_contact")).toBe(true);
    const bad = parseSupplierRow(mapping, ["", "کارخانه", "", ""]);
    expect(bad.issues.map((i) => i.code).sort()).toEqual(["invalid_type", "required"]);
  });
});
