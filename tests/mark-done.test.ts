import { describe, expect, it } from "vitest";
import {
  buildListQuery,
  buildPatchBody,
  buildPendingFilters,
  selectTargets,
} from "../scripts/lib/mark-done.mjs";

const now = new Date("2026-11-29T20:00:00.000Z");

describe("buildPendingFilters", () => {
  it("UTC の日時と、開催済みでない条件をつなぐ", () => {
    expect(buildPendingFilters(now)).toBe(
      "heldAt[less_than]2026-11-29T20:00:00.000Z[and](status[not_equals]開催済み[or]status[not_exists])",
    );
  });
});

describe("buildListQuery", () => {
  it("fields を ID・開催日時・状態に絞る", () => {
    const params = new URLSearchParams(buildListQuery(now, { limit: 100, offset: 200 }));
    expect(params.get("fields")).toBe("id,heldAt,status");
    expect(params.get("limit")).toBe("100");
    expect(params.get("offset")).toBe("200");
    expect(params.get("filters")).toBe(buildPendingFilters(now));
  });
});

describe("selectTargets", () => {
  const past = "2026-11-14T06:00:00.000Z";
  const future = "2026-12-12T06:00:00.000Z";

  it("開催後で開催済みでない回だけを選ぶ", () => {
    const targets = selectTargets(
      [
        { id: "vol01", heldAt: past, status: ["受付中"] },
        { id: "vol02", heldAt: past },
      ],
      now,
    );
    expect(targets.map((t) => t.id)).toEqual(["vol01", "vol02"]);
  });

  it("開催前の回は選ばない", () => {
    expect(selectTargets([{ id: "vol10", heldAt: future, status: ["受付中"] }], now)).toEqual([]);
  });

  it("開催日時がちょうど今の回は選ばない", () => {
    expect(selectTargets([{ id: "vol11", heldAt: now.toISOString() }], now)).toEqual([]);
  });

  it("すでに開催済みの回は選ばない", () => {
    expect(selectTargets([{ id: "vol03", heldAt: past, status: ["開催済み"] }], now)).toEqual([]);
  });

  it("日時を読めない回と ID の無い回は選ばない", () => {
    expect(
      selectTargets([{ id: "vol04", heldAt: "bad" }, { heldAt: past }], now),
    ).toEqual([]);
  });
});

describe("buildPatchBody", () => {
  it("status だけを、配列で送る", () => {
    const body = buildPatchBody();
    expect(Object.keys(body)).toEqual(["status"]);
    expect(body).toEqual({ status: ["開催済み"] });
  });
});
