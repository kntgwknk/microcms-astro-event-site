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

/** 幅と高さの比（横 : 縦）。一覧のカードと OGP で使う */
export interface AspectRatio {
  w: number;
  h: number;
}

export const CARD_RATIO: AspectRatio = { w: 16, h: 9 };

/** 幅から、比に合う高さ（整数）を求める */
export function heightFor(width: number, ratio: AspectRatio): number {
  return Math.round((width * ratio.h) / ratio.w);
}

/**
 * 縦横比をそろえて切り抜いた画像の URL を返す。
 * 画像 API の fit=crop は幅と高さの両方が必要。元の URL に付いているクエリは残す
 */
export function imageCropUrl(
  image: MicroCMSImage,
  width: number,
  ratio: AspectRatio,
  format = "webp",
): string {
  const url = new URL(image.url);
  url.searchParams.set("w", String(width));
  url.searchParams.set("h", String(heightFor(width, ratio)));
  url.searchParams.set("fit", "crop");
  url.searchParams.set("fm", format);
  return url.toString();
}

/** 幅を変えて切り抜いた画像の srcset を返す */
export function imageCropSrcset(image: MicroCMSImage, widths: number[], ratio: AspectRatio): string {
  return widths.map((w) => `${imageCropUrl(image, w, ratio)} ${w}w`).join(", ");
}

/**
 * 読み込み中に背景へ敷く、小さくぼかした画像の URL を返す。
 * 数十 px の画像を引き伸ばすだけで十分にぼけるので、ぼかしは軽くかける
 */
export function imagePlaceholderUrl(image: MicroCMSImage, width = 32): string {
  const url = new URL(image.url);
  url.searchParams.set("w", String(width));
  url.searchParams.set("blur", "10");
  url.searchParams.set("q", "30");
  url.searchParams.set("fm", "webp");
  return url.toString();
}

/** img の style に入れる、ぼかした背景の指定 */
export function placeholderStyle(image: MicroCMSImage): string {
  return `background-image:url("${imagePlaceholderUrl(image)}");background-size:cover;background-position:center`;
}

/** OGP 画像の大きさ。多くの SNS が推奨する 1.91:1 */
export const OGP_SIZE = { width: 1200, height: 630 } as const;

/**
 * OGP 画像の URL を返す。メイン画像を 1200×630 に切り抜く。
 * 文字は重ねない（画像 API で日本語を重ねられるか公式の文書で確かめられなかったため）。
 * SNS の取得側が確実に読める JPEG にする。メイン画像が無ければ null
 */
export function ogImageUrl(image: MicroCMSImage | undefined): string | null {
  if (!image) return null;
  const url = new URL(image.url);
  url.searchParams.set("w", String(OGP_SIZE.width));
  url.searchParams.set("h", String(OGP_SIZE.height));
  url.searchParams.set("fit", "crop");
  url.searchParams.set("fm", "jpg");
  return url.toString();
}

/** リンクにしてよい URL だけを返す。入稿の画面から javascript: などを混ぜられないよう、http と https に限る */
export function safeHttpUrl(url: string | undefined): string | null {
  if (!url) return null;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
  return parsed.toString();
}

/** 会場の表示。参照があれば参照の会場名（地図の URL があればリンク付き）、無ければ従来のテキストの会場 */
export function venueToShow(event: EventContent): { name: string; url: string | null } | null {
  const ref = event.venueRef;
  if (ref?.name) return { name: ref.name, url: safeHttpUrl(ref.mapUrl) };
  if (event.venue) return { name: event.venue, url: null };
  return null;
}

/** オンライン参加ありの表示を出すか */
export const ONLINE_LABEL = "オンライン参加あり";

/**
 * 会場の補足。オンライン参加ありの表示と同じことを言っているときは、重ねて出さない
 */
export function venueNoteToShow(event: EventContent): string | null {
  const note = event.venueNote;
  if (!note) return null;
  if (event.online && note.includes("オンライン")) return null;
  return note;
}
