# microcms-astro-event-site

弘前で開いているAIの勉強会「津軽AI雑談室」の開催情報を、microCMSとAstroで組み立てるデモサイトです。

素のHTMLで手作りしていたイベントページを、ヘッドレスCMSで入稿する形に作り直しました。サイトはビルドのときにmicroCMSから開催情報を読み、静的なHTMLを書き出してCloudflare Pagesで配ります。下書きのプレビューとWebhookの受け口だけは、Cloudflare Pages Functionsでその場で処理します。

公開しているサイト：<https://microcms-astro-event-site.pages.dev/>

APIスキーマを決めた理由と運用の変わり方は[導入ガイド](docs/guide.md)に、作るなかでつまずいたことと調べ方は[つまずきの記録](docs/troubleshooting.md)に書いています。

## 構成

| 場所 | 役割 |
| --- | --- |
| `src/content.config.ts`・`src/lib/events-loader.ts` | AstroのContent Layerのloader。microCMSのAPI「events」を全件読み、ページは `getCollection("events")` で受け取る |
| `src/lib/microcms.ts` | microCMSから取り出す処理。`fields` で使う項目だけを取り、サイト設定（`site`）も読む |
| `src/lib/body.ts` | 本文のHTMLを許可リストで消毒し、見出しから目次を作る |
| `src/lib/event.ts` | 表示の判定（回数の表記、日時、申込みの状態）と画像のURLの組み立て |
| `functions/preview/[id].ts`・`src/lib/preview.ts` | 下書きのプレビュー |
| `functions/api/microcms-webhook.ts`・`src/lib/webhook.ts` | Webhookの受け口。署名を確かめてから再ビルドを呼ぶ |
| `scripts/` | 入稿（`seed-events.mjs`）、開催後の状態の更新（`mark-done.mjs`）、スキーマと型の照合（`check-schema.mjs`） |
| `gas/` | スプレッドシートから一括で入稿するApps Script |
| `microcms/` | 管理画面のAPIスキーマ（events・venues・site） |

## 使ったmicroCMSの機能

| 機能 | 使った場所 |
| --- | --- |
| リスト形式のAPIとオブジェクト形式のAPI | 開催回（events）と会場（venues）はリスト形式、サイト全体の告知（site）はオブジェクト形式 |
| コンテンツ参照と `depth` | 開催回から会場を参照し、1回の取得で会場名まで受け取る |
| 繰り返しフィールドとカスタムフィールド | 当日のタイムテーブル。1行の形（時刻と内容）をカスタムフィールドで決めている |
| 真偽値・セレクト・日時・画像・複数画像・リッチエディタ | 開催回の各項目 |
| 取得のクエリ `fields`・`filters`・`orders` | サイトのビルドでは使う項目だけを取る。開催後の状態の更新では「開催日時を過ぎて開催済みでない回」だけを取る |
| 書き込みAPI（PUT・PATCH） | 入稿はコンテンツIDを回数から決めたPUTで、何度流しても二重にならない。開催後は `status` だけをPATCHで「開催済み」にする |
| 画面プレビューと `draftKey` | 管理画面のプレビューボタンから、公開前の詳細ページを見る |
| Webhook（カスタム通知）と署名 | 公開中の内容が変わったときだけCloudflare Pagesを再ビルドする |
| 画像API | `w`・`fm` で幅と形式を指定したsrcset、`fit=crop` で縦横比をそろえたカード、ぼかした小さな画像の下敷き、1200×630に切り抜いたOGP画像 |
| MCPサーバー | AIのエージェントから下書きを入れる手順（`docs/mcp.md`） |
| APIキーの権限 | サイトのビルドはGETだけのキー、入稿と状態の更新は書き込みのキーと分けている |

### 使わなかったもの

- 無料プラン（Hobby）では、ファイルのフィールドを作れませんでした（2026-11-29に管理画面で確認）。ふりかえり資料はURLのテキストで持っています。
- `richEditorFormat=object` は旧リッチエディタだけのパラメータで、現行のリッチエディタには使えません。本文はHTMLで受け取り、ビルドのときに許可リストで消毒しています。
- 画像APIの `auto=format` は、microCMSの文書で非対応とされているので、形式は `fm=webp` で指定しています。
- OGP画像に回数とタイトルの文字を重ねる指定は、日本語を描けるかを文書で確かめられなかったので使っていません。

## 手元で動かす

Node.js 22以上が要ります。

```sh
npm ci
npm test
npm run check:schema
npm run build:fixture
```

`build:fixture` は `tests/fixtures/` の固定データを読み、microCMSを呼ばずにビルドします。microCMSから読んでビルドするときは、`.env.example` を見て `MICROCMS_SERVICE_DOMAIN` と `MICROCMS_API_KEY` を渡してから `npm run build` を実行します。キーが無ければ、空のサイトを作らずにビルドを止めます。

## 環境変数

| 名前 | 置き場所 | 使うところ |
| --- | --- | --- |
| `MICROCMS_SERVICE_DOMAIN` | Cloudflare Pages・GitHubのsecrets・手元 | すべて |
| `MICROCMS_API_KEY` | Cloudflare Pages・手元 | サイトのビルドと下書きのプレビュー。GETだけのキー |
| `MICROCMS_WEBHOOK_SECRET` | Cloudflare Pages（Secret） | Webhookの署名の確認。microCMSのWebhookの設定と同じ値 |
| `CLOUDFLARE_DEPLOY_HOOK_URL` | Cloudflare Pages（Secret）・GitHubのsecrets | 再ビルドの呼び出し |
| `MICROCMS_WRITE_API_KEY` | GitHubのsecrets・手元 | 入稿（PUT）と開催後の状態の更新（GETとPATCH） |

## 管理画面の設定

画面プレビューの遷移先URL:

```text
https://<サイトのドメイン>/preview/{CONTENT_ID}?draftKey={DRAFT_KEY}
```

プレビューの応答には `noindex` と `Cache-Control: private, no-store` を付けています。コンテンツIDが `vol` と2桁の数字でないとき、`draftKey` が無いときは400を返します。

Webhook:

1. Cloudflare PagesでDeploy Hookを作り、URLを `CLOUDFLARE_DEPLOY_HOOK_URL` に入れる。
2. microCMSのAPI「events」のWebhookに「カスタム通知」を足し、URLを `https://<サイトのドメイン>/api/microcms-webhook`、シークレットを `MICROCMS_WEBHOOK_SECRET` と同じ値にする。
3. 通知のタイミングは、公開・更新・公開終了・削除・下書きの保存と破棄をすべて選ぶ。下書きの保存だけの通知は、受け口が判定して再ビルドを呼びません。

署名（`X-MICROCMS-Signature`）が合わない要求には401を返します。Webhookの通知は再送されないので、取りこぼしは毎朝の再ビルド（`.github/workflows/daily-rebuild.yml`）で補います。

## 入稿の方法

| 方法 | 使う人 | 手順 |
| --- | --- | --- |
| 管理画面 | 入稿の担当者 | 下書きで保存し、画面プレビューで確かめてから公開する |
| `npm run seed` | 開発者 | `seed/events.json` の開催回をまとめて入れる。`npm run seed:dry` で送る内容だけを表示する |
| スプレッドシート | CMSの画面に慣れていない人 | `gas/README.md` |
| AIのエージェント | 開発者 | `docs/mcp.md`。下書きまでにとどめ、公開は人が行う |

開催日時を過ぎた回は、毎朝の再ビルドの前に `scripts/mark-done.mjs` が「開催済み」に変えます。手元では `npm run mark-done:dry` で対象の回だけを表示できます。

会場をテキストから参照へ移す手順は `docs/migrate-venues.md` にあります。参照が無い回は、これまでの会場のテキストを表示します。

## 作り方

Claude Code（AnthropicのAIコーディングツール）と作りました。使っていない機能を洗い出して機能ごとにIssueを分け、ファイルが重ならない組に分けて並行で実装しました。各PRには、実行したテストとビルドの結果を書いています。

## 画像と書体について

`public/images/` のロゴ・見出し・キャラクターの画像は、津軽AI雑談室の主催者が描いたものです。このリポジトリのライセンス（MIT）の対象に含まれず、ほかのサイトや作品には使えません。開催回の写真とチラシはmicroCMSに入れており、このリポジトリには含めていません。

書体はGoogle FontsのLINE Seed JP（SIL Open Font License）を読み込んでいます。
