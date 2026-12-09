import { describe, expect, it } from "vitest";
import { amount, cursor, filters, hoursOf, integer, limitOf } from "../src/common";

describe("parameter numbering", () => {
  it("numbers cursor, then filters, then the limit", () => {
    const f = filters("1137918:12", "event_index");
    f.add("section = ?", "computeChannel");
    f.add("(height, ext_index) in (select height, ext_index from extrinsics where signer = ?)", "5Alice");
    expect(f.where()).toBe("(height, event_index) < ($1, $2) and section = $3 and (height, ext_index) in (select height, ext_index from extrinsics where signer = $4)");
    expect(f.limitPlaceholder()).toBe("$5");
    expect(f.paramsWithLimit(25)).toEqual([1137918, 12, "computeChannel", "5Alice", 25]);
  });

  it("starts numbering after one when there is no cursor", () => {
    const f = filters(undefined, "ext_index");
    f.add("signer = ?", "5Alice");
    expect(f.where()).toBe("true and signer = $1");
    expect(f.limitPlaceholder()).toBe("$2");
    expect(f.paramsWithLimit(10)).toEqual(["5Alice", 10]);
  });

  it("binds nothing for a constant condition, and every placeholder of a fragment", () => {
    const f = filters();
    f.add("signature_valid = true");
    expect(f.values()).toEqual([]);
    f.add("(from_address = ? or to_address = ?)", "5Alice");
    expect(f.where()).toBe("true and signature_valid = true and (from_address = $1 or to_address = $1)");
  });

  it("ignores a malformed cursor instead of failing the query", () => {
    expect(cursor("abc", "ext_index")).toEqual({ sql: "true", params: [] });
    expect(cursor("", "ext_index")).toEqual({ sql: "true", params: [] });
    expect(cursor("1137918", "ext_index")).toEqual({ sql: "(height, ext_index) < ($1, $2)", params: [1137918, 0] });
    expect(cursor("1137918:7", "ext_index")).toEqual({ sql: "(height, ext_index) < ($1, $2)", params: [1137918, 7] });
    expect(cursor("-5:0", "ext_index")).toEqual({ sql: "true", params: [] });
  });
});

describe("exact values", () => {
  it("keeps money as exact integers and never rounds or invents a value", () => {
    expect(amount("25077367456875165274498")).toBe("25077367456875165274498");
    expect(amount(12)).toBe("12");
    expect(amount("12.000")).toBe("12"); // a numeric sum printed with trailing zeros
    expect(amount("0x1f")).toBeNull();
    expect(amount(1.5)).toBeNull(); // a float is never money
    expect(amount("12.5")).toBeNull(); // half a planck does not exist
    expect(amount(1e21)).toBeNull(); // beyond exact double precision
    expect(amount(null)).toBeNull();
    expect(amount("abc")).toBeNull();
  });

  it("reads chain integers from canonical hex, decimal or a safe number", () => {
    expect(integer("0x00000000000000006f05b59d3b200000")).toBe("8000000000000000000");
    expect(integer("0x46a64f373b84e91e")).toBe("5090843527429286174");
    expect(integer("0x3cec69bda3f70000")).toBe("4390000000000000000");
    expect(integer("4390000000000000000")).toBe("4390000000000000000");
    expect(integer(8404)).toBe("8404");
    expect(integer("0x")).toBeNull();
    expect(integer("1.5")).toBeNull();
    expect(integer(undefined)).toBeNull();
  });
});

describe("bounds", () => {
  it("clamps page size and window to what the routes promise", () => {
    expect(limitOf({ limit: "1000" })).toBe(100);
    expect(limitOf({ limit: "0" })).toBe(1);
    expect(limitOf({})).toBe(25);
    expect(hoursOf({ hours: "100000" })).toBe(720);
    expect(hoursOf({ hours: "-3" })).toBe(1);
    expect(hoursOf({ hours: "abc" }, 48)).toBe(48);
    expect(hoursOf({ hours: "200" }, 24, 168)).toBe(168);
  });
});
