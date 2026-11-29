import { describe, expect, it } from "vitest";
import { prepareBody, safeImageUrl, safeLinkUrl } from "../src/lib/body";

describe("prepareBody の消毒", () => {
  it("許可したタグはそのまま残す", () => {
    const { html } = prepareBody("<p>本文<strong>太字</strong></p><ul><li>項目</li></ul>");
    expect(html).toBe("<p>本文<strong>太字</strong></p><ul><li>項目</li></ul>");
  });

  it("script と、その中身を落とす", () => {
    const { html } = prepareBody("<p>a</p><script>alert(1)</script><p>b</p>");
    expect(html).not.toContain("script");
    expect(html).not.toContain("alert");
    expect(html).toContain("<p>b</p>");
  });

  it("iframe など許可していないタグを落とす", () => {
    const { html } = prepareBody('<p>a</p><iframe src="https://example.com"></iframe>');
    expect(html).not.toContain("iframe");
  });

  it("onclick などのイベント属性と style 属性を落とす", () => {
    const { html } = prepareBody(
      '<p onclick="x()" style="color:red">a</p><a href="https://example.com" onmouseover="y()">l</a>',
    );
    expect(html).not.toContain("onclick");
    expect(html).not.toContain("onmouseover");
    expect(html).not.toContain("style");
  });

  it("javascript: の URL のリンクから href を外し、文字は残す", () => {
    const { html } = prepareBody('<a href="javascript:alert(1)">押す</a>');
    expect(html).not.toContain("javascript");
    expect(html).toContain("押す");
  });

  it("大文字や空白で崩した javascript: も通さない", () => {
    expect(prepareBody('<a href=" JaVaScRiPt:alert(1)">x</a>').html).not.toMatch(/javascript/i);
  });

  it("https のリンクには rel を付け、mailto には付けない", () => {
    const { html } = prepareBody(
      '<a href="https://example.com/a">外部</a><a href="mailto:info@example.com">宛先</a>',
    );
    expect(html).toContain('href="https://example.com/a" rel="noopener noreferrer"');
    expect(html).toContain('<a href="mailto:info@example.com">宛先</a>');
  });

  it("画像は microCMS の配信元の https だけを残す", () => {
    const ok = prepareBody('<img src="https://images.microcms-assets.io/a.png" alt="図">').html;
    expect(ok).toContain("images.microcms-assets.io/a.png");
    expect(prepareBody('<img src="https://evil.example.com/a.png">').html).not.toContain("img");
    expect(prepareBody('<img src="data:image/png;base64,AAAA">').html).not.toContain("img");
    expect(prepareBody('<img src="x" onerror="y()">').html).not.toContain("onerror");
  });

  it("本文が空なら空のまま返す", () => {
    expect(prepareBody("")).toEqual({ html: "", toc: [] });
  });
});

describe("prepareBody の目次", () => {
  const source = "<h2>はじめに</h2><p>a</p><h3>詳しく</h3><h4>細かい</h4><h2>はじめに</h2>";

  it("h2 と h3 だけを順に拾う", () => {
    expect(prepareBody(source).toc).toEqual([
      { id: "section-1", level: 2, text: "はじめに" },
      { id: "section-2", level: 3, text: "詳しく" },
      { id: "section-3", level: 2, text: "はじめに" },
    ]);
  });

  it("同じ見出しが並んでも ID は重ならず、本文の見出しに同じ ID が付く", () => {
    const { html, toc } = prepareBody(source);
    expect(new Set(toc.map((t) => t.id)).size).toBe(toc.length);
    expect(html).toContain('<h2 id="section-1">はじめに</h2>');
    expect(html).toContain('<h3 id="section-2">詳しく</h3>');
  });

  it("見出しの中の装飾は文字だけを目次に入れる", () => {
    expect(prepareBody("<h2>第<strong>1</strong>部</h2>").toc[0].text).toBe("第1部");
  });

  it("入稿者が付けた id は上書きする", () => {
    expect(prepareBody('<h2 id="x">a</h2>').html).toContain('id="section-1"');
  });
});

describe("safeLinkUrl / safeImageUrl", () => {
  it("http・https・mailto だけを通す", () => {
    expect(safeLinkUrl("http://example.com/")).toBe("http://example.com/");
    expect(safeLinkUrl("mailto:a@example.com")).toBe("mailto:a@example.com");
    expect(safeLinkUrl("javascript:alert(1)")).toBeNull();
    expect(safeLinkUrl("data:text/html,x")).toBeNull();
    expect(safeLinkUrl("/relative")).toBeNull();
  });

  it("画像は配信元以外と http を通さない", () => {
    expect(safeImageUrl("http://images.microcms-assets.io/a.png")).toBeNull();
    expect(safeImageUrl("https://images.microcms-assets.io/a.png")).not.toBeNull();
  });
});
