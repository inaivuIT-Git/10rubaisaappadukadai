/**
 * Date helpers that decide which day's menu and banners the website shows.
 * Run with: npm test
 */
import { afterEach, describe, it, mock } from "node:test";
import assert from "node:assert/strict";

import {
  getShopToday,
  getShopTodayValue,
  parseDateValue,
} from "../app/lib/shop-date";

function setClock(isoInstant: string) {
  mock.timers.enable({ apis: ["Date"], now: new Date(isoInstant) });
}

afterEach(() => {
  mock.timers.reset();
});

describe("getShopTodayValue (Asia/Kolkata, UTC+5:30)", () => {
  it("is still the previous day one minute before midnight in India", () => {
    // 23:59 IST on 30 Nov = 18:29 UTC on 30 Nov
    setClock("2026-11-30T18:29:00.000Z");
    assert.equal(getShopTodayValue(), "2026-11-30");
  });

  it("switches to the next day at midnight in India", () => {
    // 00:00 IST on 1 Dec = 18:30 UTC on 30 Nov
    setClock("2026-11-30T18:30:00.000Z");
    assert.equal(getShopTodayValue(), "2026-12-01");
  });

  it("is already the next day in India while it is still evening in UTC", () => {
    // 05:00 IST on 1 Dec = 23:30 UTC on 30 Nov
    setClock("2026-11-30T23:30:00.000Z");
    assert.equal(getShopTodayValue(), "2026-12-01");
  });

  it("does not depend on the server's own time zone", () => {
    const original = process.env.TZ;

    try {
      process.env.TZ = "America/Los_Angeles";
      setClock("2026-11-30T18:30:00.000Z");
      assert.equal(getShopTodayValue(), "2026-12-01");
    } finally {
      process.env.TZ = original;
    }
  });

  it("rolls over the year at midnight on 31 December", () => {
    setClock("2026-12-31T18:30:00.000Z");
    assert.equal(getShopTodayValue(), "2027-01-01");
  });
});

describe("getShopToday", () => {
  it("returns UTC midnight of the shop's date (how dates are stored)", () => {
    setClock("2026-11-30T18:30:00.000Z");
    assert.equal(getShopToday().toISOString(), "2026-12-01T00:00:00.000Z");
  });
});

describe("parseDateValue", () => {
  it("accepts a real calendar date", () => {
    assert.equal(
      parseDateValue("2026-02-28")?.toISOString(),
      "2026-02-28T00:00:00.000Z",
    );
    assert.equal(
      parseDateValue("2028-02-29")?.toISOString(),
      "2028-02-29T00:00:00.000Z",
    );
  });

  it("rejects dates that do not exist", () => {
    assert.equal(parseDateValue("2026-02-29"), null);
    assert.equal(parseDateValue("2026-02-30"), null);
    assert.equal(parseDateValue("2026-13-01"), null);
    assert.equal(parseDateValue("2026-04-31"), null);
  });

  it("rejects other formats", () => {
    for (const value of [
      "",
      "30-11-2026",
      "2026/11/30",
      "2026-11-30T00:00:00Z",
      "2026-1-5",
      "today",
      "2026-11-30; DROP TABLE",
    ]) {
      assert.equal(parseDateValue(value), null, value);
    }
  });
});
