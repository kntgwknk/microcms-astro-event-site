import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
// @ts-expect-error スクリプトは型定義を持たない .mjs
import { checkRepository, compareCustomFields, compareReferences } from "../scripts/check-schema.mjs";
import { eventSchema, siteSchema } from "../src/lib/event-schema";
import { safeHttpUrl, venueNoteToShow, venueToShow } from "../src/lib/event";
import { fetchSite, isNotFoundError } from "../src/lib/microcms";
import { renderPreviewHtml } from "../src/lib/preview";
import type { EventContent } from "../src/lib/types";

const fixture = JSON.parse(
  readFileSync(new URL("./fixtures/events.json", import.meta.url), "utf-8"),
) as { contents: EventContent[] };

function eventOf(id: string): EventContent {
  const found = fixture.contents.find((e) => e.id === id);
  if (!found) throw new Error(`固定データに ${id} がありません`);
  return found;
}

const now = new Date("2026-11-29T00:00:00.000Z");

describe("固定データ", () => {
  it("参照・繰り返し・真偽値のある回と、無い回の両方がある", () => {
    const withRefs = eventOf("vol06");
    expect(withRefs.venueRef?.name).toBe("テスト会場");
    expect(withRefs.online).toBe(true);
    expect(withRefs.timetable).toHaveLength(2);
    const legacy = eventOf("vol05");
    expect(legacy.venueRef).toBeUndefined();
    expect(legacy.timetable).toBeUndefined();
    expect(legacy.online).toBeUndefined();
  });

  it("参照の中身と繰り返しの行を、落とさず通す", () => {
    const parsed = eventSchema.parse(eventOf("vol06"));
    expect(parsed.venueRef?.mapUrl).toBe("https://example.com/map");
    expect(parsed.timetable?.[0]).toEqual({ fieldId: "timetableRow", time: "13:30", label: "開場" });
  });

  it("タイムテーブルの行に内容が無ければ通さない", () => {
    const event = { ...eventOf("vol06"), timetable: [{ time: "13:30" }] };
    expect(eventSchema.safeParse(event).success).toBe(false);
  });
});

describe("safeHttpUrl", () => {
  it("http と https だけ通す", () => {
    expect(safeHttpUrl("https://example.com/a")).toBe("https://example.com/a");
    expect(safeHttpUrl("http://example.com/a")).toBe("http://example.com/a");
    expect(safeHttpUrl("javascript:alert(1)")).toBeNull();
    expect(safeHttpUrl("data:text/html,x")).toBeNull();
    expect(safeHttpUrl("not a url")).toBeNull();
    expect(safeHttpUrl(undefined)).toBeNull();
  });
});

describe("会場の出し分け", () => {
  it("参照があれば参照の会場名を使い、地図の URL をリンクにする", () => {
    expect(venueToShow(eventOf("vol06"))).toEqual({ name: "テスト会場", url: "https://example.com/map" });
  });

  it("参照が無ければ従来のテキストの会場を使う", () => {
    expect(venueToShow(eventOf("vol05"))).toEqual({ name: "テスト会場", url: null });
  });

  it("どちらも無ければ出さない", () => {
    expect(venueToShow(eventOf("vol00"))).toBeNull();
  });

  it("地図の URL が http・https でなければリンクにしない", () => {
    const event: EventContent = {
      ...eventOf("vol06"),
      venueRef: { id: "v", name: "会場", mapUrl: "javascript:alert(1)" },
    };
    expect(venueToShow(event)).toEqual({ name: "会場", url: null });
  });
});

describe("会場の補足", () => {
  it("オンライン参加ありと同じことを言う補足は重ねて出さない", () => {
    const event: EventContent = { ...eventOf("vol05"), online: true };
    expect(venueNoteToShow(event)).toBeNull();
  });

  it("オンラインでない補足は残す", () => {
    const event: EventContent = { ...eventOf("vol05"), online: true, venueNote: "プレイベント" };
    expect(venueNoteToShow(event)).toBe("プレイベント");
  });

  it("online が無い回では、従来どおり補足を出す", () => {
    expect(venueNoteToShow(eventOf("vol05"))).toBe("オンライン参加あり");
  });
});

describe("fetchSite", () => {
  // SDK と同じく、status をエラーそのものに付ける
  const notFound = Object.assign(new Error("fetch API response status: 404"), { status: 404 });

  it("404 は告知なしとして空のオブジェクトを返す", async () => {
    const client = { getObject: async () => Promise.reject(notFound) };
    await expect(fetchSite(client as never)).resolves.toEqual({});
  });

  it("404 以外の失敗は黙らず投げる", async () => {
    const failure = Object.assign(new Error("fetch API response status: 500"), { status: 500 });
    const client = { getObject: async () => Promise.reject(failure) };
    await expect(fetchSite(client as never)).rejects.toBe(failure);
  });

  it("通信の失敗も投げる", async () => {
    const failure = new Error("network");
    const client = { getObject: async () => Promise.reject(failure) };
    await expect(fetchSite(client as never)).rejects.toBe(failure);
  });

  it("取得できた告知を返す", async () => {
    const client = { getObject: async () => ({ notice: "告知", noticeLink: "https://example.com/" }) };
    await expect(fetchSite(client as never)).resolves.toEqual({
      notice: "告知",
      noticeLink: "https://example.com/",
    });
  });

  it("形が違う応答は投げる", async () => {
    const client = { getObject: async () => ({ notice: 1 }) };
    await expect(fetchSite(client as never)).rejects.toThrow();
  });

  it("404 を見分ける", () => {
    expect(isNotFoundError(notFound)).toBe(true);
    expect(isNotFoundError(new Error("x"))).toBe(false);
    expect(isNotFoundError(new Error("x", { cause: { status: 404 } }))).toBe(false);
    expect(isNotFoundError("404")).toBe(false);
  });

  it("固定データの告知の形を検査できる", () => {
    const site = JSON.parse(readFileSync(new URL("./fixtures/site.json", import.meta.url), "utf-8"));
    expect(siteSchema.parse(site).notice).toBe("テスト用の告知です。");
    expect(safeHttpUrl(site.noticeLink)).toBe("https://example.com/notice");
  });
});

describe("下書きプレビューの描画", () => {
  it("会場名・地図のリンク・オンライン・タイムテーブルを出す", () => {
    const html = renderPreviewHtml(eventOf("vol06"), now);
    expect(html).toContain('<a href="https://example.com/map">テスト会場</a>');
    expect(html).toContain("※オンライン参加あり");
    expect(html).toContain('<th scope="row">13:30</th><td>開場</td>');
  });

  it("参照が無ければ従来の会場を出し、タイムテーブルは出さない", () => {
    const html = renderPreviewHtml(eventOf("vol05"), now);
    expect(html).toContain("テスト会場");
    expect(html).toContain("※オンライン参加あり");
    expect(html).not.toContain("タイムテーブル");
  });

  it("参照の会場名・タイムテーブルはエスケープし、危険な地図の URL はリンクにしない", () => {
    const event: EventContent = {
      ...eventOf("vol06"),
      venueRef: { id: "v", name: "<b>会場</b>", mapUrl: "javascript:alert(1)" },
      timetable: [{ time: "<i>1</i>", label: '"x" & <script>' }],
    };
    const html = renderPreviewHtml(event, now);
    expect(html).toContain("&lt;b&gt;会場&lt;/b&gt;");
    expect(html).not.toContain("<b>会場</b>");
    expect(html).not.toContain("javascript:");
    expect(html).toContain("&lt;i&gt;1&lt;/i&gt;");
    expect(html).toContain("&quot;x&quot; &amp; &lt;script&gt;");
  });
});

describe("スキーマ照合（参照・繰り返し・カスタムフィールド）", () => {
  it("このリポジトリのスキーマと型は一致している", () => {
    expect(checkRepository(new URL("../", import.meta.url))).toEqual([]);
  });

  const typeFields = {
    ref: { type: "Venue", optional: true },
    rows: { type: "TimetableRow[]", optional: true },
  };
  const schema = {
    apiFields: [
      { fieldId: "ref", kind: "relation", referencedApiEndpoint: "venues" },
      { fieldId: "rows", kind: "repeater", customFieldIds: ["timetableRow"] },
    ],
    customFields: [{ fieldId: "timetableRow", fields: [] }],
  };

  it("参照と繰り返しの型が合っていれば問題なし", () => {
    expect(compareReferences(schema, typeFields)).toEqual([]);
  });

  it("参照の型が違えば指摘する", () => {
    const problems = compareReferences(schema, { ...typeFields, ref: { type: "string", optional: true } });
    expect(problems.join("\n")).toMatch(/ref は venues への参照ですが、型は string/);
  });

  it("繰り返しの型が配列でなければ指摘する", () => {
    const problems = compareReferences(schema, { ...typeFields, rows: { type: "TimetableRow", optional: true } });
    expect(problems.join("\n")).toMatch(/rows は timetableRow の繰り返しですが/);
  });

  it("customFields に無いカスタムフィールドを使えば指摘する", () => {
    const problems = compareReferences({ ...schema, customFields: [] }, typeFields);
    expect(problems.join("\n")).toMatch(/カスタムフィールド timetableRow が customFields にありません/);
  });

  it("参照先が対応表に無ければ指摘する", () => {
    const bad = { apiFields: [{ fieldId: "ref", kind: "relation", referencedApiEndpoint: "unknown" }] };
    expect(compareReferences(bad, typeFields).join("\n")).toMatch(/参照先 API「unknown」/);
  });

  it("カスタムフィールドの中身が型と食い違えば指摘する", () => {
    const source = `
export interface TimetableRow {
  fieldId?: string;
  time: string;
}
`;
    const custom = {
      customFields: [
        {
          fieldId: "timetableRow",
          fields: [
            { fieldId: "time", kind: "text", required: true },
            { fieldId: "label", kind: "text", required: true },
          ],
        },
      ],
    };
    expect(compareCustomFields(custom, source).join("\n")).toMatch(/label が型にありません/);
  });

  it("対応表に無いカスタムフィールドは指摘する", () => {
    const custom = { customFields: [{ fieldId: "other", fields: [] }] };
    expect(compareCustomFields(custom, "").join("\n")).toMatch(/other に対応する interface/);
  });
});
