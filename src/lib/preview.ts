// 下書きプレビューの判定と HTML の組み立て。Cloudflare Pages Functions から呼ばれる。
// Workers で動くよう、Node 専用の API には依存しない。通信は fetch を引数で受け、単体テストで差し替える。
import {
  entryFormToShow,
  formatHeldAt,
  imageUrl,
  ONLINE_LABEL,
  safeHttpUrl,
  statusOf,
  venueNoteToShow,
  venueToShow,
  volLabel,
} from "./event";
import type { EventContent } from "./types";

export interface PreviewEnv {
  MICROCMS_SERVICE_DOMAIN?: string;
  MICROCMS_API_KEY?: string;
}

type FetchLike = (input: string, init?: { headers?: Record<string, string> }) => Promise<Response>;

const ID_PATTERN = /^vol\d{2}$/;
const SERVICE_DOMAIN_PATTERN = /^[a-z0-9][a-z0-9-]*$/;
const MAX_DRAFT_KEY_LENGTH = 128;

// 本文はリッチエディタの HTML をそのまま描くので、読み込める先を絞って被害を小さくする
const CSP = [
  "default-src 'none'",
  "img-src https:",
  "style-src 'unsafe-inline'",
  "frame-src https://script.google.com",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'self' https://*.microcms.io",
].join("; ");

/** 入稿の ID は「vol」と 2 桁の数字だけ。それ以外は microCMS に問い合わせない */
export function isValidEventId(id: unknown): id is string {
  return typeof id === "string" && ID_PATTERN.test(id);
}

/** 属性値にも本文にも使えるよう、HTML の特殊文字を置き換える */
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function responseHeaders(contentType: string): Record<string, string> {
  return {
    "Content-Type": contentType,
    "X-Robots-Tag": "noindex",
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "Content-Security-Policy": CSP,
  };
}

function textResponse(status: number, message: string): Response {
  return new Response(message, { status, headers: responseHeaders("text/plain; charset=utf-8") });
}

const PREVIEW_STYLE = `
body{margin:0;font-family:system-ui,"Hiragino Sans","Yu Gothic",sans-serif;line-height:1.8;color:#222;background:#fff}
.preview-band{background:#b3261e;color:#fff;padding:8px 16px;font-weight:700;text-align:center}
main{max-width:720px;margin:0 auto;padding:24px 16px}
.meta{color:#555;margin:0 0 4px}
h1{font-size:1.5rem;margin:8px 0 16px}
img{max-width:100%;height:auto}
.timetable{border-collapse:collapse}
.timetable th,.timetable td{padding:4px 12px 4px 0;text-align:left;vertical-align:top}
iframe{width:100%;min-height:640px;border:0}
`;

/** 詳細ページの最小限の HTML。本文（リッチエディタの HTML）以外の文字列はすべてエスケープする */
export function renderPreviewHtml(event: EventContent, now: Date): string {
  const label = `${volLabel(event.vol)}「${event.title}」`;
  const status = statusOf(event, now);

  let photo = "";
  if (event.mainImage) {
    try {
      const src = imageUrl(event.mainImage, 960);
      if (new URL(src).protocol === "https:") {
        photo = `<img src="${escapeHtml(src)}" alt="${escapeHtml(event.mainImage.alt ?? "")}">`;
      }
    } catch {
      // 読めない画像の URL は出さない
    }
  }

  // 会場名・地図の URL・補足は、本文以外の文字列と同じくすべてエスケープする
  const venueInfo = venueToShow(event);
  const mapUrl = venueInfo?.url ? safeHttpUrl(venueInfo.url) : null;
  const venueName = venueInfo
    ? mapUrl
      ? `<a href="${escapeHtml(mapUrl)}">${escapeHtml(venueInfo.name)}</a>`
      : escapeHtml(venueInfo.name)
    : "";
  const venueNote = venueNoteToShow(event);
  const venue = [
    venueName,
    event.online ? escapeHtml(`※${ONLINE_LABEL}`) : "",
    venueNote ? escapeHtml(`※${venueNote}`) : "",
  ]
    .filter(Boolean)
    .join(" ");

  const timetable =
    event.timetable && event.timetable.length > 0
      ? `<h2>タイムテーブル</h2><table class="timetable">${event.timetable
          .map((row) => `<tr><th scope="row">${escapeHtml(row.time)}</th><td>${escapeHtml(row.label)}</td></tr>`)
          .join("")}</table>`
      : "";

  const body = event.body ? event.body : `<p>${escapeHtml(event.summary)}</p>`;

  const formUrl = entryFormToShow(event, now);
  const form = formUrl
    ? `<h2>参加申込</h2><iframe src="${escapeHtml(formUrl)}" title="${escapeHtml(
        `${volLabel(event.vol)} の参加申込フォーム`,
      )}" sandbox="allow-forms allow-scripts allow-same-origin allow-popups"></iframe>`
    : "";

  return `<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${escapeHtml(`【下書き】${label}`)}</title>
<style>${PREVIEW_STYLE}</style>
</head>
<body>
<div class="preview-band" role="status">下書きのプレビュー（公開されていません）</div>
<main>
<p class="meta">${escapeHtml(volLabel(event.vol))} ・ <time datetime="${escapeHtml(event.heldAt)}">${escapeHtml(
    formatHeldAt(event.heldAt),
  )}</time> ・ ${escapeHtml(status)}</p>
<h1>${escapeHtml(event.title)}</h1>
${venue ? `<p class="meta">${venue}</p>` : ""}
${photo}
<div class="body">${body}</div>
${timetable}
${form}
</main>
</body>
</html>
`;
}

/** プレビューの要求を処理する。fetchFn と now は単体テストで差し替える */
export async function handlePreview(
  request: Request,
  id: unknown,
  env: PreviewEnv,
  fetchFn: FetchLike,
  now: Date = new Date(),
): Promise<Response> {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return textResponse(405, "Method Not Allowed");
  }
  const draftKey = new URL(request.url).searchParams.get("draftKey");
  if (!isValidEventId(id) || !draftKey || draftKey.length > MAX_DRAFT_KEY_LENGTH) {
    return textResponse(400, "Bad Request");
  }

  const domain = env.MICROCMS_SERVICE_DOMAIN;
  const apiKey = env.MICROCMS_API_KEY;
  if (!domain || !apiKey || !SERVICE_DOMAIN_PATTERN.test(domain)) {
    // 設定の不備の詳細は応答に出さない
    return textResponse(500, "Server Misconfigured");
  }

  const url = `https://${domain}.microcms.io/api/v1/events/${id}?draftKey=${encodeURIComponent(draftKey)}`;
  let upstream: Response;
  try {
    upstream = await fetchFn(url, { headers: { "X-MICROCMS-API-KEY": apiKey } });
  } catch {
    return textResponse(502, "Bad Gateway");
  }
  if (upstream.status === 404) return textResponse(404, "Not Found");
  if (!upstream.ok) return textResponse(502, "Bad Gateway");

  let event: EventContent;
  try {
    event = (await upstream.json()) as EventContent;
    return new Response(request.method === "HEAD" ? null : renderPreviewHtml(event, now), {
      status: 200,
      headers: responseHeaders("text/html; charset=utf-8"),
    });
  } catch {
    // 本文が JSON でない、または日時が読めないとき
    return textResponse(502, "Bad Gateway");
  }
}
