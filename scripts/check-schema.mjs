// microCMS のスキーマ（microcms/api-schema-*.json）と src/lib/types.ts の interface を照らし合わせる。
// 管理画面の定義とコードの型が食い違ったまま公開されるのを CI で止めるためのもの。
//
// 照合するもの
//   - フィールドの有無（スキーマにあって型に無い、型にあってスキーマに無い）
//   - 必須かどうか（スキーマの required と、型の「?」の有無）
//   - number・boolean・media・mediaList の種類
//     richEditorV2 などほかの種類は、型が文字列でも構造でもよいので種類を見ない
//
// interface の読み取りは、このリポジトリの書き方（1 行 1 フィールド、コメントは行頭の JSDoc か //）を前提にする。
// 読めない行があれば黙って飛ばさず失敗させる。
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

// API 名 → 照合する interface 名。API を足したらここに 1 行足す
export const API_TO_INTERFACE = {
  events: "EventContent",
};

// microCMS が自動で付けるフィールド。スキーマには現れず、型にだけあってよい
export const SYSTEM_FIELDS = ["id", "createdAt", "updatedAt", "publishedAt", "revisedAt"];

// 型の側に書く画像の型名
const IMAGE_TYPE = "MicroCMSImage";

// スキーマの種類 → 型の書き方。ここに無い種類は種類を照合しない
export const KIND_TO_TYPE = {
  number: "number",
  boolean: "boolean",
  media: IMAGE_TYPE,
  mediaList: `${IMAGE_TYPE}[]`,
};

const CHECKED_TYPES = new Set(Object.values(KIND_TO_TYPE));

// 括弧の外にある「,」「:」の有無。型の途中にフィールドの区切りが紛れていないかを見る
function hasTopLevelSeparator(type) {
  let depth = 0;
  for (const ch of type) {
    if ("{[(<".includes(ch)) depth++;
    else if ("}])>".includes(ch)) depth--;
    else if ((ch === "," || ch === ":") && depth === 0) return true;
  }
  return false;
}

/**
 * ソースの中から interface を 1 つ読み、{ name: { type, optional } } を返す。
 * 読めない行があれば Error を投げる。
 */
export function parseInterface(source, interfaceName) {
  const lines = source.split(/\r?\n/);
  const startPattern = new RegExp(`^export interface ${interfaceName}\\s*\\{\\s*$`);
  const start = lines.findIndex((line) => startPattern.test(line));
  if (start === -1) {
    throw new Error(`interface ${interfaceName} が見つかりません`);
  }

  const fields = {};
  let inBlockComment = false;
  for (let i = start + 1; i < lines.length; i++) {
    const line = lines[i].trim();
    const where = `interface ${interfaceName} の ${i - start} 行目「${line}」`;

    if (inBlockComment) {
      if (line.includes("*/")) inBlockComment = false;
      continue;
    }
    if (line === "") continue;
    if (line === "}") return fields;
    if (line.startsWith("//")) continue;
    if (line.startsWith("/*")) {
      if (!line.includes("*/")) inBlockComment = true;
      continue;
    }

    const match = /^(\w+)(\?)?:\s*([^;]+?);\s*(?:\/\/.*)?$/.exec(line);
    if (!match) {
      throw new Error(`${where} を読み取れません`);
    }
    const [, name, question, type] = match;
    if (hasTopLevelSeparator(type)) {
      // 1 行に複数のフィールドを書いた形など
      throw new Error(`${where} を読み取れません（1 行 1 フィールドで書いてください）`);
    }
    if (name in fields) {
      throw new Error(`${where}: フィールド ${name} が重複しています`);
    }
    fields[name] = { type: type.trim(), optional: question === "?" };
  }
  throw new Error(`interface ${interfaceName} が閉じられていません`);
}

/**
 * スキーマ 1 つと、読み取った interface を照合し、食い違いのメッセージの配列を返す。
 * 空の配列なら一致している。
 */
export function compareSchema(schema, typeFields, label = "") {
  const prefix = label ? `${label}: ` : "";
  const problems = [];
  const apiFields = schema.apiFields ?? [];
  const schemaIds = new Set(apiFields.map((f) => f.fieldId));

  for (const field of apiFields) {
    const typed = typeFields[field.fieldId];
    if (!typed) {
      problems.push(`${prefix}スキーマにあるフィールド ${field.fieldId} が型にありません`);
      continue;
    }
    const required = field.required === true;
    if (required && typed.optional) {
      problems.push(`${prefix}${field.fieldId} はスキーマで必須ですが、型では省略可（?）になっています`);
    }
    if (!required && !typed.optional) {
      problems.push(`${prefix}${field.fieldId} はスキーマで必須ではありませんが、型では必須になっています`);
    }

    const expected = KIND_TO_TYPE[field.kind];
    if (expected !== undefined) {
      if (typed.type !== expected) {
        problems.push(
          `${prefix}${field.fieldId} はスキーマで ${field.kind} ですが、型は ${typed.type} です（${expected} のはず）`,
        );
      }
    } else if (CHECKED_TYPES.has(typed.type)) {
      problems.push(
        `${prefix}${field.fieldId} はスキーマで ${field.kind} ですが、型は ${typed.type} です`,
      );
    }
  }

  for (const name of Object.keys(typeFields)) {
    if (!schemaIds.has(name) && !SYSTEM_FIELDS.includes(name)) {
      problems.push(`${prefix}型にあるフィールド ${name} がスキーマにありません`);
    }
  }
  return problems;
}

/** スキーマのファイル名（api-schema-events.json）から API 名を取り出す */
export function apiNameOf(fileName) {
  const match = /^api-schema-(.+)\.json$/.exec(fileName);
  return match ? match[1] : null;
}

/** リポジトリ全体を照合して、食い違いのメッセージの配列を返す */
export function checkRepository(root) {
  const typesSource = readFileSync(new URL("src/lib/types.ts", root), "utf-8");
  const schemaDir = new URL("microcms/", root);
  const problems = [];
  const seenApis = new Set();

  for (const fileName of readdirSync(schemaDir).sort()) {
    const api = apiNameOf(fileName);
    if (api === null) continue;
    seenApis.add(api);
    const interfaceName = API_TO_INTERFACE[api];
    if (!interfaceName) {
      problems.push(`${fileName}: API「${api}」に対応する interface が scripts/check-schema.mjs の対応表にありません`);
      continue;
    }
    const schema = JSON.parse(readFileSync(new URL(fileName, schemaDir), "utf-8"));
    problems.push(...compareSchema(schema, parseInterface(typesSource, interfaceName), api));
  }

  for (const api of Object.keys(API_TO_INTERFACE)) {
    if (!seenApis.has(api)) {
      problems.push(`対応表にある API「${api}」のスキーマ（microcms/api-schema-${api}.json）がありません`);
    }
  }
  return problems;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const problems = checkRepository(new URL("../", import.meta.url));
    if (problems.length > 0) {
      console.error("スキーマと型が食い違っています");
      for (const p of problems) console.error(`  - ${p}`);
      process.exit(1);
    }
    console.log("スキーマと型は一致しています");
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
}
