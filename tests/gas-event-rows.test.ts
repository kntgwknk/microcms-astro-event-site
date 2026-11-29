import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const { contentId, toIsoUtc, rowToEntry, planEntries } = require("../gas/event-rows.js");

const valid = {
  vol: 7,
  title: "第 7 回",
  heldAt: "2026-12-12 14:00",
  summary: "紹介文",
  venue: "弘前",
  venueNote: "",
};

describe("contentId", () => {
  it("2 桁にそろえる", () => {
    expect(contentId(5)).toBe("vol05");
    expect(contentId(0)).toBe("vol00");
    expect(contentId(12)).toBe("vol12");
  });
});

describe("toIsoUtc", () => {
  it("時差の無い文字列は日本時間として読む", () => {
    expect(toIsoUtc("2026-12-12 14:00")).toBe("2026-12-12T05:00:00.000Z");
    expect(toIsoUtc("2026/12/2 9:30")).toBe("2026-12-02T00:30:00.000Z");
  });

  it("時差付きの ISO 8601 はそのまま UTC にする", () => {
    expect(toIsoUtc("2026-12-12T05:00:00Z")).toBe("2026-12-12T05:00:00.000Z");
  });

  it("Date はそのまま UTC にする", () => {
    expect(toIsoUtc(new Date("2026-12-12T05:00:00Z"))).toBe("2026-12-12T05:00:00.000Z");
  });

  it("読めない値は null", () => {
    expect(toIsoUtc("来月")).toBeNull();
    expect(toIsoUtc("2026-13-40 10:00")).toBeNull();
  });
});

describe("rowToEntry", () => {
  it("行を入稿の本文にする。空の任意の列は含めない", () => {
    expect(rowToEntry(valid)).toEqual({
      ok: true,
      id: "vol07",
      body: {
        vol: 7,
        title: "第 7 回",
        heldAt: "2026-12-12T05:00:00.000Z",
        summary: "紹介文",
        venue: "弘前",
      },
    });
  });

  it("セルの数字が文字列でも回数として読む", () => {
    const entry = rowToEntry({ ...valid, vol: "7" });
    expect(entry.ok && entry.body.vol).toBe(7);
  });

  it("必須の列が空なら送らず、理由を返す", () => {
    const entry = rowToEntry({ ...valid, title: "  ", summary: "" });
    expect(entry).toEqual({ ok: false, reason: "必須の列が空です: title, summary" });
  });

  it("回数と日時を読めなければ送らない", () => {
    expect(rowToEntry({ ...valid, vol: "7.5" }).ok).toBe(false);
    expect(rowToEntry({ ...valid, vol: -1 }).ok).toBe(false);
    expect(rowToEntry({ ...valid, heldAt: "未定" }).ok).toBe(false);
  });
});

describe("planEntries", () => {
  it("同じ回数の 2 行目以降は送らない", () => {
    const plan = planEntries([valid, { ...valid, title: "別の題" }]);
    expect(plan[0].ok).toBe(true);
    expect(plan[1]).toEqual({ ok: false, reason: "回数が重複しています: vol07" });
  });
});
