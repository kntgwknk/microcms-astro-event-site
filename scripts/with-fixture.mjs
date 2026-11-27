// MICROCMS_USE_FIXTURE=1 を付けてコマンドを動かす。
// Windows と Linux で同じ npm script を使えるよう、環境変数の付け方をここにまとめる。
import { spawn } from "node:child_process";

const args = process.argv.slice(2);
if (args.length === 0) {
  console.error("使い方: node scripts/with-fixture.mjs <コマンド> [引数...]");
  process.exit(2);
}

// Windows では astro.cmd を探すためにシェルを通す。引数は package.json に書いた固定の値だけ
const child = spawn(args.join(" "), {
  stdio: "inherit",
  shell: true,
  env: { ...process.env, MICROCMS_USE_FIXTURE: "1" },
});
child.on("exit", (code) => process.exit(code ?? 1));
