# MCP サーバーから下書きを入れる

AI のエージェントから、microCMS の公式 MCP サーバー経由で開催情報を「下書き」として入れ、人が画面プレビューで確かめてから公開する手順です。

microCMS の MCP サーバーはベータ版で、仕様が変わることがあります。ここに書いたツール名と設定の名前は、公式の文書（MCP サーバーのページ）で確かめたものだけです。

## 使う MCP サーバー

microCMS が提供するものは 2 種類あります。

| 種類 | 内容 | この手順での扱い |
| --- | --- | --- |
| リモートの MCP サーバー（microCMS がホスト） | URL は `https://mcp.microcms.io/mcp/<サービス ID>`。認証は `Authorization: Bearer <API キー>`。OAuth は未対応 | こちらを使う |
| ローカルの MCP サーバー（npm の `microcms-mcp-server`） | 手元で `npx` で起動する。環境変数は `MICROCMS_SERVICE_ID` と `MICROCMS_API_KEY` | GitHub の README に「今後は更新されない。新規利用にはリモートを推奨」と書かれているため使わない |

## 設定の例

`docs/mcp.example.json` が、Cursor の形式の例です。`${...}` の部分は、環境変数から読む指定です。値はファイルに書きません。環境変数の展開に対応するかどうかは、クライアントによります。

| 環境変数 | 内容 |
| --- | --- |
| `MICROCMS_SERVICE_ID` | サービス ID（`xxxx.microcms.io` の `xxxx`） |
| `MICROCMS_DRAFT_API_KEY` | AI に渡す下書き用の API キー。サイトのビルド用のキーとは別に作る |

Claude Code では、同じ内容を次のコマンドで登録します（microCMS の文書にある形です）。キーの値をコマンドに直接書かず、環境変数で渡します。

```
claude mcp add --transport http microcms https://mcp.microcms.io/mcp/${MICROCMS_SERVICE_ID} --header "Authorization: Bearer ${MICROCMS_DRAFT_API_KEY}"
```

## 入れてよい項目・入れない項目

入れてよいのは、公式サイトですでに公開している開催情報だけです。

| 項目（`events` API） | 扱い |
| --- | --- |
| `vol`、`title`、`heldAt`、`summary`、`body` | 入れてよい |
| `venue`、`venueNote` | 入れてよい |
| `status`、`entryFormUrl`、`slidesUrl` | 入れてよい。`entryFormUrl` は `https://script.google.com/` の URL だけが埋め込まれる |
| `mainImage`、`gallery` | 画像のアップロード（`microcms_upload_media`）は遅い・失敗することがあると公式にある。入れるときは管理画面から入れる |
| `flyer` | 登壇者の名前が写っていないものだけ |
| 参加者の情報（申込者の氏名・連絡先・属性） | **入れない**。申込みのデータは CMS に置かない |
| 登壇者の氏名 | **入れない**。本文・要約・チラシにも書かない |

AI に渡す元の資料に参加者の情報や登壇者の氏名が含まれるときは、入れる前に人が取り除きます。

## API キーの権限の分け方

- AI に渡すキーは、サイトのビルド用（GET だけ）とも、入稿のスクリプト用とも別に、専用に作る。公式も、AI 用に本番と別のキーを作り、必要な権限だけを許すよう書いている
- 権限は、`events` API に対する GET と POST だけを許す。PUT・PATCH・DELETE は許さない
- **公開の権限だけを持たないキーは作れない（確認できなかった）**。公式の書き込み API の文書が挙げる権限は、POST・PUT・PATCH のように HTTP の種類ごとで、下書きの作成（`status=draft` を付けた POST）と公開の作成（`status` を付けない POST）は同じ POST の権限です。キーの権限だけでは、AI が公開してしまうことを防げません
- そこで、次の 2 つでふせぐ
  1. MCP のクライアント側で、使えるツールを絞る。公式も、不要なツール（特に作成・更新・削除）を無効にするよう書いている
  2. 公開は、管理画面で人が行う。AI の作業手順に「下書きだけを作る」と明記する
- IP アドレスの制限をかけているサービスでは、MCP サーバーが固定でない IP から呼ぶため動かないことがある

### 使うツールを絞る

| 使う | 使わない（クライアントで無効にする） |
| --- | --- |
| `microcms_get_list`、`microcms_get_content`（読む） | `microcms_create_content_published`、`microcms_create_contents_bulk_published`（公開で作る） |
| `microcms_create_content_draft`（下書きを作る） | `microcms_update_content`（公開中のコンテンツを更新する） |
| `microcms_update_content_draft_only`（下書きだけを更新する） | `microcms_delete_content`、`microcms_patch_content_status`、`microcms_update_content_reservation` |
| | 媒体・API・メンバーの管理系（`microcms_*_media`、`microcms_create_api` など） |

Claude Code では、不要なツールを `deny` に入れて無効にします。ツール名は `mcp__<サーバー名>__<ツール名>` の形です（サーバー名を `microcms` で登録した場合）。

```json
{
  "permissions": {
    "deny": [
      "mcp__microcms__microcms_create_content_published",
      "mcp__microcms__microcms_create_contents_bulk_published",
      "mcp__microcms__microcms_update_content",
      "mcp__microcms__microcms_delete_content",
      "mcp__microcms__microcms_patch_content_status",
      "mcp__microcms__microcms_update_content_reservation"
    ]
  }
}
```

## 下書きから公開までの流れ

1. 人が、入れてよい項目だけの資料を AI に渡す。コンテンツ ID は `vol05` のように、`vol` と 2 桁の回数にそろえるよう指示する
2. AI が `microcms_create_content_draft` で下書きを作る。AI は公開しない
3. 人が、microCMS の管理画面で下書きを開き、画面プレビューで見た目と内容を確かめる。参加者の情報・登壇者の氏名が入っていないことも見る
4. 直すところは、管理画面で直すか、AI に `microcms_update_content_draft_only` で直させる
5. 問題がなければ、人が管理画面で公開する。公開すると Webhook でサイトが再ビルドされ、サイトに反映される

## 確かめられなかったこと

- キーの権限だけで、公開を禁じて下書きの作成だけを許す設定ができるか（文書に記載がない）
- 各ツールの必要な権限の名前（文書は「キーの権限の範囲で動く」とだけ書いている）
- `microcms_create_contents_bulk_draft` の仕様（連携先の API が文書に示されていない。この手順では使わない）
- 同じコンテンツ ID で作ろうとしたときの応答
