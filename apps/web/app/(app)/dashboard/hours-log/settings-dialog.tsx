"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { trpc } from "@/lib/trpc/client";
import { ACTION, FIELD, FormCard, FormDialogContent, Segmented } from "../form-ui";

export type HoursLogSettings = {
  companyName: string;
  contractorName: string;
  contractDate: string | null;
  hourMinutes: number;
};

export function HoursLogSettingsDialog({
  open,
  onOpenChange,
  schoolId,
  settings,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  schoolId: string;
  settings: HoursLogSettings;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open && (
        <SettingsForm
          schoolId={schoolId}
          settings={settings}
          onClose={() => onOpenChange(false)}
        />
      )}
    </Dialog>
  );
}

function SettingsForm({
  schoolId,
  settings,
  onClose,
}: {
  schoolId: string;
  settings: HoursLogSettings;
  onClose: () => void;
}) {
  const utils = trpc.useUtils();
  const [companyName, setCompanyName] = useState(settings.companyName);
  const [contractorName, setContractorName] = useState(settings.contractorName);
  const [contractDate, setContractDate] = useState(settings.contractDate ?? "");
  const [hourMinutes, setHourMinutes] = useState<"45" | "60">(
    settings.hourMinutes === 45 ? "45" : "60",
  );

  const save = trpc.hoursLog.saveSettings.useMutation({
    onSuccess: () => {
      utils.hoursLog.get.invalidate();
      toast.success("Zapisano dane umowy");
      onClose();
    },
    onError: (e) => toast.error(e.message),
  });

  return (
    <FormDialogContent
      title="Dane umowy"
      description="Trafią do nagłówka ewidencji. Wystarczy uzupełnić je raz dla każdej szkółki."
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate({
          schoolId,
          companyName,
          contractorName,
          contractDate,
          hourMinutes: hourMinutes === "45" ? 45 : 60,
        });
      }}
      footer={
        <div className="ml-auto flex gap-2">
          <Button type="button" variant="outline" className={ACTION} onClick={onClose}>
            Anuluj
          </Button>
          <Button type="submit" className={ACTION} disabled={save.isPending}>
            Zapisz
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        <FormCard title="Nagłówek">
          <div className="flex flex-col gap-2">
            <Label htmlFor="hours-log-company">Firma zleceniodawcy</Label>
            <Input
              id="hours-log-company"
              required
              maxLength={200}
              className={FIELD}
              value={companyName}
              onChange={(e) => setCompanyName(e.target.value)}
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="hours-log-contractor">Imię i nazwisko zleceniobiorcy</Label>
            <Input
              id="hours-log-contractor"
              required
              maxLength={200}
              className={FIELD}
              value={contractorName}
              onChange={(e) => setContractorName(e.target.value)}
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="hours-log-date">Data zawarcia umowy zlecenia</Label>
            <Input
              id="hours-log-date"
              type="date"
              required
              className={FIELD}
              value={contractDate}
              onChange={(e) => setContractDate(e.target.value)}
            />
          </div>
        </FormCard>
        <FormCard title="Jedna godzina w ewidencji">
          <Segmented
            label="Jedna godzina w ewidencji"
            value={hourMinutes}
            onChange={setHourMinutes}
            options={[
              { value: "60", label: "60 minut" },
              { value: "45", label: "45 minut" },
            ]}
          />
        </FormCard>
      </div>
    </FormDialogContent>
  );
}
