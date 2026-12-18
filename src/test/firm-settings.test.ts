import { Hono } from "hono";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { registerPublicRoutes } from "../routes/public.js";
import {
  getFirmSettingsByFirmCode,
  getFirmSettingsByServerCode,
} from "../services/firm.js";

// only the DB lookups are replaced
vi.mock("../services/firm.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../services/firm.js")>()),
  getFirmSettingsByFirmCode: vi.fn(),
  getFirmSettingsByServerCode: vi.fn(),
}));

const app = new Hono();
registerPublicRoutes(app);

beforeEach(() => {
  vi.resetAllMocks();
});

describe.each([
  {
    path: "/firms/00001/settings",
    code: "00001",
    lookup: getFirmSettingsByFirmCode,
    notFound: "00001 firma kodlu bir firma bulunamadı",
  },
  {
    path: "/servers/diademo/settings",
    code: "diademo",
    lookup: getFirmSettingsByServerCode,
    notFound: "diademo sunucu kodlu bir firma bulunamadı",
  },
])("GET $path", ({ path, code, lookup, notFound }) => {
  it("returns the firm's barcode types", async () => {
    vi.mocked(lookup).mockResolvedValue({ barcodeTypes: ["qr"] });

    const res = await app.request(path);

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ barcodeTypes: ["qr"] });
    expect(lookup).toHaveBeenCalledWith(expect.anything(), code);
  });

  it("responds with 404 when there is no such firm", async () => {
    vi.mocked(lookup).mockResolvedValue(null);

    const res = await app.request(path);

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ message: notFound });
  });
});
