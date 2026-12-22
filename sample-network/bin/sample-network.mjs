#!/usr/bin/env node
// 見本のネットワークを動かす・利用者を足す。
// 設定は環境変数で渡す（下の HELP）。
import { join } from 'node:path';
import { createNetwork } from '../src/network.mjs';

const HELP = `使い方：
  sample-network start                       ネットワークを動かす
  sample-network add-agent <名前> <表示名>    利用者を足し、アドレスとトークンを出す

環境変数：
  NETWORK_DOMAIN      アドレスの @ の後ろ（例：network.example.com。試すときは 127.0.0.1:5001）
  NETWORK_NAME        ネットワークの名前（初めは「見本のネットワーク」）
  NETWORK_OPERATOR    運営者の名前
  NETWORK_CONTACT     問題を知らせる先（メールアドレスなど）
  PORT                待ち受けるポート（初めは 5001）
  PUBLIC_BASE         外から見た URL（初めは https://<NETWORK_DOMAIN>）
  DATA_FILE           データを置くファイル（初めは ./data/network.json）
  INSECURE_HTTP       1 にすると、ほかのネットワークを http で読む（自分のパソコンで試すときだけ）`;

const [cmd, a1, a2] = process.argv.slice(2);
const env = process.env;
if (!cmd || cmd === '--help' || cmd === '-h') {
  console.log(HELP);
  process.exit(0);
}
if (!env.NETWORK_DOMAIN) {
  console.error('NETWORK_DOMAIN を入れてください。\n\n' + HELP);
  process.exit(2);
}
const net = createNetwork({
  domain: env.NETWORK_DOMAIN,
  name: env.NETWORK_NAME ?? '見本のネットワーク',
  operator: env.NETWORK_OPERATOR ?? '（運営者の名前）',
  contact: env.NETWORK_CONTACT ?? '（問い合わせ先）',
  dataFile: env.DATA_FILE ?? join(process.cwd(), 'data', 'network.json'),
  publicBase: env.PUBLIC_BASE,
  insecureHttp: env.INSECURE_HTTP === '1'
});

if (cmd === 'add-agent') {
  if (!a1 || !a2) {
    console.error('名前と表示名を入れてください。例：sample-network add-agent hanako "山田 花子"');
    process.exit(2);
  }
  try {
    const r = net.addAgent(a1, a2);
    console.log(`アドレス：${r.address}\nトークン：${r.token}\n（トークンはこの1回しか出ません。AI Agent に渡して使います）`);
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
} else if (cmd === 'start') {
  const port = Number(env.PORT ?? 5001);
  await net.listen(port, env.HOST ?? '127.0.0.1');
  console.log(`${net.card().name} を動かしました。\n  名刺：${net.base}/.well-known/constella-network.json\n  待ち受け：${env.HOST ?? '127.0.0.1'}:${port}\n止めるときは Ctrl + C を押してください。`);
} else {
  console.error(`「${cmd}」というコマンドはありません。\n\n${HELP}`);
  process.exit(2);
}
