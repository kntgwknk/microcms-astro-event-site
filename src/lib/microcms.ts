// microCMS からイベントを取り出す。ビルドのときだけ呼ばれ、API キーはブラウザに渡らない。
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { createClient } from "microcms-js-sdk";
import type { EventContent } from "./types";

const ENDPOINT = "events";

/**
 * サイトが使う項目だけを取得する。API 側で絞るので、使わない項目の分だけ転送量が減る。
 * EventContent に項目を足したら、ここにも足す
 */
export const EVENT_FIELDS = [
  "id",
  "vol",
  "title",
  "heldAt",
  "venue",
  "venueNote",
  "summary",
  "body",
  "mainImage",
  "flyer",
  "gallery",
  "status",
  "entryFormUrl",
  "slidesUrl",
  "publishedAt",
  "updatedAt",
] as const;

// ビルドではこのファイルが dist の下へまとめ直されるので、import.meta.url からの相対では引けない。
// npm script はリポジトリの直下で動くため、そこから引く
const FIXTURE_PATH = join(process.cwd(), "tests", "fixtures", "events.json");

/**
 * 環境変数を読む。dotenvx や Cloudflare Pages が渡す値は process.env に、
 * リポジトリ直下の .env に書いた値は Astro が import.meta.env に入れるので、両方を見る
 */
function readEnv(name: string): string | undefined {
  const fromProcess = process.env[name];
  if (fromProcess) return fromProcess;
  const fromAstro = (import.meta.env as Record<string, unknown> | undefined)?.[name];
  return typeof fromAstro === "string" && fromAstro !== "" ? fromAstro : undefined;
}

function useFixture(): boolean {
  return readEnv("MICROCMS_USE_FIXTURE") === "1";
}

function requireEnv(name: string): string {
  const value = readEnv(name);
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

/** 公開中のイベントを全件返す。固定データの指定があるときは microCMS を呼ばない */
export function fetchEvents(): Promise<EventContent[]> {
  if (useFixture()) return readFixture();
  return createClient({
    serviceDomain: requireEnv("MICROCMS_SERVICE_DOMAIN"),
    apiKey: requireEnv("MICROCMS_API_KEY"),
  }).getAllContents<EventContent>({
    endpoint: ENDPOINT,
    queries: { orders: "-heldAt", fields: EVENT_FIELDS.join(",") },
  });
}
