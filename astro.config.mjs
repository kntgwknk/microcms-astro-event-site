// @ts-check
import { defineConfig } from "astro/config";

// ビルドのたびに microCMS から全件を読み、静的な HTML を書き出す。
// 入稿すると Webhook で Cloudflare Pages のビルドが走り、ページが増える
export default defineConfig({
  output: "static",
  trailingSlash: "always",
  build: { format: "directory" },
});
