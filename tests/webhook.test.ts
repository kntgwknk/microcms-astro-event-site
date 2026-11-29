import { describe, expect, it, vi } from "vitest";
import { explainRebuild, handleWebhook, needsRebuild, verifySignature } from "../src/lib/webhook";

const SECRET = "test-secret";
const HOOK = "https://api.cloudflare.com/client/v4/pages/webhooks/deploy_hooks/example";
const env = { MICROCMS_WEBHOOK_SECRET: SECRET, CLOUDFLARE_DEPLOY_HOOK_URL: HOOK };

async function sign(body: string, secret = SECRET): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const mac = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(body));
  return Array.from(new Uint8Array(mac), (b) => b.toString(16).padStart(2, "0")).join("");
}

function payload(oldSnap: unknown, newSnap: unknown, type = "edit") {
  return { service: "s", api: "events", id: "vol07", type, contents: { old: oldSnap, new: newSnap } };
}

const published = (value: unknown, extra: string[] = []) => ({
  status: ["PUBLISH", ...extra],
  publishValue: value,
  draftValue: extra.includes("DRAFT") ? { id: "vol07", title: "下書き" } : null,
});

async function post(body: string, signature: string | null, fetchFn = vi.fn(async () => new Response("{}", { status: 200 }))) {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (signature !== null) headers["X-MICROCMS-Signature"] = signature;
  const res = await handleWebhook(
    new Request("https://example.pages.dev/api/microcms-webhook", { method: "POST", headers, body }),
    env,
    fetchFn,
  );
  return { res, fetchFn };
}

describe("verifySignature", () => {
  it("正しい署名を通す（大文字の 16 進も同じ）", async () => {
    const sig = await sign("abc");
    expect(await verifySignature("abc", sig, SECRET)).toBe(true);
    expect(await verifySignature("abc", sig.toUpperCase(), SECRET)).toBe(true);
  });

  it("本文かシークレットが違えば通さない", async () => {
    const sig = await sign("abc");
    expect(await verifySignature("abcd", sig, SECRET)).toBe(false);
    expect(await verifySignature("abc", sig, "other")).toBe(false);
  });

  it("空・16 進でない・長さの違う値は通さない", async () => {
    expect(await verifySignature("abc", null, SECRET)).toBe(false);
    expect(await verifySignature("abc", "", SECRET)).toBe(false);
    expect(await verifySignature("abc", "zz", SECRET)).toBe(false);
    expect(await verifySignature("abc", "abc", SECRET)).toBe(false);
    expect(await verifySignature("abc", (await sign("abc")).slice(2), SECRET)).toBe(false);
  });

  it("シークレットが空なら通さない", async () => {
    expect(await verifySignature("abc", await sign("abc"), "")).toBe(false);
  });
});

describe("needsRebuild", () => {
  it("新規に公開したときは再ビルドする", () => {
    expect(needsRebuild(payload(null, published({ id: "vol07", title: "a" }), "new"))).toBe(true);
  });

  it("公開中の内容を更新したときは再ビルドする", () => {
    expect(needsRebuild(payload(published({ title: "a" }), published({ title: "b" })))).toBe(true);
  });

  it("下書きだけを新規に保存したときは再ビルドしない", () => {
    const draftOnly = { status: ["DRAFT"], publishValue: null, draftValue: { title: "a" } };
    expect(needsRebuild(payload(null, draftOnly, "new"))).toBe(false);
  });

  it("下書きだけのコンテンツを編集したときは再ビルドしない", () => {
    const before = { status: ["DRAFT"], publishValue: null, draftValue: { title: "a" } };
    const after = { status: ["DRAFT"], publishValue: null, draftValue: { title: "b" } };
    expect(needsRebuild(payload(before, after))).toBe(false);
  });

  it("公開中のコンテンツに下書きを保存しただけなら再ビルドしない", () => {
    const value = { id: "vol07", title: "a", nested: { x: 1, y: [1, 2] } };
    const before = published(value);
    const after = published({ nested: { y: [1, 2], x: 1 }, title: "a", id: "vol07" }, ["DRAFT"]);
    expect(needsRebuild(payload(before, after))).toBe(false);
  });

  it("下書きの保存で updatedAt だけが進んでも再ビルドしない（実際の通知の形）", () => {
    const before = published({ id: "vol07", title: "a", updatedAt: "2026-11-29T10:00:00.000Z" });
    const after = published(
      { id: "vol07", title: "a", updatedAt: "2026-11-29T12:11:40.000Z" },
      ["DRAFT"],
    );
    const decision = explainRebuild(payload(before, after));
    expect(decision.rebuild).toBe(false);
    expect(decision.reason).toBe("unchanged");
    expect(decision.changedKeys).toEqual(["updatedAt"]);
  });

  it("公開版の中身が変われば、updatedAt を無視しても再ビルドする", () => {
    const before = published({ title: "a", revisedAt: "t1", updatedAt: "t1" });
    const after = published({ title: "a", revisedAt: "t2", updatedAt: "t2" });
    const decision = explainRebuild(payload(before, after));
    expect(decision.rebuild).toBe(true);
    expect(decision.reason).toBe("publish-value-changed");
    expect(decision.changedKeys).toEqual(["revisedAt", "updatedAt"]);
  });

  it("公開を終了したときは再ビルドする", () => {
    const closed = { status: ["CLOSED"], publishValue: null, draftValue: null };
    expect(needsRebuild(payload(published({ title: "a" }), closed))).toBe(true);
  });

  it("公開中のコンテンツを削除したときは再ビルドする", () => {
    expect(needsRebuild(payload(published({ title: "a" }), null, "delete"))).toBe(true);
  });

  it("下書きのコンテンツを削除したときは再ビルドしない", () => {
    const draftOnly = { status: ["DRAFT"], publishValue: null, draftValue: { title: "a" } };
    expect(needsRebuild(payload(draftOnly, null, "delete"))).toBe(false);
  });

  it("API の設定の変更など contents が無い通知と、読めない形は再ビルドに倒す", () => {
    expect(needsRebuild({ type: "edit", contents: null })).toBe(true);
    expect(needsRebuild({})).toBe(true);
    expect(needsRebuild(null)).toBe(true);
    expect(needsRebuild("x")).toBe(true);
  });
});

describe("handleWebhook", () => {
  const publishBody = JSON.stringify(payload(null, published({ title: "a" }), "new"));

  it("POST 以外は 405 を返し、何も呼ばない", async () => {
    const fetchFn = vi.fn(async () => new Response("{}"));
    for (const method of ["GET", "PUT", "DELETE"]) {
      const res = await handleWebhook(new Request("https://x.example/api", { method }), env, fetchFn);
      expect(res.status).toBe(405);
      expect(res.headers.get("Allow")).toBe("POST");
    }
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("署名が無いときは 401 を返し、Deploy Hook を呼ばない", async () => {
    const { res, fetchFn } = await post(publishBody, null);
    expect(res.status).toBe(401);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("署名が合わないときは 401 を返し、Deploy Hook を呼ばない", async () => {
    const { res, fetchFn } = await post(publishBody, await sign(`${publishBody} `));
    expect(res.status).toBe(401);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("下書きの保存だけの通知は 200 を返し、Deploy Hook を呼ばない", async () => {
    const draftOnly = JSON.stringify(
      payload(null, { status: ["DRAFT"], publishValue: null, draftValue: { title: "a" } }, "new"),
    );
    const { res, fetchFn } = await post(draftOnly, await sign(draftOnly));
    expect(res.status).toBe(200);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("公開の通知では Deploy Hook へ POST する", async () => {
    const { res, fetchFn } = await post(publishBody, await sign(publishBody));
    expect(res.status).toBe(200);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(fetchFn).toHaveBeenCalledWith(HOOK, { method: "POST" });
  });

  it("署名が正しくても JSON でない本文は 400", async () => {
    const { res, fetchFn } = await post("not json", await sign("not json"));
    expect(res.status).toBe(400);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("Deploy Hook が失敗したら 502", async () => {
    const failing = vi.fn(async () => new Response("", { status: 500 }));
    const { res } = await post(publishBody, await sign(publishBody), failing);
    expect(res.status).toBe(502);
    const thrown = vi.fn(async () => {
      throw new Error("network");
    });
    const { res: res2 } = await post(publishBody, await sign(publishBody), thrown);
    expect(res2.status).toBe(502);
  });

  it("環境変数が足りないときは、署名の検査より前に 500", async () => {
    const fetchFn = vi.fn(async () => new Response("{}"));
    const res = await handleWebhook(
      new Request("https://x.example/api", { method: "POST", body: publishBody }),
      { MICROCMS_WEBHOOK_SECRET: SECRET },
      fetchFn,
    );
    expect(res.status).toBe(500);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("大きすぎる本文は 413", async () => {
    const big = "a".repeat(1024 * 1024 + 1);
    const { res, fetchFn } = await post(big, await sign(big));
    expect(res.status).toBe(413);
    expect(fetchFn).not.toHaveBeenCalled();
  });
});
