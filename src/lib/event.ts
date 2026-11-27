// 表示のための純粋な関数。microCMS にも Astro にも依存しないので、単体テストで守る。
import type { EntryStatus, EventContent, MicroCMSImage } from "./types";

const TIME_ZONE = "Asia/Tokyo";

/** 開催日を「2026.11.14（土）」の形にする。microCMS は UTC で返すので日本時間に直す */
export function formatHeldAt(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    throw new Error(`開催日時を読めません: ${iso}`);
  }
  const parts = new Intl.DateTimeFormat("ja-JP", {
    timeZone: TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    weekday: "short",
  }).formatToParts(date);
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value ?? "";
  return `${get("year")}.${get("month")}.${get("day")}（${get("weekday")}）`;
}

/** 「vol.05」の形にする */
export function volLabel(vol: number): string {
  return `vol.${String(vol).padStart(2, "0")}`;
}

/** 申込みの状態。未設定なら開催日で決める */
export function statusOf(event: EventContent, now: Date): EntryStatus {
  const selected = event.status?.[0];
  if (selected) return selected;
  return new Date(event.heldAt).getTime() < now.getTime() ? "開催済み" : "準備中";
}

/** 日本時間で、その日の 0 時を返す */
function startOfDayJst(now: Date): number {
  const ymd = new Intl.DateTimeFormat("en-CA", {
    timeZone: TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
  return new Date(`${ymd}T00:00:00+09:00`).getTime();
}

/**
 * これからの回（開催日の早い順）と、これまでの回（新しい順）に分ける。
 * 当日の回は、終わるまで「これから」に残す
 */
export function splitEvents(
  events: EventContent[],
  now: Date,
): { upcoming: EventContent[]; past: EventContent[] } {
  const today = startOfDayJst(now);
  const time = (e: EventContent) => new Date(e.heldAt).getTime();
  const upcoming = events.filter((e) => time(e) >= today).sort((a, b) => time(a) - time(b));
  const past = events.filter((e) => time(e) < today).sort((a, b) => time(b) - time(a));
  return { upcoming, past };
}

/**
 * 埋め込んでよい申込みフォームの URL だけを返す。
 * 入稿の画面から任意のページを iframe に入れられないよう、https の Google Apps Script に限る
 */
export function safeEntryFormUrl(url: string | undefined): string | null {
  if (!url) return null;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:") return null;
  if (parsed.hostname !== "script.google.com") return null;
  return parsed.toString();
}

/** 申込みフォームを出すか。受付中で、埋め込んでよい URL があるときだけ */
export function entryFormToShow(event: EventContent, now: Date): string | null {
  if (statusOf(event, now) !== "受付中") return null;
  return safeEntryFormUrl(event.entryFormUrl);
}

/**
 * microCMS の画像 API で大きさと形式を指定した URL を返す。
 * 元の URL に付いているクエリは残す
 */
export function imageUrl(image: MicroCMSImage, width: number, format = "webp"): string {
  const url = new URL(image.url);
  url.searchParams.set("w", String(width));
  url.searchParams.set("fm", format);
  return url.toString();
}

/** 幅を変えた画像の srcset を返す */
export function imageSrcset(image: MicroCMSImage, widths: number[]): string {
  return widths.map((w) => `${imageUrl(image, w)} ${w}w`).join(", ");
}
