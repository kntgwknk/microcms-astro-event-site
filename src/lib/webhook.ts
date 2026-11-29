// microCMS の Webhook を受けて、署名を確かめてから Cloudflare Pages の再ビルドを呼ぶ。
// Workers で動くよう Web Crypto だけを使う。通信は fetch を引数で受け、単体テストで差し替える。

export interface WebhookEnv {
  MICROCMS_WEBHOOK_SECRET?: string;
  CLOUDFLARE_DEPLOY_HOOK_URL?: string;
}

type FetchLike = (input: string, init: { method: string }) => Promise<Response>;

/** 通知の 1 側（変更前か変更後）。公開中の内容は publishValue、公開の状態は status に入る */
interface ContentSnapshot {
  status?: string[];
  publishValue?: unknown;
}

interface WebhookPayload {
  contents?: { old?: ContentSnapshot | null; new?: ContentSnapshot | null } | null;
}

const MAX_BODY_BYTES = 1024 * 1024;
const encoder = new TextEncoder();

function textResponse(status: number, message: string): Response {
  return new Response(message, {
    status,
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
  });
}

/** 16 進の文字列をバイト列にする。偶数桁の 16 進以外は null */
function hexToBytes(hex: string): Uint8Array | null {
  if (hex.length === 0 || hex.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(hex)) return null;
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

/**
 * X-MICROCMS-SIGNATURE（本文の HMAC-SHA256 を 16 進にした値）を確かめる。
 * 比較は Web Crypto の verify に任せ、一致するまでの時間から値を推測されないようにする
 */
export async function verifySignature(
  body: string,
  signature: string | null,
  secret: string,
): Promise<boolean> {
  if (!signature || !secret) return false;
  const expected = hexToBytes(signature.trim());
  if (!expected) return false;
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"],
  );
  return crypto.subtle.verify("HMAC", key, expected, encoder.encode(body));
}

/** 並び順に依存せず、キーを整えた JSON 文字列にする */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`);
    return `{${entries.join(",")}}`;
  }
  return JSON.stringify(value ?? null);
}

function isPublished(snapshot: ContentSnapshot | null | undefined): boolean {
  return Boolean(snapshot?.status?.includes("PUBLISH"));
}

/**
 * サイトに出る内容が変わる通知か。
 * 公開の状態（公開中か）と、公開中の内容（publishValue）のどちらかが変われば再ビルドする。
 * 下書きの保存だけなら publishValue も公開の状態も変わらないので、再ビルドしない。
 * 通知の形を読み取れないときは、公開を取りこぼさないよう再ビルドに倒す
 */
export function needsRebuild(payload: unknown): boolean {
  return explainRebuild(payload).rebuild;
}

/** 再ビルドの判定と、その理由。ログに出すので、項目の値は含めず名前だけを持つ */
export interface RebuildDecision {
  rebuild: boolean;
  reason: "no-contents" | "publish-state-changed" | "publish-value-changed" | "unchanged";
  oldStatus: string[] | null;
  newStatus: string[] | null;
  /** 変更前と後で値が違った publishValue の最上位の項目名 */
  changedKeys: string[];
}

/**
 * 公開版の比較で無視する項目。updatedAt は、公開中の回に下書きを保存しただけでも進むので、
 * これで比べると下書きの保存でも再ビルドしてしまう。公開版の中身が変われば、ほかの項目
 * （revisedAt や各フィールド）が必ず変わる
 */
const IGNORED_PUBLISH_KEYS = new Set(["updatedAt"]);

function withoutIgnoredKeys(value: unknown): unknown {
  if (!value || typeof value !== "object" || Array.isArray(value)) return value;
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).filter(([k]) => !IGNORED_PUBLISH_KEYS.has(k)),
  );
}

function changedTopLevelKeys(before: unknown, after: unknown): string[] {
  const asRecord = (v: unknown) =>
    v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  const a = asRecord(before);
  const b = asRecord(after);
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...keys].filter((k) => canonical(a[k]) !== canonical(b[k])).sort();
}

export function explainRebuild(payload: unknown): RebuildDecision {
  const contents = (payload as WebhookPayload | null)?.contents;
  // API の設定やスキーマの変更、API の削除は contents が null で届く
  if (!contents || typeof contents !== "object") {
    return { rebuild: true, reason: "no-contents", oldStatus: null, newStatus: null, changedKeys: [] };
  }
  const before = contents.old ?? null;
  const after = contents.new ?? null;
  const oldStatus = Array.isArray(before?.status) ? before.status : null;
  const newStatus = Array.isArray(after?.status) ? after.status : null;
  const beforeValue = before?.publishValue ?? null;
  const afterValue = after?.publishValue ?? null;
  const changedKeys = changedTopLevelKeys(beforeValue, afterValue);
  if (isPublished(before) !== isPublished(after)) {
    return { rebuild: true, reason: "publish-state-changed", oldStatus, newStatus, changedKeys };
  }
  if (canonical(withoutIgnoredKeys(beforeValue)) !== canonical(withoutIgnoredKeys(afterValue))) {
    return { rebuild: true, reason: "publish-value-changed", oldStatus, newStatus, changedKeys };
  }
  return { rebuild: false, reason: "unchanged", oldStatus, newStatus, changedKeys };
}

/** Webhook の要求を処理する */
export async function handleWebhook(
  request: Request,
  env: WebhookEnv,
  fetchFn: FetchLike,
): Promise<Response> {
  if (request.method !== "POST") {
    const res = textResponse(405, "Method Not Allowed");
    res.headers.set("Allow", "POST");
    return res;
  }

  const secret = env.MICROCMS_WEBHOOK_SECRET;
  const hookUrl = env.CLOUDFLARE_DEPLOY_HOOK_URL;
  if (!secret || !hookUrl) return textResponse(500, "Server Misconfigured");

  const declared = Number(request.headers.get("Content-Length") ?? 0);
  if (declared > MAX_BODY_BYTES) return textResponse(413, "Payload Too Large");
  const body = await request.text();
  if (body.length > MAX_BODY_BYTES) return textResponse(413, "Payload Too Large");

  const signature = request.headers.get("X-MICROCMS-Signature");
  if (!(await verifySignature(body, signature, secret))) {
    return textResponse(401, "Unauthorized");
  }

  let payload: unknown;
  try {
    payload = JSON.parse(body);
  } catch {
    return textResponse(400, "Bad Request");
  }

  const decision = explainRebuild(payload);
  // 判定の理由を Cloudflare のログに残す。項目の値は出さず、状態と項目名だけにする
  console.log(
    JSON.stringify({
      webhook: "microcms",
      type: (payload as { type?: unknown } | null)?.type ?? null,
      ...decision,
    }),
  );
  if (!decision.rebuild) return textResponse(200, "Skipped: published content unchanged");

  try {
    const res = await fetchFn(hookUrl, { method: "POST" });
    if (!res.ok) return textResponse(502, "Bad Gateway");
  } catch {
    return textResponse(502, "Bad Gateway");
  }
  return textResponse(200, "Rebuild triggered");
}
