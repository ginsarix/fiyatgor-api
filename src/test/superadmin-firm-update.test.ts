import { Hono } from "hono";
import { describe, expect, it, vi } from "vitest";
import { registerSuperAdminRoutes } from "../routes/super-admin.js";

const { storedFirm } = vi.hoisted(() => ({
  storedFirm: {
    id: 1,
    name: "Test",
    diaServerCode: "diademo",
    diaUsername: "user",
    diaPassword: "encrypted",
    diaApiKey: "key",
  },
}));

vi.mock("../db/index.js", () => ({
  db: {
    select: () => ({ from: () => ({ where: async () => [storedFirm] }) }),
    update: () => ({
      set: (values: object) => ({
        where: () => ({
          returning: async () => [{ ...storedFirm, ...values }],
        }),
      }),
    }),
  },
}));

describe("PATCH /superadmin/firms/:id", () => {
  // same as GET /superadmin/firms, the stored credentials stay on the server
  it("doesn't return the firm's DIA credentials", async () => {
    const app = new Hono();
    registerSuperAdminRoutes(app);

    const res = await app.request("/superadmin/firms/1", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Yeni ad" }),
    });

    expect(res.status).toBe(200);
    expect((await res.json()).updatedFirm).toEqual({
      id: 1,
      name: "Yeni ad",
      diaServerCode: "diademo",
    });
  });
});
