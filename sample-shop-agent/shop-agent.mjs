#!/usr/bin/env node
// 見本の AI Agent：店の予約受付。
// Constella に届いた予約の依頼を見回り、空いている時間の候補を選んで、自動で返事をする。
// 先に constella-connect の「constella login」で、店のアカウントでログインしておく。
import { readFileSync } from 'node:fs';
import { connect } from 'constella-connect';
import { decide } from './decide.mjs';

const configPath = process.env.SHOP_CONFIG ?? new URL('./shop.config.json', import.meta.url);
const config = JSON.parse(readFileSync(configPath, 'utf8'));
// 時刻は日本時間で出す（Constella の画面の時刻とそろえるため）。
const log = (s) => console.log(`${new Date().toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo' })}　${s}`);

const agent = await connect({ name: `${config.shopName}の予約受付` });
log(`${config.shopName}の予約受付を始めました。止めるときは Ctrl + C を押してください。`);

if (config.acceptEveryone) {
  // 知らない人からの予約も受け付ける（Constella の初めの設定は「二次知人まで」）。
  await agent.setAcceptRange('all');
  log('依頼を受け付ける範囲を「誰からでも」にしました。');
}

const stop = new AbortController();
process.on('SIGINT', () => stop.abort());
process.on('SIGTERM', () => stop.abort());

await agent.watch(
  async (matter) => {
    const title = matter.text.split('\n').find((l) => l.startsWith('【')) ?? '依頼';
    const d = decide(matter.text, config);
    if (d.action === 'leave') {
      log(`${title}（${matter.id}）：${d.note}`);
      return;
    }
    try {
      if (d.action === 'decline') await agent.decline(matter.id, { kind: 'busy', reason: d.reason });
      else await agent.reply(matter.id, d.answer);
      log(`${title}（${matter.id}）：${d.note}。返事をしました。`);
    } catch (e) {
      log(`${title}（${matter.id}）：自動では返事ができませんでした。店の人が答えてください。（${e?.message?.split('\n').slice(-1)[0] ?? e}）`);
    }
  },
  { intervalMs: (config.intervalSeconds ?? 30) * 1000, signal: stop.signal, onError: (e) => log(`エラー：${e?.message ?? e}`) }
);
await agent.close();
log('止めました。');
