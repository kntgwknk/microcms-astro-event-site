// イベントを Astro の Content Layer に渡す loader。
// 取得元（microCMS か固定データか）の切り替えは microcms.ts に任せ、ここは保存だけを受け持つ。
import type { Loader } from "astro/loaders";
import { eventSchema } from "./event-schema";
import { fetchEvents } from "./microcms";
import type { EventContent } from "./types";

/** 取得した全件でコレクションを置き換える。取得に失敗したら例外のまま伝え、ビルドを止める */
export function eventsLoader(fetch: () => Promise<EventContent[]> = fetchEvents): Loader {
  return {
    name: "microcms-events",
    schema: eventSchema,
    load: async ({ store, parseData, generateDigest, logger }) => {
      const events = await fetch();
      store.clear();
      for (const event of events) {
        const data = await parseData({ id: event.id, data: event });
        store.set({ id: event.id, data, digest: generateDigest(data) });
      }
      logger.info(`イベントを ${events.length} 件読み込みました`);
    },
  };
}
