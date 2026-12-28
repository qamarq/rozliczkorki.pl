import { hasHoursLog } from "@repo/api";
import { notFound } from "next/navigation";
import { getServerSession } from "@/lib/auth-server";
import { HoursLogView } from "./hours-log-view";

export default async function HoursLogPage() {
  const session = await getServerSession();
  if (!session || !hasHoursLog(session.user)) notFound();

  return <HoursLogView />;
}
