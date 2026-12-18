import { describe, expect, it } from "vitest";
import { DEFAULT_BARCODE_TYPES } from "../constants/barcodes.js";
import { firmFormValidation } from "../validations/zod.js";

// both firm PATCH routes validate with this
const schema = firmFormValidation.partial();

describe("firm barcode types", () => {
  it("leaves the list out when it isn't sent, so other updates don't reset it", () => {
    expect(schema.parse({ name: "Test" })).not.toHaveProperty("barcodeTypes");
  });

  it("removes duplicates", () => {
    expect(
      schema.parse({ barcodeTypes: ["qr", "qr", "ean-8"] }).barcodeTypes,
    ).toEqual(["qr", "ean-8"]);
  });

  it("rejects an empty list", () => {
    expect(schema.safeParse({ barcodeTypes: [] }).success).toBe(false);
  });

  it("rejects unknown types", () => {
    expect(schema.safeParse({ barcodeTypes: ["aztec"] }).success).toBe(false);
  });

  it("has QR on and Code 93 off by default", () => {
    expect(DEFAULT_BARCODE_TYPES).toEqual([
      "ean-13",
      "upc-a",
      "ean-8",
      "upc-e",
      "code-128",
      "qr",
    ]);
  });
});
