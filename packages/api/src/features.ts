import { TRPCError } from "@trpc/server";
import { protectedProcedure } from "./trpc";

export function hasHoursLog(user: { email: string; emailVerified: boolean }) {
  const allowed = (process.env.HOURS_LOG_EMAILS ?? "")
    .split(",")
    .map((email: string) => email.trim().toLowerCase())
    .filter(Boolean);
  return user.emailVerified && allowed.includes(user.email.toLowerCase());
}

export const hoursLogProcedure = protectedProcedure.use(({ ctx, next }) => {
  if (!hasHoursLog(ctx.session.user)) {
    throw new TRPCError({ code: "FORBIDDEN", message: "Brak dostępu do ewidencji" });
  }
  return next();
});
