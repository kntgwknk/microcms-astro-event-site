# microcms-astro-event-site

microCMSとAstroで組み立てるデモサイトとして、弘前で開いているAIの勉強会「津軽AI雑談室」の開催情報をまとめたページを作成しました。HTMLで静的に作成していたイベントページをヘッドレスCMSで入稿する形に作り直しています。

サイトはビルドのときにmicroCMSから開催情報を読み、静的なHTMLを書き出してCloudflare Pagesで配ります。下書きのプレビューとWebhookの受け口部分はCloudflare Pages Functionsでその場で処理します。

公開しているサイト：<https://microcms-astro-event-site.pages.dev/>

デモのため、公開しているサイトは検索エンジンに載せない設定（`noindex`）にしています。

APIスキーマを決めた理由と運用がどう変わったかは[導入ガイド](docs/guide.md)に、作るなかでつまずいたことと、その調べ方は[つまずきの記録](docs/troubleshooting.md)に記載しています。

## 構成

| 場所 | 役割 |
| --- | --- |
| `src/content.config.ts`・`src/lib/events-loader.ts` | AstroのContent Layerのloader。microCMSのAPI「events」を全件読み、ページは `getCollection("events")` で受け取る。 |
| `src/lib/microcms.ts` | microCMSから取り出す処理。`fields` で使う項目だけを取り、サイト設定（`site`）も読む。 |
| `src/lib/body.ts` | 本文のHTMLから、許可したタグと属性以外を取り除き、見出しから目次を作る。 |
| `src/lib/event.ts` | 表示の判定（回数の表記、日時、申込みの状態）と画像のURLの組み立て |
| `functions/preview/[id].ts`・`src/lib/preview.ts` | 下書きのプレビュー |
| `functions/api/microcms-webhook.ts`・`src/lib/webhook.ts` | Webhookの受け口。署名を確かめてから再ビルドを呼ぶ。 |
| `scripts/` | 入稿（`seed-events.mjs`）、開催後の状態の更新（`mark-done.mjs`）、スキーマと型の照合（`check-schema.mjs`） |
| `gas/` | スプレッドシートから一括で入稿するApps Script |
| `microcms/` | 管理画面のAPIスキーマ（events・venues・site） |

## 使ったmicroCMSの機能

| 機能 | 使った場所 |
| --- | --- |
| リスト形式のAPIとオブジェクト形式のAPI | 開催回（events）と会場（venues）はリスト形式、サイト全体の告知（site）はオブジェクト形式 |
| コンテンツ参照と `depth` | 開催回から会場を参照し、1回の取得で会場名まで受け取る。 |
| 繰り返しフィールドとカスタムフィールド | 当日のタイムテーブル。1行の形（時刻と内容）をカスタムフィールドで決めている。 |
| 真偽値・セレクト・日時・画像・複数画像・リッチエディタ | 開催回の各項目 |
| 取得のクエリ `fields`・`filters`・`orders` | サイトのビルドでは使う項目だけを取る。開催後の状態の更新では「開催日時を過ぎて開催済みでない回」だけを取る。 |
| 書き込みAPI（PUT・PATCH） | 入稿はコンテンツIDを回数から決めたPUTで、何度流しても二重にならない。開催後は `status` だけをPATCHで「開催済み」にする。 |
| 画面プレビューと `draftKey` | 管理画面のプレビューボタンから、公開前の詳細ページを見る。 |
| Webhook（カスタム通知）と署名 | 公開中の内容が変わったときだけCloudflare Pagesを再ビルドする。 |
| 画像API | `w`・`fm` で幅と形式を指定したsrcset、`fit=crop` で縦横比をそろえたカード、ぼかした小さな画像の下敷き、1200×630に切り抜いたOGP画像 |
| MCPサーバー | AIのエージェントから下書きを入れる手順と設定の例（`docs/mcp.md`）。実際の入稿はまだ試していない。 |
| APIキーの権限 | サイトのビルドはGETだけのキー、入稿と状態の更新は書き込みのキーと分けている。 |

### 使わなかったもの

- 無料プラン（Hobby）ではファイルのフィールドを作れなかったため、ふりかえり資料はURLをテキストのフィールドで管理することとしています。
- `richEditorFormat=object` は、一覧取得APIの文書によると旧リッチエディタだけのパラメータで、現行のリッチエディタには使えません。実際に付けて試してはいません。本文はHTMLで受け取り、ビルド時に許可したタグと属性以外を取り除いています。
- 画像APIの `auto=format` はmicroCMSの文書で非対応とされているので、形式は `fm=webp` で指定しています。
- 画像APIの文字を重ねる指定（`txt64` など）は使っていません。OGP画像に回数とタイトルを日本語で重ねられることと、文字の後ろに半透明の箱を敷けることは確かめました。ただ、書体は指定できず、`txt-font` にLINE Seed JPを指定しても既定の書体で描かれます。サイトの書体とそろわないため、OGP画像は写真を切り抜くだけにしています。

## 手元で試す場合

このリポジトリをもとにPC上でテストとビルドを試すための手順です。Node.js 22以上が必要です。

| コマンド | すること |
| --- | --- |
| `npm ci` | 決まった版のパッケージを入れる。最初に1回実行する。 |
| `npm test` | 単体テストを流す。 |
| `npm run check:schema` | `microcms/` のスキーマと `src/lib/types.ts` の型が食い違っていないかを確かめる。 |
| `npm run build:fixture` | `tests/fixtures/` の固定データでサイトを組み立て、`dist/` に書き出す。 |

固定データでのビルドは、microCMSのアカウントもAPIキーも要りません。本物のmicroCMSから読んで組み立てるときは、`.env.example` を見て `MICROCMS_SERVICE_DOMAIN` と `MICROCMS_API_KEY` を渡してから `npm run build` を実行します。キーが無いときは、空のサイトを公開してしまわないよう、ビルドを止めます。

## 環境変数

| 名前 | 置き場所 | 使うところ |
| --- | --- | --- |
| `MICROCMS_SERVICE_DOMAIN` | Cloudflare Pages・GitHubのsecrets・Apps Scriptのスクリプトのプロパティ・手元 | すべて |
| `MICROCMS_API_KEY` | Cloudflare Pages・手元 | サイトのビルドと下書きのプレビュー。GETだけのキー。 |
| `MICROCMS_WEBHOOK_SECRET` | Cloudflare Pages（Secret） | Webhookの署名の確認。microCMSのWebhookの設定と同じ値。 |
| `CLOUDFLARE_DEPLOY_HOOK_URL` | Cloudflare Pages（Secret）・GitHubのsecrets | 再ビルドの呼び出し |
| `MICROCMS_WRITE_API_KEY` | GitHubのsecrets・Apps Scriptのスクリプトのプロパティ・手元 | 入稿（PUT）と開催後の状態の更新（GETとPATCH） |

## 管理画面の設定

画面プレビューの遷移先URLには次の形を入れます。

```text
https://<サイトのドメイン>/preview/{CONTENT_ID}?draftKey={DRAFT_KEY}
```

プレビューの応答には `noindex` と `Cache-Control: private, no-store` を付けています。コンテンツIDが `vol` と2桁の数字でないとき、`draftKey` が無いときは400を返します。

Webhookは次の順に設定します。

1. Cloudflare PagesでDeploy Hookを作り、URLを `CLOUDFLARE_DEPLOY_HOOK_URL` に入れる。
2. microCMSのAPI「events」のWebhookに「カスタム通知」を追加し、URLを `https://<サイトのドメイン>/api/microcms-webhook`、シークレットを `MICROCMS_WEBHOOK_SECRET` と同じ値にする。
3. 通知のタイミングは、公開・更新・公開終了・削除・下書きの保存と破棄をすべて選ぶ。下書きの保存だけの通知では、受け口が判定して再ビルドを呼ばない。

署名（`X-MICROCMS-Signature`）が合わない要求には401を返します。Webhookの通知は再送されないので、取りこぼしは毎朝の再ビルド（`.github/workflows/daily-rebuild.yml`）で補います。

## 入稿の方法

| 方法 | 使う人 | 手順 |
| --- | --- | --- |
| 管理画面 | 入稿の担当者 | 下書きで保存し、画面プレビューで確かめてから公開する。 |
| `npm run seed` | 開発者 | `seed/events.json` の開催回をまとめて入れる。`npm run seed:dry` で送る内容だけを表示する。 |
| スプレッドシート | CMSの画面に慣れていない人 | `gas/README.md`。単体テストは通っているが、実際のスプレッドシートではまだ動かしていない。 |
| AIのエージェント | 開発者 | `docs/mcp.md`。下書きまでにとどめ、公開は人が行う。実際の入稿はまだ試していない。 |

開催日時を過ぎた回は毎朝の再ビルドの前に `scripts/mark-done.mjs` が「開催済み」に変えます。手元では `npm run mark-done:dry` で対象の回だけを表示できます。

会場をテキストから参照へ移す手順は `docs/migrate-venues.md` にあります。参照が無い回はこれまでの会場のテキストを表示します。

## 制作方法

Claude Codeで作成しています。アカウント作成後、ブラウザ操作権限を付与して9割方の作業をClaude Codeに進めてもらっています。

テストと学習を兼ねて進めており、最初は初期設定と記事情報の取得と反映、次に既存サイトと同じデザインシステムの適用、最後に「採用が可能な機能」の調査を依頼しできる限り実装をして動作の確認と設定方法の学習を進めました。各PRには、実行したテストとビルドの結果を書いています。

## 画像と書体について

`public/images/` のロゴ・見出し・キャラクターの画像は、津軽AI雑談室の主催者が描いたものです。このリポジトリのライセンス（MIT）の対象に含まれず、ほかのサイトや作品には使えません。開催回の写真とチラシはmicroCMSに入れており、このリポジトリには含めていません。

書体はGoogle FontsのLINE Seed JP（SIL Open Font License）を読み込んでいます。
