// microCMS の API「events」が返すコンテンツの型。
// フィールドの定義は microcms/api-schema-events.json と一致させる。

/** 申込みの状態。microCMS のセレクトフィールドは選んだ値を配列で返す */
export const ENTRY_STATUSES = ["準備中", "受付中", "受付終了", "開催済み"] as const;
export type EntryStatus = (typeof ENTRY_STATUSES)[number];

export interface MicroCMSImage {
  url: string;
  width?: number;
  height?: number;
  alt?: string;
}

export interface EventContent {
  id: string;
  /** 開催の回数。0 はプレイベント */
  vol: number;
  title: string;
  /** 開催日時（ISO 8601・UTC で返る） */
  heldAt: string;
  venue?: string;
  /** 会場の補足（「オンライン参加あり」など） */
  venueNote?: string;
  /** 一覧に出す短い紹介 */
  summary: string;
  /** 詳細ページの本文（リッチエディタの HTML） */
  body?: string;
  mainImage?: MicroCMSImage;
  /** 告知のチラシ。縦長なので当日の写真とは別に置く */
  flyer?: MicroCMSImage;
  gallery?: MicroCMSImage[];
  status?: EntryStatus[];
  /** 申込みフォームの URL。受付中のときだけ埋め込む */
  entryFormUrl?: string;
  /** ふりかえり資料（PDF）の URL */
  slidesUrl?: string;
  publishedAt?: string;
  updatedAt?: string;
}
