import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  entryFormToShow,
  formatHeldAt,
  imageSrcset,
  imageUrl,
  safeEntryFormUrl,
  splitEvents,
  statusOf,
  volLabel,
} from "../src/lib/event";
import type { EventContent } from "../src/lib/types";

const fixture = JSON.parse(
  readFileSync(new URL("./fixtures/events.json", import.meta.url), "utf-8"),
) as { contents: EventContent[] };
const byId = (id: string) => {
  const found = fixture.contents.find((e) => e.id === id);
  if (!found) throw new Error(`固定データに ${id} がありません`);
  return found;
};

describe("formatHeldAt", () => {
  it("UTC の値を日本時間の日付と曜日にする", () => {
    // 2026-11-13T15:00Z は日本時間の 11/14（土）0 時
    expect(formatHeldAt("2026-11-13T15:00:00.000Z")).toBe("2026.11.14（土）");
  });

  it("日本時間で日付が変わる直前は前の日のまま", () => {
    expect(formatHeldAt("2026-11-14T14:59:59.000Z")).toBe("2026.11.14（土）");
  });

  it("読めない値はビルドを止める", () => {
    expect(() => formatHeldAt("not-a-date")).toThrow("開催日時を読めません");
  });
});

describe("volLabel", () => {
  it("2 桁にそろえる", () => {
    expect(volLabel(0)).toBe("vol.00");
    expect(volLabel(5)).toBe("vol.05");
    expect(volLabel(12)).toBe("vol.12");
  });
});

describe("statusOf", () => {
  const now = new Date("2026-11-27T00:00:00.000Z");

  it("選ばれた状態をそのまま返す", () => {
    expect(statusOf(byId("vol06"), now)).toBe("受付中");
  });

  it("未設定で開催日が過ぎていれば開催済み", () => {
    expect(statusOf(byId("vol00"), now)).toBe("開催済み");
  });

  it("未設定でこれからの回は準備中", () => {
    const event = { ...byId("vol00"), heldAt: "2099-01-01T00:00:00.000Z" };
    expect(statusOf(event, now)).toBe("準備中");
  });
});

describe("splitEvents", () => {
  it("これからの回は早い順、これまでの回は新しい順", () => {
    const now = new Date("2026-11-27T00:00:00.000Z");
    const { upcoming, past } = splitEvents(fixture.contents, now);
    expect(upcoming.map((e) => e.id)).toEqual(["vol06"]);
    expect(past.map((e) => e.id)).toEqual(["vol05", "vol00"]);
  });

  it("開催の当日は、時刻が過ぎても「これから」に残す", () => {
    // 日本時間 11/14 の 23 時
    const now = new Date("2026-11-14T14:00:00.000Z");
    const { upcoming } = splitEvents([byId("vol05")], now);
    expect(upcoming.map((e) => e.id)).toEqual(["vol05"]);
  });

  it("次の日になったら「これまで」に移る", () => {
    // 日本時間 11/15 の 0 時
    const now = new Date("2026-11-14T15:00:00.000Z");
    const { past } = splitEvents([byId("vol05")], now);
    expect(past.map((e) => e.id)).toEqual(["vol05"]);
  });

  it("元の配列を並べ替えない", () => {
    const events = [...fixture.contents];
    const before = events.map((e) => e.id);
    splitEvents(events, new Date("2026-11-27T00:00:00.000Z"));
    expect(events.map((e) => e.id)).toEqual(before);
  });
});

describe("safeEntryFormUrl", () => {
  it("https の Google Apps Script は通す", () => {
    expect(safeEntryFormUrl("https://script.google.com/macros/s/EXAMPLE/exec")).toBe(
      "https://script.google.com/macros/s/EXAMPLE/exec",
    );
  });

  it.each([
    ["空", undefined],
    ["http", "http://script.google.com/macros/s/EXAMPLE/exec"],
    ["別のホスト", "https://example.com/form"],
    ["似た名前のホスト", "https://script.google.com.example.com/form"],
    ["javascript スキーム", "javascript:alert(1)"],
    ["URL でない文字列", "フォーム"],
  ])("%s は通さない", (_label, url) => {
    expect(safeEntryFormUrl(url)).toBeNull();
  });
});

describe("entryFormToShow", () => {
  const now = new Date("2026-11-27T00:00:00.000Z");

  it("受付中で URL があればフォームを出す", () => {
    expect(entryFormToShow(byId("vol06"), now)).toBe(
      "https://script.google.com/macros/s/EXAMPLE/exec",
    );
  });

  it("受付中でなければ URL があっても出さない", () => {
    const event = { ...byId("vol06"), status: ["受付終了" as const] };
    expect(entryFormToShow(event, now)).toBeNull();
  });
});

describe("imageUrl", () => {
  const image = { url: "https://images.microcms-assets.io/assets/abc/def/photo.jpg" };

  it("画像 API の幅と形式を付ける", () => {
    expect(imageUrl(image, 640)).toBe(
      "https://images.microcms-assets.io/assets/abc/def/photo.jpg?w=640&fm=webp",
    );
  });

  it("もとのクエリを残し、同じ指定は上書きする", () => {
    const withQuery = { url: `${image.url}?q=80&w=100` };
    expect(imageUrl(withQuery, 640)).toBe(`${image.url}?q=80&w=640&fm=webp`);
  });

  it("srcset を幅ごとに並べる", () => {
    expect(imageSrcset(image, [320, 640])).toBe(
      `${image.url}?w=320&fm=webp 320w, ${image.url}?w=640&fm=webp 640w`,
    );
  });
});
