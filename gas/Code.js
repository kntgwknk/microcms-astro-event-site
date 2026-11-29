// スプレッドシートの行を、microCMS の書き込み API で下書きとして入稿する。
// 行を本文に変える処理は event-rows.js にある。ここは Apps Script の API に触れる部分だけ。
//
// スクリプトのプロパティ（API キーはコードにもシートにも書かない）:
//   MICROCMS_SERVICE_DOMAIN … サービスのドメイン（xxxx.microcms.io の xxxx）
//   MICROCMS_WRITE_API_KEY  … PUT の権限だけを持つキー

var ENDPOINT = "events";
var HEADER_ROW = 1;
var RESULT_COLUMNS = ["result", "message"];

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu("microCMS")
    .addItem("下書きとして入稿", "submitDrafts")
    .addToUi();
}

function submitDrafts() {
  var props = PropertiesService.getScriptProperties();
  var domain = props.getProperty("MICROCMS_SERVICE_DOMAIN");
  var apiKey = props.getProperty("MICROCMS_WRITE_API_KEY");
  if (!domain || !apiKey) {
    throw new Error("スクリプトのプロパティに MICROCMS_SERVICE_DOMAIN と MICROCMS_WRITE_API_KEY を登録してください");
  }

  var sheet = SpreadsheetApp.getActiveSheet();
  var lastRow = sheet.getLastRow();
  if (lastRow <= HEADER_ROW) return;
  var lastCol = sheet.getLastColumn();
  var headers = sheet.getRange(HEADER_ROW, 1, 1, lastCol).getValues()[0].map(String);
  var resultCol = columnOf(headers, "result");
  var messageCol = columnOf(headers, "message");
  if (resultCol < 0 || messageCol < 0) {
    throw new Error("見出しの行に result と message の列を足してください");
  }

  var values = sheet.getRange(HEADER_ROW + 1, 1, lastRow - HEADER_ROW, lastCol).getValues();
  var rows = values.map(function (cells) {
    var row = {};
    headers.forEach(function (h, i) {
      row[h] = cells[i];
    });
    return row;
  });
  var plan = planEntries(rows);

  var counts = { created: 0, skipped: 0, failed: 0 };
  plan.forEach(function (entry, i) {
    var done = String(rows[i].result || "");
    if (done === "作成" || done === "既にある") return;
    if (isEmptyRow(rows[i])) return;

    var outcome = entry.ok ? putDraft(domain, apiKey, entry) : { result: "失敗", message: entry.reason };
    if (outcome.result === "作成") counts.created += 1;
    else if (outcome.result === "既にある") counts.skipped += 1;
    else counts.failed += 1;
    sheet.getRange(HEADER_ROW + 1 + i, resultCol + 1, 1, 2).setValues([[outcome.result, outcome.message]]);
  });

  SpreadsheetApp.getActive().toast(
    "作成 " + counts.created + " 件 / 既にある " + counts.skipped + " 件 / 失敗 " + counts.failed + " 件",
  );
}

function columnOf(headers, name) {
  return headers.indexOf(name);
}

function isEmptyRow(row) {
  return Object.keys(row).every(function (k) {
    return RESULT_COLUMNS.indexOf(k) >= 0 || String(row[k]).trim() === "";
  });
}

/**
 * ID を指定して下書きとして作る。
 * 既にある ID への応答は、サイトの入稿スクリプトと同じく 400 で「既に存在」と判定する
 */
function putDraft(domain, apiKey, entry) {
  var url = "https://" + domain + ".microcms.io/api/v1/" + ENDPOINT + "/" + entry.id + "?status=draft";
  var res = UrlFetchApp.fetch(url, {
    method: "put",
    contentType: "application/json",
    headers: { "X-MICROCMS-API-KEY": apiKey },
    payload: JSON.stringify(entry.body),
    muteHttpExceptions: true,
  });
  var code = res.getResponseCode();
  var text = res.getContentText();
  if (code === 201 || code === 200) return { result: "作成", message: entry.id };
  if (code === 400 && /already|存在/i.test(text)) return { result: "既にある", message: entry.id };
  return { result: "失敗", message: "HTTP " + code + " " + text.slice(0, 200) };
}
