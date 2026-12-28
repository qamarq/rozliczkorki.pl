import { format } from "date-fns";
import { pl } from "date-fns/locale";

export type HoursLogDay = { day: number; hours: number; remarks: string };

export function daysInMonth(month: string) {
  const [year, monthNumber] = month.split("-").map(Number);
  return new Date(year, monthNumber, 0).getDate();
}

export function formatMonthLabel(month: string) {
  return format(new Date(`${month}-01T12:00:00`), "LLLL yyyy", { locale: pl });
}

export function sumHours(days: { hours: number }[]) {
  return Math.round(days.reduce((sum, day) => sum + day.hours, 0) * 100) / 100;
}
