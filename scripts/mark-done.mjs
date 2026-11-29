// 開催日時を過ぎた回の「申込みの状態」を、書き込み API の PATCH で「開催済み」にする。
//
// 使い方:
//   npm run mark-done:dry   … 変える予定の回を表示するだけで、何も書かない
//   npm run mark-done       … 変える
//
// 変えるのは status だけ。キー（MICROCMS_WRITE_API_KEY）には GET と PATCH の権限が要る。
// キーかサービスのドメインが無いときは、理由を表示して成功で終える
// （フォークや手元で、再ビルドの流れを止めないため）。API キーの値は表示しない。
import {
  buildListQuery,
  buildPatchBody,
  selectTargets,
} from "./lib/mark-done.mjs";

const ENDPOINT = "events";
const PAGE_SIZE = 100;
const dryRun = process.argv.includes("--dry-run");

try {
  process.loadEnvFile(new URL("../.env", import.meta.url));
} catch (err) {
  if (err.code !== "ENOENT") throw err;
}

async function fetchPending(domain, apiKey, now) {
  const found = [];
  let offset = 0;
  for (;;) {
    const url = `https://${domain}.microcms.io/api/v1/${ENDPOINT}?${buildListQuery(now, { limit: PAGE_SIZE, offset })}`;
    const res = await fetch(url, { headers: { "X-MICROCMS-API-KEY": apiKey } });
    if (!res.ok) {
      throw new Error(`一覧の取得に失敗しました: HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
    }
    const data = await res.json();
    found.push(...data.contents);
    offset += data.contents.length;
    if (data.contents.length === 0 || offset >= data.totalCount) break;
  }
  return found;
}

async function patch(domain, apiKey, id, body) {
  const res = await fetch(`https://${domain}.microcms.io/api/v1/${ENDPOINT}/${encodeURIComponent(id)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", "X-MICROCMS-API-KEY": apiKey },
    body: JSON.stringify(body),
  });
  return { ok: res.ok, status: res.status, text: await res.text() };
}

async function main() {
  const domain = process.env.MICROCMS_SERVICE_DOMAIN;
  const apiKey = process.env.MICROCMS_WRITE_API_KEY;
  if (!domain || !apiKey) {
    console.log("MICROCMS_SERVICE_DOMAIN か MICROCMS_WRITE_API_KEY が無いため、何もしません");
    return;
  }

  const now = new Date();
  const targets = selectTargets(await fetchPending(domain, apiKey, now), now);
  const body = buildPatchBody();
  const result = { updated: 0, failed: 0 };

  for (const { id } of targets) {
    if (dryRun) {
      console.log(`[dry-run] PATCH ${ENDPOINT}/${id} ${JSON.stringify(body)}`);
      continue;
    }
    const res = await patch(domain, apiKey, id, body);
    if (res.ok) {
      result.updated += 1;
      console.log(`開催済みにしました: ${id}`);
    } else {
      result.failed += 1;
      console.error(`失敗: ${id} HTTP ${res.status} ${res.text.slice(0, 200)}`);
    }
  }

  if (dryRun) {
    console.log(`[dry-run] 対象 ${targets.length} 件。microCMS には何も書いていません`);
    return;
  }
  console.log(`対象 ${targets.length} 件 / 更新 ${result.updated} 件 / 失敗 ${result.failed} 件`);
  if (result.failed > 0) process.exitCode = 1;
}

main().catch((err) => {
  console.error(err.message);
  process.exitCode = 1;
});
