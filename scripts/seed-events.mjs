// seed/events.json のイベントを、microCMS の書き込み API で入稿する。
//
// 使い方:
//   npm run seed:dry   … 送る内容を表示するだけで、microCMS には何も書かない
//   npm run seed       … 入稿する
//
// コンテンツ ID は「vol05」のように回数から決める。PUT は ID を指定して作るので、
// 何度実行しても同じ回が二重にできない。すでにある回は飛ばし、件数を最後に表示する。
// API キーの値は表示しない。
import { readFile } from "node:fs/promises";

const ENDPOINT = "events";
const dryRun = process.argv.includes("--dry-run");

// リポジトリ直下に .env があれば読む。dotenvx などで先に渡された値は上書きしない
try {
  process.loadEnvFile(new URL("../.env", import.meta.url));
} catch (err) {
  if (err.code !== "ENOENT") throw err;
}

function contentId(vol) {
  return `vol${String(vol).padStart(2, "0")}`;
}

function toIsoUtc(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) throw new Error(`heldAt を読めません: ${value}`);
  return date.toISOString();
}

async function loadEvents() {
  const raw = await readFile(new URL("../seed/events.json", import.meta.url), "utf-8");
  const events = JSON.parse(raw);
  const ids = new Set();
  for (const e of events) {
    for (const key of ["vol", "title", "heldAt", "summary"]) {
      if (e[key] === undefined || e[key] === "") {
        throw new Error(`${key} がありません: ${JSON.stringify(e).slice(0, 80)}`);
      }
    }
    const id = contentId(e.vol);
    if (ids.has(id)) throw new Error(`回数が重複しています: ${id}`);
    ids.add(id);
  }
  return events.map((e) => ({ id: contentId(e.vol), body: { ...e, heldAt: toIsoUtc(e.heldAt) } }));
}

function requireEnv(name) {
  const value = process.env[name];
  if (!value) throw new Error(`${name} が設定されていません（.env.example を参照）`);
  return value;
}

async function put(domain, apiKey, id, body) {
  const res = await fetch(`https://${domain}.microcms.io/api/v1/${ENDPOINT}/${id}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json", "X-MICROCMS-API-KEY": apiKey },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  return { ok: res.ok, status: res.status, text };
}

async function main() {
  const events = await loadEvents();
  if (dryRun) {
    for (const { id, body } of events) console.log(`[dry-run] PUT ${ENDPOINT}/${id}`, body.title);
    console.log(`[dry-run] ${events.length} 件。microCMS には何も送っていません`);
    return;
  }

  const domain = requireEnv("MICROCMS_SERVICE_DOMAIN");
  const apiKey = requireEnv("MICROCMS_WRITE_API_KEY");
  const result = { created: 0, skipped: 0, failed: 0 };
  for (const { id, body } of events) {
    const res = await put(domain, apiKey, id, body);
    if (res.ok) {
      result.created += 1;
      console.log(`作成: ${id} ${body.title}`);
    } else if (res.status === 400 && /already|存在/i.test(res.text)) {
      result.skipped += 1;
      console.log(`既にある: ${id}`);
    } else {
      result.failed += 1;
      console.error(`失敗: ${id} HTTP ${res.status} ${res.text.slice(0, 200)}`);
    }
  }
  console.log(`作成 ${result.created} 件 / 既にある ${result.skipped} 件 / 失敗 ${result.failed} 件`);
  if (result.failed > 0) process.exitCode = 1;
}

main().catch((err) => {
  console.error(err.message);
  process.exitCode = 1;
});
