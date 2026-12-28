"use client";

import { formatMonthLabel, sumHours } from "@repo/shared";
import { addMonths, format } from "date-fns";
import { pl } from "date-fns/locale";
import {
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  RotateCcw,
  School,
} from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";
import { SELECT } from "../form-ui";
import { PageHeader } from "../page-header";
import { HoursLogSettingsDialog } from "./settings-dialog";

const XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

const hoursFormatter = new Intl.NumberFormat("pl-PL", { maximumFractionDigits: 2 });

type Edit = { hours?: string; remarks?: string };

function parseHours(value: string) {
  const hours = Number(value.trim().replace(",", "."));
  return Number.isFinite(hours) && hours >= 0 && hours <= 24
    ? Math.round(hours * 100) / 100
    : null;
}

function downloadBase64(fileName: string, base64: string) {
  const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes], { type: XLSX_TYPE }));
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function HoursLogView() {
  const [month, setMonth] = useState(() => format(new Date(), "yyyy-MM"));
  const [pickedSchoolId, setPickedSchoolId] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [edits, setEdits] = useState<Record<string, Record<number, Edit>>>({});

  const { data: schools, isLoading: schoolsLoading } = trpc.schools.list.useQuery();
  const schoolId = pickedSchoolId ?? schools?.[0]?.id ?? null;
  const { data, error } = trpc.hoursLog.get.useQuery(
    { schoolId: schoolId ?? "", month },
    { enabled: !!schoolId },
  );

  const exportLog = trpc.hoursLog.export.useMutation({
    onSuccess: ({ fileName, base64 }) => downloadBase64(fileName, base64),
    onError: (e) => toast.error(e.message),
  });

  const sheetKey = `${schoolId}:${month}`;
  const sheetEdits = edits[sheetKey] ?? {};
  const rows = (data?.days ?? []).map((entry) => {
    const edit = sheetEdits[entry.day];
    const hoursText =
      edit?.hours ?? (entry.hours ? hoursFormatter.format(entry.hours) : "");
    return {
      day: entry.day,
      hoursText,
      hours: parseHours(hoursText),
      remarks: edit?.remarks ?? entry.remarks,
    };
  });
  const invalid = rows.some((row) => row.hours === null);
  const total = sumHours(rows.map((row) => ({ hours: row.hours ?? 0 })));
  const missingSettings = !!data && !data.settings.contractDate;

  const shiftMonth = (offset: number) =>
    setMonth(format(addMonths(new Date(`${month}-01T12:00:00`), offset), "yyyy-MM"));

  const editDay = (day: number, change: Edit) =>
    setEdits((current) => ({
      ...current,
      [sheetKey]: {
        ...current[sheetKey],
        [day]: { ...current[sheetKey]?.[day], ...change },
      },
    }));

  const resetEdits = () => setEdits((current) => ({ ...current, [sheetKey]: {} }));

  function onDownload() {
    if (!schoolId) return;
    if (missingSettings) {
      setSettingsOpen(true);
      return;
    }
    exportLog.mutate({
      schoolId,
      month,
      days: rows.map((row) => ({
        day: row.day,
        hours: row.hours ?? 0,
        remarks: row.remarks.trim(),
      })),
    });
  }

  if (!schoolsLoading && schools?.length === 0) {
    return (
      <div className="flex flex-col gap-5">
        <PageHeader title="Ewidencja godzin" />
        <Card className="items-center gap-2 py-12 text-center">
          <School className="text-muted-foreground size-8" />
          <p className="font-medium">Brak szkółek</p>
          <p className="text-muted-foreground text-sm">
            Ewidencja powstaje z zajęć uczniów przypisanych do szkółki.
          </p>
          <Button asChild size="xl" className="mt-2">
            <Link href="/dashboard/schools">Dodaj szkółkę</Link>
          </Button>
        </Card>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Ewidencja godzin"
        description="Godziny z zajęć, które już się odbyły. Przed pobraniem możesz je poprawić."
        actions={
          <>
            <Button
              variant="outline"
              size="xl"
              disabled={!data}
              onClick={() => setSettingsOpen(true)}
            >
              <FileText className="size-4" />
              Dane umowy
            </Button>
            <Button
              size="xl"
              disabled={!data || invalid || exportLog.isPending}
              onClick={onDownload}
            >
              <Download className="size-4" />
              {exportLog.isPending ? "Generowanie…" : "Pobierz Excel"}
            </Button>
          </>
        }
      />

      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-1">
          <Button
            variant="outline"
            size="icon-xl"
            aria-label="Poprzedni miesiąc"
            onClick={() => shiftMonth(-1)}
          >
            <ChevronLeft className="size-4" />
          </Button>
          <span className="min-w-40 text-center font-semibold tabular-nums first-letter:uppercase">
            {formatMonthLabel(month)}
          </span>
          <Button
            variant="outline"
            size="icon-xl"
            aria-label="Następny miesiąc"
            onClick={() => shiftMonth(1)}
          >
            <ChevronRight className="size-4" />
          </Button>
        </div>
        {schools && schoolId && (
          <div className="w-full sm:w-64">
            <Select value={schoolId} onValueChange={setPickedSchoolId}>
              <SelectTrigger className={SELECT} aria-label="Szkółka">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {schools.map((school) => (
                  <SelectItem key={school.id} value={school.id}>
                    {school.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}
        {Object.keys(sheetEdits).length > 0 && (
          <Button variant="ghost" size="xl" onClick={resetEdits}>
            <RotateCcw className="size-4" />
            Przywróć z kalendarza
          </Button>
        )}
      </div>

      {error && <p className="text-destructive text-sm">{error.message}</p>}
      {!data && !error && <p className="text-muted-foreground text-sm">Ładowanie…</p>}

      {data && (
        <Card className="gap-0 p-0">
          <div className="text-muted-foreground grid grid-cols-[4.5rem_5rem_1fr] gap-3 border-b px-4 py-3 text-xs font-semibold uppercase tracking-[0.08em]">
            <span>Dzień</span>
            <span>Godziny</span>
            <span>Uwagi</span>
          </div>
          <div className="divide-y">
            {rows.map((row) => {
              const date = new Date(`${month}-${String(row.day).padStart(2, "0")}T12:00`);
              return (
                <div
                  key={row.day}
                  className={cn(
                    "grid grid-cols-[4.5rem_5rem_1fr] items-center gap-3 px-4 py-1.5",
                    !row.hoursText && !row.remarks && "text-muted-foreground",
                  )}
                >
                  <span className="text-sm tabular-nums">
                    <span className="inline-block w-6 font-semibold">{row.day}</span>
                    <span className="text-muted-foreground text-xs">
                      {format(date, "EEEEEE", { locale: pl })}
                    </span>
                  </span>
                  <Input
                    inputMode="decimal"
                    aria-label={`Godziny, dzień ${row.day}`}
                    aria-invalid={row.hours === null}
                    className="text-center tabular-nums"
                    value={row.hoursText}
                    onChange={(e) => editDay(row.day, { hours: e.target.value })}
                  />
                  <Input
                    aria-label={`Uwagi, dzień ${row.day}`}
                    maxLength={300}
                    value={row.remarks}
                    onChange={(e) => editDay(row.day, { remarks: e.target.value })}
                  />
                </div>
              );
            })}
          </div>
          <div className="grid grid-cols-[4.5rem_5rem_1fr] items-center gap-3 border-t px-4 py-3 font-semibold">
            <span>Suma</span>
            <span className="text-center text-lg font-bold tabular-nums">
              {hoursFormatter.format(total)}
            </span>
          </div>
        </Card>
      )}

      {data && schoolId && (
        <HoursLogSettingsDialog
          open={settingsOpen}
          onOpenChange={setSettingsOpen}
          schoolId={schoolId}
          settings={data.settings}
        />
      )}
    </div>
  );
}
