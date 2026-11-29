// microCMS の Webhook の受け口（/api/microcms-webhook）。
// 署名の確認と、再ビルドが要るかの判定は src/lib/webhook.ts にあり、単体テストで確かめている。
import { handleWebhook, type WebhookEnv } from "../../src/lib/webhook";

interface Context {
  request: Request;
  env: WebhookEnv;
}

export function onRequest(context: Context): Promise<Response> {
  return handleWebhook(context.request, context.env, (url, init) => fetch(url, init));
}
