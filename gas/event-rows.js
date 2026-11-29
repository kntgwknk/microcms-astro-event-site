// シートの 1 行を、microCMS の入稿の本文に変える純粋な関数。
// Apps Script と Node の単体テストの両方で読むため、Apps Script の API には触れない。
// Apps Script ではファイルの中身がそのまま全体の関数になり、Node では末尾の module.exports で取り出す。

var REQUIRED_COLUMNS = ["vol", "title", "heldAt", "summary"];
var OPTIONAL_COLUMNS = ["venue", "venueNote"];

/** 回数から「vol05」の形のコンテンツ ID を作る。サイトの入稿スクリプトと同じ決め方 */
function contentId(vol) {
  var n = String(vol);
  return "vol" + (n.length < 2 ? "0" + n : n);
}

function isBlank(value) {
  return value === undefined || value === null || String(value).trim() === "";
}

/** 回数は 0 以上の整数だけを受ける。セルの 5 も "5" も 5.0 も同じに扱う */
function parseVol(value) {
  var text = String(value).trim();
  if (!/^\d+$/.test(text)) return null;
  return Number(text);
}

/**
 * 開催日時を UTC の ISO 8601 にする。
 * Date（シートの日時セル）はそのまま変換する。文字列は、時差の指定が無ければ日本時間として読む
 */
function toIsoUtc(value) {
  if (Object.prototype.toString.call(value) === "[object Date]") {
    return isNaN(value.getTime()) ? null : value.toISOString();
  }
  var text = String(value).trim();
  var m = text.match(/^(\d{4})[-\/](\d{1,2})[-\/](\d{1,2})(?:[ T](\d{1,2}):(\d{2}))?$/);
  var date;
  if (m) {
    var pad = function (s) {
      return ("0" + s).slice(-2);
    };
    var time = (m[4] ? pad(m[4]) : "00") + ":" + (m[5] || "00");
    date = new Date(m[1] + "-" + pad(m[2]) + "-" + pad(m[3]) + "T" + time + ":00+09:00");
  } else if (/^\d{4}-\d{2}-\d{2}T[\d:.]+(Z|[+-]\d{2}:\d{2})$/.test(text)) {
    date = new Date(text);
  } else {
    return null;
  }
  return isNaN(date.getTime()) ? null : date.toISOString();
}

/**
 * 見出しの名前をキーにした 1 行を、入稿する内容にする。
 * 必須の列が空・読めない値のときは送らず、理由を返す。空の任意の列は本文に含めない
 * （microCMS の書き込み API は、空にしたい項目は キーごと省く）
 */
function rowToEntry(row) {
  var missing = REQUIRED_COLUMNS.filter(function (c) {
    return isBlank(row[c]);
  });
  if (missing.length > 0) {
    return { ok: false, reason: "必須の列が空です: " + missing.join(", ") };
  }
  var vol = parseVol(row.vol);
  if (vol === null) return { ok: false, reason: "vol は 0 以上の整数にしてください" };
  var heldAt = toIsoUtc(row.heldAt);
  if (heldAt === null) return { ok: false, reason: "heldAt を読めません（例: 2026-12-12 14:00）" };

  var body = {
    vol: vol,
    title: String(row.title).trim(),
    heldAt: heldAt,
    summary: String(row.summary).trim(),
  };
  OPTIONAL_COLUMNS.forEach(function (c) {
    if (!isBlank(row[c])) body[c] = String(row[c]).trim();
  });
  return { ok: true, id: contentId(vol), body: body };
}

/**
 * 複数の行（見出しの名前をキーにしたもの）を、入稿の計画にする。
 * 同じ回数が複数の行にあるときは、2 行目以降を送らない
 */
function planEntries(rows) {
  var seen = {};
  return rows.map(function (row) {
    var entry = rowToEntry(row);
    if (!entry.ok) return entry;
    if (seen[entry.id]) {
      return { ok: false, reason: "回数が重複しています: " + entry.id };
    }
    seen[entry.id] = true;
    return entry;
  });
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    contentId: contentId,
    toIsoUtc: toIsoUtc,
    rowToEntry: rowToEntry,
    planEntries: planEntries,
  };
}
