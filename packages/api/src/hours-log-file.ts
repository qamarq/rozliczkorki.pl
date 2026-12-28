import { formatMonthLabel, sumHours, type HoursLogDay } from "@repo/shared";
import * as CFB from "cfb";
import { HOURS_LOG_TEMPLATE } from "./hours-log-template";

type XlsRecord = { type: number; body: Uint8Array };
type Cell = { xf: number; value?: { number: number } | { text: number } };
type Text = { value: string; runs?: [number, number][] };

const SST = 0xfc;
const EXTSST = 0xff;
const CONTINUE = 0x3c;
const BOUNDSHEET = 0x85;
const BOF = 0x809;
const INDEX = 0x20b;
const DEFCOLWIDTH = 0x55;
const ROW = 0x208;
const DBCELL = 0xd7;
const FORMULA = 0x06;
const LABELSST = 0xfd;
const NUMBER = 0x203;
const RK = 0x27e;
const BLANK = 0x201;
const MULBLANK = 0xbe;
const CELL_TYPES = new Set([FORMULA, LABELSST, NUMBER, RK, BLANK, MULBLANK]);

const MAX_BODY = 8224;
const STRINGS_PER_BUCKET = 8;
const FIRST_DAY_ROW = 13;
const DAY_ROWS = 31;
const DAY_COLUMN = 2;
const HOURS_COLUMN = 4;
const REMARKS_COLUMN = 8;

const view = (bytes: Uint8Array) =>
  new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

function concat(parts: Uint8Array[]) {
  const result = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    result.set(part, offset);
    offset += part.length;
  }
  return result;
}

const u16 = (...values: number[]) =>
  Uint8Array.from(values.flatMap((value) => [value & 0xff, (value >> 8) & 0xff]));

function u32(...values: number[]) {
  const bytes = new Uint8Array(values.length * 4);
  values.forEach((value, index) => view(bytes).setUint32(index * 4, value, true));
  return bytes;
}

function parseRecords(stream: Uint8Array) {
  const records: XlsRecord[] = [];
  for (let offset = 0; offset < stream.length;) {
    const type = view(stream).getUint16(offset, true);
    const length = view(stream).getUint16(offset + 2, true);
    records.push({ type, body: stream.slice(offset + 4, offset + 4 + length) });
    offset += 4 + length;
  }
  return records;
}

function encodeText({ value, runs }: Text) {
  const codes = Array.from({ length: value.length }, (_, i) => value.charCodeAt(i));
  const wide = codes.some((code) => code > 0xff);
  return concat([
    u16(codes.length),
    Uint8Array.of((wide ? 1 : 0) | (runs ? 8 : 0)),
    runs ? u16(runs.length) : new Uint8Array(),
    wide ? u16(...codes) : Uint8Array.from(codes),
    ...(runs ?? []).map(([start, font]) => u16(start, font)),
  ]);
}

function sharedStrings(texts: Text[], start: number): XlsRecord[] {
  const bodies: Uint8Array[][] = [[u32(texts.length, texts.length)]];
  const buckets: Uint8Array[] = [];
  let recordStart = start;
  let length = 8;

  texts.forEach((text, index) => {
    const bytes = encodeText(text);
    if (length + bytes.length > MAX_BODY) {
      recordStart += 4 + length;
      length = 0;
      bodies.push([]);
    }
    if (index % STRINGS_PER_BUCKET === 0) {
      buckets.push(u32(recordStart + 4 + length), u16(4 + length, 0));
    }
    bodies.at(-1)!.push(bytes);
    length += bytes.length;
  });

  return [
    ...bodies.map((parts, index) => ({
      type: index === 0 ? SST : CONTINUE,
      body: concat(parts),
    })),
    { type: EXTSST, body: concat([u16(STRINGS_PER_BUCKET), ...buckets]) },
  ];
}

function readCells(records: XlsRecord[]) {
  const cells = new Map<number, Cell>();
  for (const { type, body } of records) {
    const data = view(body);
    const column = data.getUint16(2, true);
    if (type === MULBLANK) {
      for (let i = 0; i < (body.length - 6) / 2; i++) {
        cells.set(column + i, { xf: data.getUint16(4 + i * 2, true) });
      }
    } else {
      cells.set(column, { xf: data.getUint16(4, true) });
    }
  }
  return cells;
}

function numberRecord(row: number, column: number, xf: number, value: number): XlsRecord {
  const bytes = new Uint8Array(8);
  view(bytes).setFloat64(0, value, true);
  const low = view(bytes).getUint32(0, true);
  const high = view(bytes).getUint32(4, true);
  return low === 0 && (high & 3) === 0
    ? { type: RK, body: concat([u16(row, column, xf), u32(high)]) }
    : { type: NUMBER, body: concat([u16(row, column, xf), bytes]) };
}

function writeCells(row: number, cells: Map<number, Cell>) {
  const records: XlsRecord[] = [];
  const columns = [...cells.keys()].sort((a, b) => a - b);
  for (let i = 0; i < columns.length; i++) {
    const column = columns[i];
    const { xf, value } = cells.get(column)!;
    if (value && "number" in value) {
      records.push(numberRecord(row, column, xf, value.number));
    } else if (value) {
      records.push({
        type: LABELSST,
        body: concat([u16(row, column, xf), u32(value.text)]),
      });
    } else {
      const blanks = [xf];
      while (
        columns[i + 1] === column + blanks.length &&
        !cells.get(columns[i + 1])!.value
      ) {
        blanks.push(cells.get(columns[++i])!.xf);
      }
      records.push(
        blanks.length === 1
          ? { type: BLANK, body: u16(row, column, xf) }
          : {
              type: MULBLANK,
              body: u16(row, column, ...blanks, column + blanks.length - 1),
            },
      );
    }
  }
  return records;
}

function fillDays(records: XlsRecord[], days: HoursLogDay[], texts: Text[]) {
  const rowOf = ({ type, body }: XlsRecord) =>
    CELL_TYPES.has(type) ? view(body).getUint16(0, true) : -1;
  const result: XlsRecord[] = [];
  let hoursXf = 0;

  for (let i = 0; i < records.length;) {
    const row = rowOf(records[i]);
    const dayIndex = row - FIRST_DAY_ROW;
    if (row < 0 || dayIndex < 0 || dayIndex >= DAY_ROWS) {
      result.push(records[i++]);
      continue;
    }

    const rowRecords: XlsRecord[] = [];
    while (rowOf(records[i]) === row) rowRecords.push(records[i++]);
    const cells = readCells(rowRecords);
    hoursXf = cells.get(HOURS_COLUMN)?.xf ?? hoursXf;
    const entry = days[dayIndex];
    if (entry) {
      cells.get(DAY_COLUMN)!.value = { number: entry.day };
      if (entry.hours) {
        cells.set(HOURS_COLUMN, { xf: hoursXf, value: { number: entry.hours } });
      }
      if (entry.remarks) {
        cells.get(REMARKS_COLUMN)!.value = { text: texts.length };
        texts.push({ value: entry.remarks });
      }
    }
    result.push(...writeCells(row, cells));
  }
  return result;
}

// BIFF8 stores absolute and relative stream offsets, which all move when texts or cells change size.
function updateOffsets(records: XlsRecord[]) {
  const positions: number[] = [];
  let end = 0;
  for (const { body } of records) {
    positions.push(end);
    end += 4 + body.length;
  }

  const sheetStarts = positions.filter((_, i) => records[i].type === BOF).slice(1);
  records
    .filter(({ type }) => type === BOUNDSHEET)
    .forEach(({ body }, i) => view(body).setUint32(0, sheetStarts[i], true));

  let index: XlsRecord | undefined;
  let blocks = 0;
  let rows: number[] = [];
  let blockStart = 0;
  let cellStarts = new Map<number, number>();

  records.forEach((record, i) => {
    const data = view(record.body);
    if (record.type === INDEX) {
      index = record;
      blocks = 0;
    } else if (record.type === DEFCOLWIDTH && index) {
      view(index.body).setUint32(12, positions[i], true);
    } else if (record.type === ROW) {
      if (rows.length === 0) blockStart = positions[i];
      rows.push(data.getUint16(0, true));
    } else if (CELL_TYPES.has(record.type)) {
      const row = data.getUint16(0, true);
      if (!cellStarts.has(row)) cellStarts.set(row, positions[i]);
    } else if (record.type === DBCELL && index) {
      view(index.body).setUint32(16 + 4 * blocks++, positions[i], true);
      const starts: number[] = [];
      let next = positions[i];
      for (const row of [...rows].reverse()) {
        next = cellStarts.get(row) ?? next;
        starts.unshift(next);
      }
      const offsets = starts.map((start, n) =>
        n === 0 ? start - blockStart - 20 : start - starts[n - 1],
      );
      record.body = concat([u32(positions[i] - blockStart), u16(...offsets)]);
      rows = [];
      cellStarts = new Map();
    }
  });
}

export function buildHoursLogStream({
  companyName,
  contractorName,
  contractDate,
  month,
  days,
}: {
  companyName: string;
  contractorName: string;
  contractDate: string;
  month: string;
  days: HoursLogDay[];
}) {
  const [year, monthNumber, day] = contractDate.split("-");
  // The template's cells point at these texts by index, so the order matters.
  const texts: Text[] = [
    { value: "Dzień miesiąca" },
    { value: "Liczba godzin wykonywania zlecenia" },
    { value: "Podpis zleceniobiorcy" },
    { value: "Uwagi" },
    { value: "Suma" },
    {
      value: `Podpis zleceniodawcy lub osoby przez niego upoważnionej${"…".repeat(15)}`,
    },
    { value: `Firma: ${companyName}` },
    {
      value: `Ewidencja godzin wykonywania umowy zlecenia z dnia ${day}/${monthNumber}/${year} r.`,
      runs: [
        [0, 6],
        [56, 7],
      ],
    },
    { value: `Nazwisko i imię Zleceniobiorcy: ${contractorName}` },
    { value: `Miesiąc:  ${formatMonthLabel(month)}` },
  ];

  const template = Uint8Array.from(atob(HOURS_LOG_TEMPLATE), (c) => c.charCodeAt(0));
  const records = fillDays(parseRecords(template), days, texts);

  const sum = records.find(({ type }) => type === FORMULA)!;
  view(sum.body).setFloat64(6, sumHours(days), true);

  const sstIndex = records.findIndex(({ type }) => type === SST);
  const sstStart = records
    .slice(0, sstIndex)
    .reduce((offset, { body }) => offset + 4 + body.length, 0);
  records.splice(sstIndex, 2, ...sharedStrings(texts, sstStart));
  updateOffsets(records);

  return concat(records.flatMap(({ type, body }) => [u16(type, body.length), body]));
}

export function renderHoursLogBase64(input: Parameters<typeof buildHoursLogStream>[0]) {
  const file = CFB.utils.cfb_new();
  CFB.utils.cfb_del(file, "/\u0001Sh33tJ5");
  CFB.utils.cfb_add(file, "/Workbook", buildHoursLogStream(input));
  return CFB.write(file, { type: "base64" }) as string;
}
