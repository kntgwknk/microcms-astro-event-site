import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { eventSchema } from "../src/lib/event-schema";
import { eventsLoader } from "../src/lib/events-loader";
import { EVENT_FIELDS } from "../src/lib/microcms";
import type { EventContent } from "../src/lib/types";

const fixture = JSON.parse(
  readFileSync(new URL("./fixtures/events.json", import.meta.url), "utf-8"),
) as { contents: EventContent[] };

describe("eventSchema", () => {
  it("固定データの全件を、項目を落とさず通す", () => {
    for (const event of fixture.contents) {
      expect(eventSchema.parse(event)).toEqual(event);
    }
  });

  it("申込みの状態が決まった値でなければ通さない", () => {
    const event = { ...fixture.contents[0], status: ["未定"] };
    expect(eventSchema.safeParse(event).success).toBe(false);
  });

  it("必須の項目が無ければ通さない", () => {
    const { title: _title, ...withoutTitle } = fixture.contents[0];
    expect(eventSchema.safeParse(withoutTitle).success).toBe(false);
  });
});

describe("EVENT_FIELDS", () => {
  it("スキーマの項目と過不足なく一致する", () => {
    expect([...EVENT_FIELDS].sort()).toEqual(Object.keys(eventSchema.shape).sort());
  });
});

describe("eventsLoader", () => {
  function fakeContext() {
    const entries = new Map<string, { data: unknown; digest?: string }>();
    return {
      entries,
      context: {
        store: {
          clear: vi.fn(() => entries.clear()),
          set: vi.fn(({ id, data, digest }: { id: string; data: unknown; digest?: string }) => {
            entries.set(id, { data, digest });
            return true;
          }),
        },
        parseData: async ({ data }: { data: unknown }) => eventSchema.parse(data),
        generateDigest: (data: unknown) => JSON.stringify(data).length.toString(),
        logger: { info: vi.fn() },
      },
    };
  }

  it("取得した全件を id をキーに保存し、古い分は消す", async () => {
    const { entries, context } = fakeContext();
    entries.set("stale", { data: {} });
    const loader = eventsLoader(async () => fixture.contents);
    await loader.load(context as never);
    expect([...entries.keys()].sort()).toEqual(fixture.contents.map((e) => e.id).sort());
  });

  it("値の無い参照・繰り返しが null で返っても読み込む", async () => {
    const { entries, context } = fakeContext();
    const withNulls = { ...fixture.contents[0], venueRef: null, timetable: null };
    const loader = eventsLoader(async () => [withNulls as unknown as EventContent]);
    await loader.load(context as never);
    const saved = entries.get(withNulls.id)?.data as Record<string, unknown>;
    expect(saved).toBeDefined();
    expect("venueRef" in saved).toBe(false);
    expect("timetable" in saved).toBe(false);
  });

  it("取得に失敗したら例外のまま伝える", async () => {
    const { context } = fakeContext();
    const loader = eventsLoader(async () => {
      throw new Error("MICROCMS_API_KEY が設定されていません");
    });
    await expect(loader.load(context as never)).rejects.toThrow("MICROCMS_API_KEY");
  });
});
