import { describe, expect, it } from "vitest";
import { decodeCsvFileBytes, parseCsvClient, parseValue } from "./helpers";

describe("CSV dataset parsing", () => {
  it("preserves unsafe integer values as strings", () => {
    expect(parseValue("107505301260286111")).toBe("107505301260286111");
    expect(parseValue('{"input_number":107505301260286111}')).toEqual({
      input_number: "107505301260286111",
    });
  });

  it("keeps safe numbers as numbers", () => {
    expect(parseValue("42")).toBe(42);
    expect(parseValue("3.4")).toBe(3.4);
    expect(parseValue('{"safe_number":42}')).toEqual({ safe_number: 42 });
  });

  it("preserves unsafe decimal values as strings", () => {
    expect(parseValue("0.123456789012345678")).toBe("0.123456789012345678");
    expect(parseValue("12345678901234.567")).toBe("12345678901234.567");
    expect(parseValue('{"amount":0.123456789012345678}')).toEqual({
      amount: "0.123456789012345678",
    });
  });

  it("infers unsafe decimal columns as strings", async () => {
    const file = new File(["amount\n0.123456789012345678\n"], "amounts.csv", {
      type: "text/csv",
    });

    const preview = await parseCsvClient(file, {
      isPreview: true,
      collectSamples: true,
    });

    expect(preview.columns[0]).toMatchObject({
      name: "amount",
      inferredType: "string",
    });
  });

  it("keeps case-insensitive boolean fallback behavior", () => {
    expect(parseValue("true")).toBe(true);
    expect(parseValue("FALSE")).toBe(false);
  });

  it("decodes GB18030 CSV bytes when UTF-8 would produce replacement characters", () => {
    // "产品" in GB18030
    const gbBytes = new Uint8Array([0xb2, 0xfa, 0xc6, 0xb7]);
    const decoded = decodeCsvFileBytes(gbBytes);
    expect(decoded).toBe("产品");
  });

  it("prefers UTF-8 when the file is valid UTF-8", () => {
    const utf8Bytes = new TextEncoder().encode("产品,English");
    expect(decodeCsvFileBytes(utf8Bytes)).toBe("产品,English");
  });

  it("strips the UTF-8 BOM", () => {
    const bomBytes = new Uint8Array([
      0xef,
      0xbb,
      0xbf,
      ...new TextEncoder().encode("产品"),
    ]);
    expect(decodeCsvFileBytes(bomBytes)).toBe("产品");
  });

  it("parses a GB18030-encoded CSV file end to end", async () => {
    // "名称\n产品\n" in GB18030
    const gbCsv = new Uint8Array([
      0xc3, 0xfb, 0xb3, 0xc6, 0x0a, 0xb2, 0xfa, 0xc6, 0xb7, 0x0a,
    ]);
    const file = new File([gbCsv], "gbk.csv", { type: "text/csv" });

    const preview = await parseCsvClient(file, {
      isPreview: true,
      collectSamples: true,
    });

    expect(preview.columns[0]?.name).toBe("名称");
    expect(preview.previewRows[0]?.[0]).toBe("产品");
  });
});
