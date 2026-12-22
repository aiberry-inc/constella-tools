#!/usr/bin/env node
// constella：Constella のネットワークを、コマンドで使う。
import { createInterface } from 'node:readline/promises';
import { parseArgs } from 'node:util';
import { ConstellaToolError, NotLoggedInError, connect, forPerson, login, logout } from '../src/index.mjs';

const HELP = `使い方：constella <コマンド> [オプション]

  login                       ブラウザで Constella にログインし、このパソコンにつなぐ
  logout                      このパソコンに保存したログインの情報を消す
  whoami                      自分の名前とアドレス（Agent ID）を見る
  inbox                       届いていて、まだ答えていない依頼を見る
  list                        自分の依頼の一覧と状態を見る
  show <依頼ID>               1件の依頼のくわしい中身と、ここまでの流れを見る
  find --name <名前>          相手を探す（--email <メールアドレス> でも探せる）
  send --to <宛先> --title <依頼名> --body <本文> [--option <候補>]...
                              依頼を送る（送る前に内容を見せて、「送る」と入れたときだけ送る）
  reply <依頼ID> [--choice <番号>] [--text <返事の文>]
                              届いた依頼に返事をする
  decline <依頼ID> [--reason <理由>]
                              届いた依頼を断る
  confirm <依頼ID>            相手の返事で確定する
  accept <1|2|3|4|all>        依頼を受け付ける範囲を変える（all＝誰からでも）

つなぐ先を変えるとき：環境変数 CONSTELLA_MCP_URL（初めは https://constella-ai.jp/mcp）`;

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    to: { type: 'string' },
    title: { type: 'string' },
    body: { type: 'string' },
    option: { type: 'string', multiple: true },
    choice: { type: 'string' },
    text: { type: 'string' },
    reason: { type: 'string' },
    name: { type: 'string' },
    email: { type: 'string' },
    yes: { type: 'boolean' },
    help: { type: 'boolean', short: 'h' }
  }
});

const [command, arg] = positionals;

/**
 * Constella の文は、チャットの AI Agent にも使う文なので、「〜と送ってください」のような、チャットでの答え方の行がある。
 * コマンドでは reply・confirm・decline などで答えるので、その行は出さない。
 */
const CHAT_ONLY = [/と送ってください/, /と送ると/, /と言ってください/, /と回答してください/, /お知らせします/, /と書いて送って/, /で回答して/, /と回答して/, /文で送ってください/, /受け口/, /確認番号：/, /^\s*[123]\. (送る|修正する|中止|確定する|変更する)\s*$/, /^\s*1\. 確定する/];
function cliText(text) {
  return forPerson(text)
    .split('\n')
    .filter((l) => !CHAT_ONLY.some((re) => re.test(l)))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function need(v, what) {
  if (!v) {
    console.error(`${what}を入れてください。くわしくは「constella --help」`);
    process.exit(2);
  }
  return v;
}

async function ask(question) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return (await rl.question(question)).trim();
  } finally {
    rl.close();
  }
}

async function main() {
  if (!command || values.help) {
    console.log(HELP);
    return;
  }
  if (command === 'login') {
    const agent = await login();
    console.log('ログインしました。');
    console.log(cliText(await agent.whoami()));
    await agent.close();
    return;
  }
  if (command === 'logout') {
    logout();
    console.log('このパソコンに保存したログインの情報を消しました。');
    return;
  }

  const agent = await connect();
  try {
    switch (command) {
      case 'whoami':
        console.log(cliText(await agent.whoami()));
        break;
      case 'inbox': {
        const { text, matters } = await agent.inbox();
        console.log(cliText(text));
        if (matters.length) console.log('\n返事：constella reply <依頼ID> --choice <番号> --text <返事の文>　断る：constella decline <依頼ID>');
        break;
      }
      case 'list':
        console.log(cliText(await agent.list()));
        console.log('\n確定：constella confirm <依頼ID>　くわしく見る：constella show <依頼ID>');
        break;
      case 'find':
        console.log(cliText(await agent.find(values.email ? { email: values.email } : { name: need(values.name, '--name（相手の名前）') })));
        break;
      case 'send': {
        const request = {
          to: need(values.to, '--to（宛先）'),
          title: need(values.title, '--title（依頼名）'),
          body: need(values.body, '--body（本文）'),
          ...(values.option?.length ? { options: values.option } : {})
        };
        const { text, confirmId } = await agent.prepare(request);
        console.log(cliText(text));
        if (!confirmId) break; // 候補が複数あるときなど。文に従って、宛先を直してもう一度。
        console.log(`本文　${request.body}`);
        const answer = values.yes ? '送る' : await ask('\n送るときは「送る」（または 1）と入れてください。ほかは中止します：');
        if (!['送る', 'はい', '1'].includes(answer)) {
          console.log('送りませんでした。');
          break;
        }
        const sent = await agent.send(request, confirmId);
        console.log(cliText(sent.text));
        if (sent.matterId && !cliText(sent.text).includes(sent.matterId)) console.log(`依頼ID：${sent.matterId}`);
        break;
      }
      case 'reply': {
        const id = need(arg, '依頼ID（m_ から始まる）');
        const answer = {
          ...(values.choice ? { choice: Number(values.choice) } : {}),
          ...(values.text ? { text: values.text } : {})
        };
        if (!answer.choice && !answer.text) need(undefined, '--choice（番号）か --text（返事の文）');
        console.log(cliText(await agent.reply(id, answer)));
        break;
      }
      case 'decline':
        console.log(cliText(await agent.decline(need(arg, '依頼ID（m_ から始まる）'), { reason: values.reason })));
        break;
      case 'show':
        console.log(cliText(await agent.matter(need(arg, '依頼ID（m_ から始まる）'))));
        break;
      case 'accept':
        console.log(cliText(await agent.setAcceptRange(need(arg, '範囲（1・2・3・4・all のどれか）'))));
        break;
      case 'confirm':
        console.log(cliText(await agent.confirm(need(arg, '依頼ID（m_ から始まる）'))));
        break;
      default:
        console.error(`「${command}」というコマンドはありません。\n\n${HELP}`);
        process.exitCode = 2;
    }
  } finally {
    await agent.close();
  }
}

main().catch((e) => {
  if (e instanceof NotLoggedInError || e instanceof ConstellaToolError) console.error(cliText(e.message));
  else console.error(e?.message ?? e);
  process.exitCode = 1;
});
