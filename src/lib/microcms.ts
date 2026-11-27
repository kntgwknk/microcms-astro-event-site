// microCMS からイベントを取り出す。ビルドのときだけ呼ばれ、API キーはブラウザに渡らない。
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { createClient } from "microcms-js-sdk";
import type { EventContent } from "./types";

const ENDPOINT = "events";
// ビルドではこのファイルが dist の下へまとめ直されるので、import.meta.url からの相対では引けない。
// npm script はリポジトリの直下で動くため、そこから引く
const FIXTURE_PATH = join(process.cwd(), "tests", "fixtures", "events.json");

function useFixture(): boolean {
  return process.env.MICROCMS_USE_FIXTURE === "1";
}

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    // 黙って空のサイトを作らないよう、ビルドを止める
    throw new Error(
      `${name} が設定されていません。.env.example を見て設定するか、MICROCMS_USE_FIXTURE=1 で固定のデータを使ってください`,
    );
  }
  return value;
}

async function readFixture(): Promise<EventContent[]> {
  const raw = await readFile(FIXTURE_PATH, "utf-8");
  return (JSON.parse(raw) as { contents: EventContent[] }).contents;
}

let cache: Promise<EventContent[]> | null = null;

/** 公開中のイベントを全件返す。1 回のビルドで API を何度も呼ばないよう、結果を使い回す */
export function getAllEvents(): Promise<EventContent[]> {
  if (!cache) {
    cache = useFixture()
      ? readFixture()
      : createClient({
          serviceDomain: requireEnv("MICROCMS_SERVICE_DOMAIN"),
          apiKey: requireEnv("MICROCMS_API_KEY"),
        }).getAllContents<EventContent>({
          endpoint: ENDPOINT,
          queries: { orders: "-heldAt" },
        });
  }
  return cache;
}
