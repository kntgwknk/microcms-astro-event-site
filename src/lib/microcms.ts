// microCMS からイベントを取り出す。ビルドのときだけ呼ばれ、API キーはブラウザに渡らない。
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { createClient } from "microcms-js-sdk";
import { siteSchema } from "./event-schema";
import type { EventContent, SiteSettings } from "./types";

const ENDPOINT = "events";
const SITE_ENDPOINT = "site";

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
  "venueRef",
  "online",
  "timetable",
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
const SITE_FIXTURE_PATH = join(process.cwd(), "tests", "fixtures", "site.json");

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
    // 会場の参照は 1 階層だけ展開する（depth の既定値と同じ。意図を残すため明示する）
    queries: { orders: "-heldAt", fields: EVENT_FIELDS.join(","), depth: 1 },
  });
}

/** microCMS の SDK が投げた「404 で返った」エラーか。SDK は cause に status を入れる */
export function isNotFoundError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const cause = error.cause as { status?: number } | undefined;
  return cause?.status === 404;
}

/**
 * サイト設定（オブジェクト形式の API「site」）を読み、告知が無ければ空のオブジェクトを返す。
 * 管理画面でコンテンツをまだ作っていないと API は 404 を返すので、それは「告知なし」として扱う。
 * それ以外の失敗（認証・通信・サーバーのエラー）は黙らず、ビルドを止める。
 * 1 件しか無い設定なので Content Layer のコレクションにはせず、ページが直接呼ぶ
 */
export async function fetchSite(
  client: Pick<ReturnType<typeof createClient>, "getObject"> | null = null,
): Promise<SiteSettings> {
  if (!client && useFixture()) {
    const raw = await readFile(SITE_FIXTURE_PATH, "utf-8");
    return siteSchema.parse(JSON.parse(raw));
  }
  const cms =
    client ??
    createClient({
      serviceDomain: requireEnv("MICROCMS_SERVICE_DOMAIN"),
      apiKey: requireEnv("MICROCMS_API_KEY"),
    });
  try {
    return siteSchema.parse(await cms.getObject<SiteSettings>({ endpoint: SITE_ENDPOINT }));
  } catch (error) {
    if (isNotFoundError(error)) return {};
    throw error;
  }
}
