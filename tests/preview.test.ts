import { describe, expect, it, vi } from "vitest";
import { escapeHtml, handlePreview, isValidEventId, renderPreviewHtml } from "../src/lib/preview";
import type { EventContent } from "../src/lib/types";

const env = { MICROCMS_SERVICE_DOMAIN: "example-service", MICROCMS_API_KEY: "test-key" };
const now = new Date("2026-11-29T00:00:00.000Z");

const draft: EventContent = {
  id: "vol07",
  vol: 7,
  title: "下書きの回",
  heldAt: "2099-01-10T01:00:00.000Z",
  venue: "オンライン",
  summary: "紹介文",
  body: "<p>本文の<strong>HTML</strong></p>",
  status: ["受付中"],
  entryFormUrl: "https://script.google.com/macros/s/EXAMPLE/exec",
};

function request(path: string, method = "GET"): Request {
  return new Request(`https://example.pages.dev${path}`, { method });
}

function okFetch(content: EventContent) {
  return vi.fn(async () => new Response(JSON.stringify(content), { status: 200 }));
}

describe("isValidEventId", () => {
  it("vol と 2 桁の数字だけ通す", () => {
    expect(isValidEventId("vol07")).toBe(true);
    expect(isValidEventId("vol7")).toBe(false);
    expect(isValidEventId("vol123")).toBe(false);
    expect(isValidEventId("vol07/../x")).toBe(false);
    expect(isValidEventId("vol07\n")).toBe(false);
    expect(isValidEventId(["vol07"])).toBe(false);
    expect(isValidEventId(undefined)).toBe(false);
  });
});

describe("handlePreview の入力検査", () => {
  it("draftKey が無いときは 400 を返し、microCMS を呼ばない", async () => {
    const fetchFn = okFetch(draft);
    const res = await handlePreview(request("/preview/vol07"), "vol07", env, fetchFn, now);
    expect(res.status).toBe(400);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("draftKey が空のときも 400", async () => {
    const fetchFn = okFetch(draft);
    const res = await handlePreview(request("/preview/vol07?draftKey="), "vol07", env, fetchFn, now);
    expect(res.status).toBe(400);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("ID の形が違うときは 400 を返し、microCMS を呼ばない", async () => {
    const fetchFn = okFetch(draft);
    for (const id of ["vol7", "abc", "vol07x", "../vol07"]) {
      const res = await handlePreview(request("/preview/x?draftKey=k"), id, env, fetchFn, now);
      expect(res.status).toBe(400);
    }
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("長すぎる draftKey は 400", async () => {
    const fetchFn = okFetch(draft);
    const res = await handlePreview(
      request(`/preview/vol07?draftKey=${"a".repeat(129)}`),
      "vol07",
      env,
      fetchFn,
      now,
    );
    expect(res.status).toBe(400);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("GET と HEAD 以外は 405", async () => {
    const fetchFn = okFetch(draft);
    const res = await handlePreview(request("/preview/vol07?draftKey=k", "POST"), "vol07", env, fetchFn, now);
    expect(res.status).toBe(405);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("環境変数が足りないときは、詳細を出さずに 500", async () => {
    const fetchFn = okFetch(draft);
    const res = await handlePreview(request("/preview/vol07?draftKey=k"), "vol07", {}, fetchFn, now);
    expect(res.status).toBe(500);
    expect(await res.text()).not.toContain("MICROCMS");
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("サービスのドメインに不正な文字があれば呼ばない", async () => {
    const fetchFn = okFetch(draft);
    const res = await handlePreview(
      request("/preview/vol07?draftKey=k"),
      "vol07",
      { ...env, MICROCMS_SERVICE_DOMAIN: "evil.example.com/" },
      fetchFn,
      now,
    );
    expect(res.status).toBe(500);
    expect(fetchFn).not.toHaveBeenCalled();
  });
});

describe("handlePreview の microCMS 呼び出し", () => {
  it("draftKey と API キーを付けて 1 件だけ取る", async () => {
    const fetchFn = okFetch(draft);
    await handlePreview(request("/preview/vol07?draftKey=a%26b%3Dc"), "vol07", env, fetchFn, now);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(fetchFn).toHaveBeenCalledWith(
      "https://example-service.microcms.io/api/v1/events/vol07?draftKey=a%26b%3Dc",
      { headers: { "X-MICROCMS-API-KEY": "test-key" } },
    );
  });

  it("microCMS が 404 なら 404", async () => {
    const fetchFn = vi.fn(async () => new Response("{}", { status: 404 }));
    const res = await handlePreview(request("/preview/vol07?draftKey=k"), "vol07", env, fetchFn, now);
    expect(res.status).toBe(404);
  });

  it("microCMS が 500 や通信失敗なら 502", async () => {
    const failing = vi.fn(async () => new Response("", { status: 500 }));
    expect((await handlePreview(request("/preview/vol07?draftKey=k"), "vol07", env, failing, now)).status).toBe(502);
    const thrown = vi.fn(async () => {
      throw new Error("network");
    });
    expect((await handlePreview(request("/preview/vol07?draftKey=k"), "vol07", env, thrown, now)).status).toBe(502);
  });

  it("JSON でない応答は 502", async () => {
    const fetchFn = vi.fn(async () => new Response("<html>", { status: 200 }));
    const res = await handlePreview(request("/preview/vol07?draftKey=k"), "vol07", env, fetchFn, now);
    expect(res.status).toBe(502);
  });

  it("成功したときはキャッシュと検索への登録を止める見出しを付ける", async () => {
    const res = await handlePreview(request("/preview/vol07?draftKey=k"), "vol07", env, okFetch(draft), now);
    expect(res.status).toBe(200);
    expect(res.headers.get("X-Robots-Tag")).toBe("noindex");
    expect(res.headers.get("Cache-Control")).toBe("private, no-store");
    expect(res.headers.get("Content-Type")).toContain("text/html");
    expect(res.headers.get("Content-Security-Policy")).toContain("default-src 'none'");
  });
});

describe("renderPreviewHtml", () => {
  it("上部に下書きと分かる帯を出す", () => {
    expect(renderPreviewHtml(draft, now)).toContain("下書きのプレビュー");
  });

  it("本文のリッチエディタの HTML はそのまま描く", () => {
    expect(renderPreviewHtml(draft, now)).toContain("<p>本文の<strong>HTML</strong></p>");
  });

  it("本文以外の文字列はエスケープする", () => {
    const hostile: EventContent = {
      ...draft,
      title: `<script>alert(1)</script>"'`,
      venue: "<img src=x onerror=alert(1)>",
      venueNote: "<b>",
      summary: "<i>",
      body: undefined,
    };
    const html = renderPreviewHtml(hostile, now);
    expect(html).not.toContain("<script>alert");
    expect(html).not.toContain("<img src=x");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;&quot;&#39;");
    expect(html).toContain("<p>&lt;i&gt;</p>");
  });

  it("申込みフォームは受付中で、許可した URL のときだけ埋め込む", () => {
    expect(renderPreviewHtml(draft, now)).toContain("<iframe");
    expect(renderPreviewHtml({ ...draft, entryFormUrl: "https://evil.example.com/" }, now)).not.toContain("<iframe");
    expect(renderPreviewHtml({ ...draft, status: ["準備中"] }, now)).not.toContain("<iframe");
  });

  it("画像の URL は https のものだけ出し、属性をエスケープする", () => {
    const withImage: EventContent = {
      ...draft,
      mainImage: { url: 'https://images.example.com/a.jpg?x="y"', alt: '"><x' },
    };
    const html = renderPreviewHtml(withImage, now);
    expect(html).toContain("<img src=");
    expect(html).not.toContain('alt=""><x');
    const http: EventContent = { ...draft, mainImage: { url: "http://images.example.com/a.jpg" } };
    expect(renderPreviewHtml(http, now)).not.toContain("<img");
  });
});

describe("escapeHtml", () => {
  it("5 つの特殊文字を置き換える", () => {
    expect(escapeHtml(`&<>"'`)).toBe("&amp;&lt;&gt;&quot;&#39;");
  });
});
