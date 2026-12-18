import { Hono } from "hono";
import { describe, expect, it, vi } from "vitest";
import { registerSuperAdminRoutes } from "../routes/super-admin.js";

vi.mock("../db/index.js", () => ({
  db: {
    select: () => ({
      from: async () => [
        { id: 1, diaPassword: "secret", barcodeTypes: ["ean-8", "qr"] },
      ],
    }),
  },
}));

describe("GET /superadmin/firms", () => {
  // the edit dialog is filled from this list, a missing field shows as unset and saving it
  // overwrites the firm's stored value
  it("includes each firm's barcode types", async () => {
    const app = new Hono();
    registerSuperAdminRoutes(app);

    const res = await app.request("/superadmin/firms");
    const { firms } = await res.json();

    expect(firms[0].barcodeTypes).toEqual(["ean-8", "qr"]);
    expect(firms[0]).not.toHaveProperty("diaPassword");
  });
});
