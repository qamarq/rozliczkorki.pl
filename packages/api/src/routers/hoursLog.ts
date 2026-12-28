import {
  hoursLogSettings,
  lessons,
  schools,
  students,
  type db as Database,
} from "@repo/db";
import { daysInMonth } from "@repo/shared";
import { TRPCError } from "@trpc/server";
import { and, eq, gte, lt, lte, ne } from "drizzle-orm";
import { z } from "zod";
import { hoursLogProcedure } from "../features";
import { buildHoursLogDays, hoursLogFileName } from "../hours-log";
import { renderHoursLogBase64 } from "../hours-log-file";
import { DEFAULT_TIME_ZONE, timeZoneSchema, zonedDateTime } from "../time-zone";
import { router } from "../trpc";

const monthSchema = z.string().regex(/^20\d{2}-(0[1-9]|1[0-2])$/);

async function schoolWithSettings(db: typeof Database, userId: string, schoolId: string) {
  const [row] = await db
    .select({ school: schools, settings: hoursLogSettings })
    .from(schools)
    .leftJoin(hoursLogSettings, eq(hoursLogSettings.schoolId, schools.id))
    .where(and(eq(schools.id, schoolId), eq(schools.userId, userId)));
  if (!row) {
    throw new TRPCError({ code: "NOT_FOUND", message: "Nie znaleziono szkółki" });
  }
  return row;
}

export const hoursLogRouter = router({
  get: hoursLogProcedure
    .input(
      z.object({
        schoolId: z.string().uuid(),
        month: monthSchema,
        timeZone: timeZoneSchema.default(DEFAULT_TIME_ZONE),
      }),
    )
    .query(async ({ ctx, input }) => {
      const user = ctx.session.user;
      const { school, settings } = await schoolWithSettings(
        ctx.db,
        user.id,
        input.schoolId,
      );

      const [year, month] = input.month.split("-").map(Number);
      const midnight = { day: 1, hour: 0, minute: 0 };
      const from = zonedDateTime({ year, month, ...midnight }, input.timeZone);
      const to = zonedDateTime({ year, month: month + 1, ...midnight }, input.timeZone);

      const rows = await ctx.db
        .select({
          startsAt: lessons.startsAt,
          durationMinutes: lessons.durationMinutes,
          studentName: students.name,
        })
        .from(lessons)
        .innerJoin(students, eq(lessons.studentId, students.id))
        .where(
          and(
            eq(lessons.userId, user.id),
            eq(students.schoolId, school.id),
            ne(lessons.status, "cancelled"),
            gte(lessons.startsAt, from),
            lt(lessons.startsAt, to),
            lte(lessons.startsAt, new Date()),
          ),
        );

      const hourMinutes = settings?.hourMinutes ?? 60;
      return {
        settings: {
          companyName: settings?.companyName ?? school.name,
          contractorName: settings?.contractorName ?? user.name,
          contractDate: settings?.contractDate ?? null,
          hourMinutes,
        },
        days: buildHoursLogDays(rows, input.month, hourMinutes, input.timeZone),
      };
    }),

  saveSettings: hoursLogProcedure
    .input(
      z.object({
        schoolId: z.string().uuid(),
        companyName: z.string().trim().min(1).max(200),
        contractorName: z.string().trim().min(1).max(200),
        contractDate: z.string().date(),
        hourMinutes: z.union([z.literal(45), z.literal(60)]),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const { schoolId, ...values } = input;
      await schoolWithSettings(ctx.db, ctx.session.user.id, schoolId);
      await ctx.db
        .insert(hoursLogSettings)
        .values({ userId: ctx.session.user.id, schoolId, ...values })
        .onConflictDoUpdate({
          target: hoursLogSettings.schoolId,
          set: { ...values, updatedAt: new Date() },
        });
      return { success: true };
    }),

  export: hoursLogProcedure
    .input(
      z
        .object({
          schoolId: z.string().uuid(),
          month: monthSchema,
          days: z.array(
            z.object({
              day: z.number().int(),
              hours: z.number().min(0).max(24),
              remarks: z.string().max(300),
            }),
          ),
        })
        .refine(
          ({ month, days }) =>
            days.length === daysInMonth(month) && days.every((d, i) => d.day === i + 1),
          { message: "Lista dni nie pasuje do miesiąca" },
        ),
    )
    .mutation(async ({ ctx, input }) => {
      const { settings } = await schoolWithSettings(
        ctx.db,
        ctx.session.user.id,
        input.schoolId,
      );
      if (!settings) {
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message: "Najpierw uzupełnij dane umowy",
        });
      }
      return {
        fileName: hoursLogFileName(settings.contractorName, input.month),
        base64: renderHoursLogBase64({ ...settings, ...input }),
      };
    }),
});
