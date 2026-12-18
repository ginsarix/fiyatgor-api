import { zValidator } from "@hono/zod-validator";
import { hash as bcryptHash } from "bcrypt";
import { DrizzleQueryError, eq } from "drizzle-orm";
import type { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { DatabaseError } from "pg";
import { z } from "zod";
import { firmsConstraintErrors } from "../constants/messages.js";
import { db } from "../db/index.js";
import { firmsTable, type SelectableFirm } from "../db/schemas/firms.js";
import { jobsTable } from "../db/schemas/jobs.js";
import { usersTable } from "../db/schemas/users.js";
import {
  applyFirmDiaCredentialsVerification,
  resolveDiaApiKey,
  verifyFirmDiaCredentials,
  withEncryptedDiaPassword,
} from "../services/firm.js";
import { runProductSyncJob } from "../services/jobs/job-fns.js";
import { createJob } from "../services/jobs/scheduler.js";
import { aesEncrypt } from "../utils/aes-256-gcm.js";
import { toCronExpression } from "../utils/cron.js";
import {
  authFormValidation,
  firmFormValidation,
  jobValidation,
} from "../validations/zod.js";

export function registerSuperAdminRoutes(app: Hono) {
  app.post(
    "/superadmin/users",
    zValidator(
      "json",
      authFormValidation.extend({
        name: z.string().min(1),
        firmId: z.number().int().positive(),
        role: z.enum(["admin", "superadmin"]),
      }),
    ),
    async (c) => {
      const input = c.req.valid("json");

      const [existingUser] = await db
        .select()
        .from(usersTable)
        .where(eq(usersTable.email, input.email));

      if (existingUser)
        return c.json(
          { message: "Bu e-posta ile bir kullanıcı zaten kayıtlı" },
          409,
        );

      const hashedPassword = await bcryptHash(input.password, 12);

      const [createdUser] = await db
        .insert(usersTable)
        .values({
          firmId: input.firmId,
          name: input.name,
          email: input.email,
          password: hashedPassword,
          role: input.role,
        })
        .returning();

      c.header("Location", `/superadmin/users/${createdUser.id}`);

      return c.json(
        { message: "Kullanıcı başarıyla oluşturuldu", createdUser },
        201,
      );
    },
  );

  app.get("/superadmin/users", async (c) => {
    const users = await db.select().from(usersTable);

    return c.json(
      {
        message: "Kullanıcılar başarıyla getirildi",
        users: users.map((u) => ({
          ...u,
          password: undefined,
        })),
      },
      200,
    );
  });

  app.get("/superadmin/firms", async (c) => {
    const firms = await db.select().from(firmsTable);

    const strippedFirms = firms.map((f) => ({
      id: f.id,
      firmCode: f.firmCode,
      name: f.name,
      diaServerCode: f.diaServerCode,
      diaFirmCode: f.diaFirmCode,
      discountsEnabled: f.discountsEnabled,
      barcodeTypes: f.barcodeTypes,
      createdAt: f.createdAt,
      updatedAt: f.updatedAt,
    }));

    return c.json(
      { message: "Firmalar başarıyla getirildi", firms: strippedFirms },
      200,
    );
  });

  app.get("/superadmin/firms/:id", async (c) => {
    const id = c.req.param("id");

    const [firm] = await db
      .select()
      .from(firmsTable)
      .where(eq(firmsTable.id, Number(id)));

    if (!firm) return c.json({ message: "Firma bulunamadı" }, 404);

    return c.json({ message: "Firma başarıyla getirildi" }, 200);
  });

  app.patch(
    "/superadmin/firms/:id",
    zValidator("json", firmFormValidation.partial()),
    async (c) => {
      const id = c.req.param("id");
      const input = c.req.valid("json");

      const [firm] = await db
        .select()
        .from(firmsTable)
        .where(eq(firmsTable.id, Number(id)));

      if (!firm) return c.json({ message: "Firma bulunamadı" }, 404);

      // throws a DiaLoginError (422) before anything is saved if DIA rejects the new credentials
      const verification = await verifyFirmDiaCredentials(firm, input);

      const [updatedFirm] = await db
        .update(firmsTable)
        .set({
          ...withEncryptedDiaPassword(input),
          diaApiKey: resolveDiaApiKey(firm, input),
        })
        .where(eq(firmsTable.id, Number(id)))
        .returning();

      const warning = await applyFirmDiaCredentialsVerification(
        updatedFirm.id,
        verification,
      );

      return c.json(
        {
          message: "Firma başarıyla güncellendi",
          // the stored credentials stay on the server, like in the firm list
          updatedFirm: {
            ...updatedFirm,
            diaUsername: undefined,
            diaPassword: undefined,
            diaApiKey: undefined,
          },
          warning,
        },
        200,
      );
    },
  );

  app.delete("/superadmin/firms/:id", async (c) => {
    const id = c.req.param("id");

    const [firm] = await db
      .select()
      .from(firmsTable)
      .where(eq(firmsTable.id, Number(id)));

    if (!firm) return c.json({ message: "Firma bulunamadı" }, 404);

    await db.delete(firmsTable).where(eq(firmsTable.id, Number(id)));

    return c.json({ message: "Firma başarıyla silindi" }, 200);
  });

  app.post(
    "/superadmin/firms",
    zValidator(
      "json",
      z
        .object({ firm: firmFormValidation, job: jobValidation.nullish() })
        .superRefine((data, ctx) => {
          if (
            data.job &&
            (!data.firm.diaServerCode || !data.firm.diaFirmCode)
          ) {
            ctx.addIssue({
              code: "custom",
              message: "DIA bağlantı bilgileri olmadan komut eklenemez",
              path: ["firm"],
            });
          }
        }),
    ),
    async (c) => {
      const input = c.req.valid("json");

      // throws a DiaLoginError (422) before anything is saved if DIA rejects the credentials
      const verification = await verifyFirmDiaCredentials(null, input.firm);

      let createdFirm: SelectableFirm;

      try {
        [createdFirm] = await db
          .insert(firmsTable)
          .values({
            ...input.firm,
            diaApiKey: input.firm.diaApiKey,
            diaPassword: input.firm.diaPassword
              ? aesEncrypt(input.firm.diaPassword)
              : null,
          })
          .returning();
      } catch (error) {
        if (error instanceof DrizzleQueryError) {
          if (error.cause instanceof DatabaseError) {
            if (error.cause.code === "23505") {
              const message = error.cause.constraint
                ? firmsConstraintErrors[
                    error.cause.constraint as keyof typeof firmsConstraintErrors
                  ]
                : "Çakışma hatası";

              throw new HTTPException(409, {
                message,
              });
            }
          }
        }

        throw error;
      }

      if (input.job) {
        const [createdJob] = await db
          .insert(jobsTable)
          .values({ ...input.job, firmId: createdFirm.id })
          .returning({ id: jobsTable.id });

        createJob(
          createdJob.id,
          toCronExpression(input.job.frequency, input.job.unit),
          () =>
            runProductSyncJob(
              db,
              // biome-ignore  lint/style/noNonNullAssertion: already validated at middleware
              createdFirm.diaServerCode!,
              // biome-ignore  lint/style/noNonNullAssertion: already validated at middleware
              createdFirm.diaFirmCode!,
              createdJob.id,
              {
                firmId: createdFirm.id,
                priceField: createdFirm.priceField,
                maxProductNameCharacters: createdFirm.maxProductNameCharacters,
              },
            ).catch((err) => console.error("Job failed: ", err)),
        );
      }

      const warning = await applyFirmDiaCredentialsVerification(
        createdFirm.id,
        verification,
      );

      c.header("Location", `/superadmin/firm/${createdFirm.id}`);
      return c.json(
        { message: "Firma başarıyla oluşturuldu", createdFirm, warning },
        201,
      );
    },
  );
}
