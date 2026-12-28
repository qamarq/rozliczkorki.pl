import {
  daysInMonth,
  formatMonthLabel,
  lessonEndsAt,
  sumHours,
  type HoursLogDay,
} from "@repo/shared";
import ExcelJS from "exceljs";
import { zonedParts } from "./time-zone";

type LoggedLesson = { startsAt: Date; durationMinutes: number; studentName: string };

export function buildHoursLogDays(
  rows: LoggedLesson[],
  month: string,
  hourMinutes: number,
  timeZone: string,
): HoursLogDay[] {
  const byDay = new Map<number, LoggedLesson[]>();
  for (const row of rows) {
    const { day } = zonedParts(row.startsAt, timeZone);
    byDay.set(day, [...(byDay.get(day) ?? []), row]);
  }

  return Array.from({ length: daysInMonth(month) }, (_, index) => {
    const day = index + 1;
    const sorted = (byDay.get(day) ?? []).sort(
      (a, b) => a.startsAt.getTime() - b.startsAt.getTime(),
    );

    // Lessons running at the same time are one group, so their hours count once.
    const groups: { start: number; end: number; names: string[] }[] = [];
    for (const lesson of sorted) {
      const start = lesson.startsAt.getTime();
      const end = lessonEndsAt(lesson).getTime();
      const last = groups.at(-1);
      if (last && start < last.end) {
        last.end = Math.max(last.end, end);
        if (!last.names.includes(lesson.studentName)) last.names.push(lesson.studentName);
      } else {
        groups.push({ start, end, names: [lesson.studentName] });
      }
    }

    const minutes = groups.reduce((sum, g) => sum + (g.end - g.start) / 60_000, 0);
    return {
      day,
      hours: Math.round((minutes / hourMinutes) * 100) / 100,
      remarks: [...new Set(groups.map((g) => g.names.join(" i ")))].join(", "),
    };
  });
}

const COLUMN_WIDTHS = [9.14, 3.53, 9.14, 11.33, 9.66, 9.14, 9.14, 9.14, 22.5, 5.17];
const HEADER_ROW = 13;
const FIRST_DAY_ROW = HEADER_ROW + 1;
const REMARKS_LINE_CHARS = 34;

const thin = { style: "thin" } as const;
const medium = { style: "medium" } as const;
const boxed = (line: typeof thin | typeof medium) => ({
  top: line,
  bottom: line,
  left: line,
  right: line,
});

export async function renderHoursLogBase64({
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
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Ewidencja", {
    pageSetup: {
      paperSize: 9,
      orientation: "portrait",
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 1,
      horizontalCentered: true,
    },
  });
  COLUMN_WIDTHS.forEach((width, index) => {
    sheet.getColumn(index + 1).width = width;
  });

  const put = (
    range: string,
    value: ExcelJS.CellValue,
    style: {
      size?: number;
      bold?: boolean;
      align?: ExcelJS.Alignment["horizontal"];
      wrap?: boolean;
      border?: Partial<ExcelJS.Borders>;
    } = {},
  ) => {
    const [anchor] = range.split(":");
    if (range.includes(":")) sheet.mergeCells(range);
    const cell = sheet.getCell(anchor);
    cell.value = value;
    cell.font = { name: "Calibri", size: style.size ?? 11, bold: style.bold ?? false };
    cell.alignment = {
      horizontal: style.align ?? "left",
      vertical: "middle",
      wrapText: style.wrap ?? false,
    };
    if (style.border) cell.border = style.border;
  };

  const heights: Record<number, number> = { 1: 21, 2: 14.25, 4: 15, 5: 15, 6: 1.5 };
  for (const [row, height] of Object.entries(heights)) {
    sheet.getRow(Number(row)).height = height;
  }
  for (const row of [3, 7, 12]) sheet.getRow(row).hidden = true;
  sheet.getRow(HEADER_ROW).height = 40.5;

  const [year, monthNumber, day] = contractDate.split("-");
  put("A1:G1", `Firma: ${companyName}`, { size: 9 });
  put(
    "A2:J4",
    `Ewidencja godzin wykonywania umowy zlecenia z dnia ${day}/${monthNumber}/${year} r.`,
    { size: 12, bold: true, align: "center", wrap: true },
  );
  put("A8:D9", `Miesiąc:  ${formatMonthLabel(month)}`, { bold: true, wrap: true });
  put("A10:F10", `Nazwisko i imię Zleceniobiorcy: ${contractorName}`, { bold: true });

  const header = {
    size: 10,
    bold: true,
    align: "center",
    wrap: true,
    border: boxed(medium),
  } as const;
  put(`C${HEADER_ROW}`, "Dzień miesiąca", header);
  put(`D${HEADER_ROW}:E${HEADER_ROW}`, "Liczba godzin wykonywania zlecenia", header);
  put(`F${HEADER_ROW}:G${HEADER_ROW}`, "Podpis zleceniobiorcy", header);
  put(`H${HEADER_ROW}:I${HEADER_ROW}`, "Uwagi", header);

  days.forEach((entry, index) => {
    const row = FIRST_DAY_ROW + index;
    const lines = Math.max(1, Math.ceil(entry.remarks.length / REMARKS_LINE_CHARS));
    sheet.getRow(row).height = Math.max(18.6, lines * 15);
    put(`C${row}`, entry.day, { align: "center", border: boxed(thin) });
    put(`D${row}:E${row}`, entry.hours || null, { align: "center", border: boxed(thin) });
    put(`F${row}:G${row}`, null, { border: boxed(thin) });
    put(`H${row}:I${row}`, entry.remarks || null, { wrap: true, border: boxed(thin) });
  });

  const sumRow = FIRST_DAY_ROW + days.length;
  sheet.getRow(sumRow).height = 18.6;
  put(`C${sumRow}`, "Suma", {
    size: 10,
    bold: true,
    align: "center",
    border: boxed(medium),
  });
  put(
    `D${sumRow}:E${sumRow}`,
    { formula: `SUM(D${FIRST_DAY_ROW}:D${sumRow - 1})`, result: sumHours(days) },
    { align: "center", border: boxed(medium) },
  );
  put(
    `D${sumRow + 2}:J${sumRow + 3}`,
    `Podpis zleceniodawcy lub osoby przez niego upoważnionej${"…".repeat(16)}`,
  );

  const bytes = new Uint8Array(await workbook.xlsx.writeBuffer());
  return btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(""));
}

export function hoursLogFileName(contractorName: string, month: string) {
  const label = formatMonthLabel(month);
  const name = contractorName.replace(/[\\/:*?"<>|]/g, " ").trim();
  return `${name} - ${label.charAt(0).toUpperCase()}${label.slice(1)}.xlsx`;
}
