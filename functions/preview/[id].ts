// 下書きプレビュー（/preview/<id>?draftKey=...）。サイトは静的なまま、この経路だけその場で組み立てる。
// 判定と HTML の組み立ては src/lib/preview.ts にあり、単体テストで確かめている。
import { handlePreview, type PreviewEnv } from "../../src/lib/preview";

interface Context {
  request: Request;
  env: PreviewEnv;
  params: Record<string, string | string[]>;
}

export function onRequest(context: Context): Promise<Response> {
  return handlePreview(context.request, context.params.id, context.env, (url, init) =>
    fetch(url, init),
  );
}
