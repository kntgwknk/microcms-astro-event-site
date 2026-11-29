import { describe, expect, it } from "vitest";
import {
  CARD_RATIO,
  heightFor,
  imageCropSrcset,
  imageCropUrl,
  imagePlaceholderUrl,
  ogImageUrl,
  placeholderStyle,
} from "../src/lib/event";
import type { MicroCMSImage } from "../src/lib/types";

const image: MicroCMSImage = { url: "https://images.microcms-assets.io/assets/x/y/photo.jpg" };
const withQuery: MicroCMSImage = { url: `${image.url}?q=80` };

describe("heightFor", () => {
  it("比に合う整数の高さを返す", () => {
    expect(heightFor(640, CARD_RATIO)).toBe(360);
    expect(heightFor(321, CARD_RATIO)).toBe(181);
  });
});

describe("imageCropUrl", () => {
  it("幅と高さと fit=crop を付ける", () => {
    const url = new URL(imageCropUrl(image, 640, CARD_RATIO));
    expect(url.searchParams.get("w")).toBe("640");
    expect(url.searchParams.get("h")).toBe("360");
    expect(url.searchParams.get("fit")).toBe("crop");
    expect(url.searchParams.get("fm")).toBe("webp");
  });

  it("元の URL のクエリを残す", () => {
    const url = new URL(imageCropUrl(withQuery, 320, CARD_RATIO));
    expect(url.searchParams.get("q")).toBe("80");
    expect(url.searchParams.get("w")).toBe("320");
  });

  it("元の URL に同じ名前のクエリがあれば、指定した値で置き換える", () => {
    const url = new URL(imageCropUrl({ url: `${image.url}?w=10&fit=max` }, 320, CARD_RATIO));
    expect(url.searchParams.getAll("w")).toEqual(["320"]);
    expect(url.searchParams.getAll("fit")).toEqual(["crop"]);
  });

  it("形式を変えられる", () => {
    expect(new URL(imageCropUrl(image, 320, CARD_RATIO, "avif")).searchParams.get("fm")).toBe("avif");
  });
});

describe("imageCropSrcset", () => {
  it("幅ごとに切り抜いた URL を並べる", () => {
    const srcset = imageCropSrcset(image, [320, 640], CARD_RATIO).split(", ");
    expect(srcset).toHaveLength(2);
    expect(srcset[0]).toBe(`${imageCropUrl(image, 320, CARD_RATIO)} 320w`);
    expect(srcset[1]).toBe(`${imageCropUrl(image, 640, CARD_RATIO)} 640w`);
  });
});

describe("imagePlaceholderUrl", () => {
  it("小さい幅とぼかしを付け、元のクエリを残す", () => {
    const url = new URL(imagePlaceholderUrl(withQuery));
    expect(url.searchParams.get("w")).toBe("32");
    expect(url.searchParams.get("blur")).toBe("10");
    expect(url.searchParams.get("q")).toBe("30");
    expect(url.searchParams.get("fm")).toBe("webp");
  });
});

describe("placeholderStyle", () => {
  it("背景画像の指定を返す", () => {
    const style = placeholderStyle(image);
    expect(style).toContain(`background-image:url("${imagePlaceholderUrl(image)}")`);
    expect(style).toContain("background-size:cover");
  });

  it("URL に引用符が入っていても style を壊さない", () => {
    // URL の解釈で " は %22 になるので、引用符が属性値に残らない
    const style = placeholderStyle({ url: 'https://example.com/a.jpg?x="y' });
    expect(style).not.toContain('"y');
    expect(style).toContain("%22");
  });
});

describe("ogImageUrl", () => {
  it("メイン画像を 1200×630 の JPEG に切り抜く", () => {
    const url = new URL(ogImageUrl(image) ?? "");
    expect(url.searchParams.get("w")).toBe("1200");
    expect(url.searchParams.get("h")).toBe("630");
    expect(url.searchParams.get("fit")).toBe("crop");
    expect(url.searchParams.get("fm")).toBe("jpg");
  });

  it("元の URL のクエリを残す", () => {
    expect(new URL(ogImageUrl(withQuery) ?? "").searchParams.get("q")).toBe("80");
  });

  it("メイン画像が無ければ null", () => {
    expect(ogImageUrl(undefined)).toBeNull();
  });
});
