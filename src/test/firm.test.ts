import { describe, expect, it } from "vitest";
import {
  pendingDiaCredentials,
  resolveDiaApiKey,
  withEncryptedDiaPassword,
} from "../services/firm.js";
import { aesDecrypt, aesEncrypt } from "../utils/aes-256-gcm.js";
import { firmFormValidation } from "../validations/zod.js";

describe("withEncryptedDiaPassword", () => {
  it("never passes the plaintext password through", () => {
    const values = withEncryptedDiaPassword({
      name: "Test",
      diaPassword: "hunter2",
    });

    expect(values.diaPassword).not.toBe("hunter2");
    expect(aesDecrypt(values.diaPassword as string)).toBe("hunter2");
  });

  it("keeps the other fields as they are", () => {
    const values = withEncryptedDiaPassword({
      name: "Test",
      diaPassword: "hunter2",
    });

    expect(values.name).toBe("Test");
  });

  it("leaves the stored password untouched when none is given", () => {
    // undefined columns are skipped by drizzle's .set()
    const values = withEncryptedDiaPassword({
      name: "Test",
      diaPassword: undefined,
    });

    expect(values.diaPassword).toBeUndefined();
  });
});

describe("pendingDiaCredentials", () => {
  const storedFirm = {
    diaServerCode: "diademo",
    diaUsername: "user",
    diaPassword: aesEncrypt("old-pass"),
    diaApiKey: "",
  };

  it("returns nothing to check when the save doesn't touch DIA credentials", () => {
    expect(pendingDiaCredentials(storedFirm, { name: "Yeni ad" })).toBeNull();
  });

  // the settings form always sends the (prefilled) username and API key back
  it("returns nothing to check when the credentials sent are the stored ones", () => {
    expect(
      pendingDiaCredentials(storedFirm, { diaUsername: "user", diaApiKey: "" }),
    ).toBeNull();
  });

  it("checks a new password together with the stored username and API key", () => {
    expect(
      pendingDiaCredentials(storedFirm, { diaPassword: "new-pass" }),
    ).toEqual({
      serverCode: "diademo",
      credentials: { username: "user", password: "new-pass", apiKey: "" },
    });
  });

  it("checks a new username with the stored password decrypted", () => {
    expect(
      pendingDiaCredentials(storedFirm, {
        diaUsername: "other",
        diaApiKey: "",
      }),
    ).toEqual({
      serverCode: "diademo",
      credentials: { username: "other", password: "old-pass", apiKey: "" },
    });
  });

  // the superadmin dialog doesn't know the stored key, so it leaves it out
  it("checks the stored API key when none is sent", () => {
    const firmWithApiKey = { ...storedFirm, diaApiKey: "key" };

    expect(
      pendingDiaCredentials(firmWithApiKey, { diaUsername: "other" }),
    ).toEqual({
      serverCode: "diademo",
      credentials: { username: "other", password: "old-pass", apiKey: "key" },
    });
  });

  it("has nothing to check when a firm with an API key is saved without sending it", () => {
    const firmWithApiKey = { ...storedFirm, diaApiKey: "key" };

    expect(pendingDiaCredentials(firmWithApiKey, { name: "Yeni ad" })).toBeNull();
  });

  it("checks every credential of a new firm", () => {
    expect(
      pendingDiaCredentials(null, {
        diaServerCode: "diademo",
        diaUsername: "user",
        diaPassword: "pass",
        diaApiKey: "key",
      }),
    ).toEqual({
      serverCode: "diademo",
      credentials: { username: "user", password: "pass", apiKey: "key" },
    });
  });

  it("returns nothing to check when the resulting credentials are incomplete", () => {
    expect(
      pendingDiaCredentials(null, {
        diaServerCode: "diademo",
        diaUsername: "user",
      }),
    ).toBeNull();
  });
});

describe("resolveDiaApiKey", () => {
  it("keeps the stored key when none is sent", () => {
    expect(resolveDiaApiKey({ diaApiKey: "key" }, {})).toBe("key");
  });

  it("clears the key when an empty one is sent", () => {
    expect(resolveDiaApiKey({ diaApiKey: "key" }, { diaApiKey: "" })).toBe("");
  });

  // DIA logins need a string, some firms use an empty key
  it("never returns null", () => {
    expect(resolveDiaApiKey({ diaApiKey: null }, {})).toBe("");
  });
});

describe("firm update validation", () => {
  it("doesn't add fields that weren't sent, they would overwrite the stored ones", () => {
    expect(firmFormValidation.partial().parse({ name: "Test" })).toEqual({
      name: "Test",
    });
  });
});
