// 開催後の回を「開催済み」にするための純粋な関数。通信もファイルも扱わないので、単体テストで守る。

export const DONE_STATUS = "開催済み";

/**
 * 「開催日時を過ぎたのに開催済みでない回」を取る filters の文字列を返す。
 * 日時は microCMS の仕様どおり UTC の ISO 8601 で書く。
 * 状態が未設定の回も対象にするため、「開催済みでない」と「状態が無い」を OR でつなぐ
 */
export function buildPendingFilters(now) {
  const iso = now.toISOString();
  return `heldAt[less_than]${iso}[and](status[not_equals]${DONE_STATUS}[or]status[not_exists])`;
}

/** 一覧取得のクエリ文字列。受け取る項目は ID・開催日時・状態に絞る */
export function buildListQuery(now, { limit = 100, offset = 0 } = {}) {
  const params = new URLSearchParams({
    filters: buildPendingFilters(now),
    fields: "id,heldAt,status",
    limit: String(limit),
    offset: String(offset),
  });
  return params.toString();
}

/** 取得した 1 件の状態を文字列にする。select は配列で返る */
function statusValue(content) {
  const s = content.status;
  if (Array.isArray(s)) return s[0];
  return s;
}

/**
 * PATCH を送る回だけを選ぶ。
 * 取得の絞り込みだけに頼らず、ここでも開催前・開催済みを除く
 */
export function selectTargets(contents, now) {
  return contents.filter((c) => {
    if (typeof c.id !== "string" || c.id === "") return false;
    const held = new Date(c.heldAt).getTime();
    if (Number.isNaN(held)) return false;
    if (held >= now.getTime()) return false;
    return statusValue(c) !== DONE_STATUS;
  });
}

/** PATCH の本文。変えるのは status だけで、select は配列で渡す */
export function buildPatchBody() {
  return { status: [DONE_STATUS] };
}
