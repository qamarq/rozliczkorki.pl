import {
  daysInMonth,
  formatMonthLabel,
  lessonEndsAt,
  type HoursLogDay,
} from "@repo/shared";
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

export function hoursLogFileName(contractorName: string, month: string) {
  const label = formatMonthLabel(month);
  const name = contractorName.replace(/[\\/:*?"<>|]/g, " ").trim();
  return `${name} - ${label.charAt(0).toUpperCase()}${label.slice(1)}.xls`;
}
