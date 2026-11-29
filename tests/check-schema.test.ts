import { describe, expect, it } from "vitest";
// @ts-expect-error スクリプトは型定義を持たない .mjs
import { apiNameOf, checkRepository, compareSchema, parseInterface } from "../scripts/check-schema.mjs";

const source = `
export interface Sample {
  id: string;
  /** 回数 */
  vol: number;
  title: string;
  /**
   * 複数行のコメント
   */
  flag?: boolean;
  // 行コメント
  image?: MicroCMSImage;
  images?: MicroCMSImage[];
  body?: string;
}
`;

const schema = {
  apiFields: [
    { fieldId: "vol", kind: "number", required: true },
    { fieldId: "title", kind: "text", required: true },
    { fieldId: "flag", kind: "boolean", required: false },
    { fieldId: "image", kind: "media", required: false },
    { fieldId: "images", kind: "mediaList", required: false },
    { fieldId: "body", kind: "richEditorV2", required: false },
  ],
};

describe("parseInterface", () => {
  it("フィールドと省略可かどうかを読む", () => {
    const fields = parseInterface(source, "Sample");
    expect(fields.vol).toEqual({ type: "number", optional: false });
    expect(fields.flag).toEqual({ type: "boolean", optional: true });
    expect(fields.images).toEqual({ type: "MicroCMSImage[]", optional: true });
    expect(Object.keys(fields)).toEqual(["id", "vol", "title", "flag", "image", "images", "body"]);
  });

  it("読めない行があれば黙って飛ばさず失敗する", () => {
    const broken = source.replace("title: string;", "title: string, extra: number;");
    expect(() => parseInterface(broken, "Sample")).toThrow(/読み取れません/);
  });

  it("interface が無ければ失敗する", () => {
    expect(() => parseInterface(source, "Missing")).toThrow(/見つかりません/);
  });

  it("閉じていなければ失敗する", () => {
    expect(() => parseInterface("export interface Sample {\n  a: string;\n", "Sample")).toThrow(/閉じられていません/);
  });

  it("同じフィールドの重複は失敗する", () => {
    expect(() => parseInterface("export interface Sample {\n  a: string;\n  a: number;\n}", "Sample")).toThrow(/重複/);
  });
});

describe("compareSchema", () => {
  it("一致していれば食い違いは無い", () => {
    expect(compareSchema(schema, parseInterface(source, "Sample"))).toEqual([]);
  });

  it("スキーマにあって型に無いフィールドを名前を挙げて報告する", () => {
    const extended = { apiFields: [...schema.apiFields, { fieldId: "venue", kind: "text", required: false }] };
    const problems = compareSchema(extended, parseInterface(source, "Sample"));
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("venue");
  });

  it("型にあってスキーマに無いフィールドを名前を挙げて報告する（id などの自動項目は除く）", () => {
    const reduced = { apiFields: schema.apiFields.filter((f) => f.fieldId !== "title") };
    const problems = compareSchema(reduced, parseInterface(source, "Sample"));
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("title");
  });

  it("必須のフィールドが型で省略可なら報告する", () => {
    const loose = source.replace("title: string;", "title?: string;");
    const problems = compareSchema(schema, parseInterface(loose, "Sample"));
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("title");
    expect(problems[0]).toContain("必須");
  });

  it("必須でないフィールドが型で必須なら報告する", () => {
    const strict = source.replace("flag?: boolean;", "flag: boolean;");
    const problems = compareSchema(schema, parseInterface(strict, "Sample"));
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("flag");
  });

  it("number・boolean・media・mediaList の種類の食い違いを報告する", () => {
    const wrong = source
      .replace("vol: number;", "vol: string;")
      .replace("flag?: boolean;", "flag?: string;")
      .replace("image?: MicroCMSImage;", "image?: MicroCMSImage[];")
      .replace("images?: MicroCMSImage[];", "images?: MicroCMSImage;");
    const problems = compareSchema(schema, parseInterface(wrong, "Sample"));
    expect(problems).toHaveLength(4);
  });

  it("スキーマでは文字列の項目が型で number なら報告する", () => {
    const wrong = source.replace("title: string;", "title: number;");
    const problems = compareSchema(schema, parseInterface(wrong, "Sample"));
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("title");
  });

  it("richEditorV2 の型は何であっても照合しない", () => {
    const structured = source.replace("body?: string;", "body?: string | { blocks: string[] };");
    expect(compareSchema(schema, parseInterface(structured, "Sample"))).toEqual([]);
  });

  it("ラベルがあればメッセージの先頭に付く", () => {
    const reduced = { apiFields: [] };
    const problems = compareSchema(reduced, parseInterface(source, "Sample"), "sample");
    expect(problems.every((p: string) => p.startsWith("sample: "))).toBe(true);
  });
});

describe("apiNameOf", () => {
  it("ファイル名から API 名を取り出す", () => {
    expect(apiNameOf("api-schema-events.json")).toBe("events");
    expect(apiNameOf("README.md")).toBeNull();
  });
});

describe("いまのリポジトリ", () => {
  it("スキーマと型が一致している", () => {
    expect(checkRepository(new URL("../", import.meta.url))).toEqual([]);
  });
});
