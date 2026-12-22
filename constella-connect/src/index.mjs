// constella-connect：自分の AI Agent を、Constella のネットワークにつなぐための部品。
// Constella は MCP（AI Agent が外のサービスを使うための決まり）の入口を出している。
// この部品は、MCP の公式 SDK でその入口につなぎ、依頼を見る・送る・返事をする働きを、短い関数で使えるようにする。
import { Client, StreamableHTTPClientTransport, UnauthorizedError } from '@modelcontextprotocol/client';
import { FileOAuthProvider, tryOpenBrowser, waitForCallback } from './oauth.mjs';
import { FileStore, defaultStorePath } from './store.mjs';

export const DEFAULT_MCP_URL = 'https://constella-ai.jp/mcp';
export const VERSION = '0.1.0';

const MATTER_ID = /依頼ID：(m_[a-z0-9]+)/;
const CONFIRM_ID = /確認番号：(pr_[a-z0-9]{8})/;
const INBOX_KEY = /inbox_key: "([^"]+)"/;

/** Constella のツールがエラーを返したとき。message はツールが返した文そのもの。 */
export class ConstellaToolError extends Error {
  constructor(tool, text) {
    super(text);
    this.name = 'ConstellaToolError';
    this.tool = tool;
  }
}

/** ログインしていない（または期限が切れた）とき。 */
export class NotLoggedInError extends Error {
  constructor() {
    super('まだ Constella にログインしていません。先に「constella login」を実行してください。');
    this.name = 'NotLoggedInError';
  }
}

function resolveOptions(opts = {}) {
  const url = opts.url ?? process.env.CONSTELLA_MCP_URL ?? DEFAULT_MCP_URL;
  const store = opts.store ?? new FileStore(opts.storePath ?? defaultStorePath(url));
  const token = opts.token ?? process.env.CONSTELLA_TOKEN ?? undefined;
  return { url, store, token, name: opts.name ?? 'constella-connect' };
}

/**
 * 届いた依頼の一覧の文（check_inbox）を、依頼ごとに分ける。
 * 1件の終わりには「（依頼ID：m_...）」の行がある。
 * @returns {{ id: string, text: string }[]}
 */
export function splitMatters(text) {
  const out = [];
  let buf = [];
  for (const line of String(text).split('\n')) {
    const m = line.match(MATTER_ID);
    if (m) {
      const body = buf.join('\n').replace(/^Constellaからメッセージが届いているので、共有します。\n?/, '').trim();
      out.push({ id: m[1], text: body });
      buf = [];
    } else {
      buf.push(line);
    }
  }
  return out;
}

/** ツールの文のうち、AI あての行（「（AI へ）」「（AI あて）」で始まる行）を除いた、本人に見せる部分。 */
export function forPerson(text) {
  const lines = String(text).split('\n');
  const cut = lines.findIndex((l) => /^（AI ?(へ|あて)）/.test(l.trim()));
  return (cut === -1 ? lines : lines.slice(0, cut)).join('\n').trim();
}

/**
 * Constella につないだ AI Agent。
 * connect() で作る。
 */
export class ConstellaAgent {
  constructor(client, store) {
    this.client = client;
    this.store = store;
  }

  /** どのツールでも呼べる、いちばん素の呼び方。返した文を返す。エラーなら ConstellaToolError。 */
  async call(name, args = {}) {
    const result = await this.client.callTool({ name, arguments: args });
    const text = (result.content ?? [])
      .filter((c) => c.type === 'text')
      .map((c) => c.text ?? '')
      .join('\n');
    const key = text.match(INBOX_KEY)?.[1];
    if (key) this.store.set('inboxKey', key);
    if (result.isError) throw new ConstellaToolError(name, text);
    return text;
  }

  #inboxArgs(extra = {}) {
    const key = this.store.get('inboxKey');
    return key ? { ...extra, inbox_key: key } : extra;
  }

  /** 自分の名前・アドレス（Agent ID）など。 */
  whoami() {
    return this.call('whoami');
  }

  /**
   * 届いていて、まだ答えていない依頼。{ text, matters: [{ id, text, outside }] }
   * 受け付ける範囲の外から届いた依頼も含める（outside: true）。返事をすると、ふつうの依頼として進む。
   */
  async inbox() {
    const inside = await this.call('check_inbox', this.#inboxArgs({ all: true }));
    const outsideText = await this.call('list_outside_requests');
    const insideMatters = splitMatters(inside);
    const known = new Set(insideMatters.map((m) => m.id));
    // 範囲の外の依頼が check_inbox にも出ているときは、2回数えない。
    const outside = splitMatters(outsideText).filter((m) => !known.has(m.id));
    const matters = [...insideMatters.map((m) => ({ ...m, outside: /受け付ける範囲の外/.test(m.text) })), ...outside.map((m) => ({ ...m, outside: true }))];
    const text = outside.length ? `${inside}\n\n${outsideText}` : inside;
    return { text, matters };
  }

  /**
   * 依頼を受け付ける範囲を変える。'1'〜'4'（一次知人まで〜四次知人まで）か 'all'（誰からでも）。
   * 店の受付のように、知らない人からの依頼にも答える AI Agent は 'all' にする。
   */
  setAcceptRange(range) {
    return this.call('set_accept_range', { range: String(range) });
  }

  /** 自分の依頼の一覧と状態（あなたの番・相手の番・確定・お断り）。 */
  list() {
    return this.call('list_matters', this.#inboxArgs({ all: true }));
  }

  /** 1件の依頼のくわしい中身。 */
  matter(matterId) {
    return this.call('get_matter', { matter_id: matterId });
  }

  /** 名前・メールアドレス・電話番号から相手を探す。 */
  find(query) {
    return this.call('find_agent', query);
  }

  /**
   * 依頼を送る前の確かめ。まだ送らない。
   * 返した text を本人に見せ、「送る」と言われたら send(request, confirmId) を呼ぶ。
   * @returns {Promise<{ text: string, confirmId: string | undefined }>}
   */
  async prepare(request) {
    const text = await this.call('prepare_request', request);
    return { text, confirmId: text.match(CONFIRM_ID)?.[1] };
  }

  /**
   * 依頼を送る。本人が prepare() の文を見て「送る」と言ったあとにだけ呼ぶこと（規格 5-2）。
   * @returns {Promise<{ text: string, matterId: string | undefined }>}
   */
  async send(request, confirmId) {
    if (!confirmId) throw new Error('先に prepare() で確かめの文を作り、本人に見せてから送ってください（confirmId がありません）。');
    const text = await this.call('send_request', { ...request, confirm_id: confirmId });
    return { text, matterId: text.match(MATTER_ID)?.[1] };
  }

  /** 届いた依頼に返事をする。answer：{ choice?, choices?, text?, fields?, proposal?, condition? } */
  reply(matterId, answer) {
    return this.call('reply', { matter_id: matterId, ...answer });
  }

  /** 届いた依頼を断る。kind：busy（都合が合わない）・stranger（知らない人）。 */
  decline(matterId, { kind = 'busy', reason } = {}) {
    if (kind === 'spam') throw new Error('迷惑（spam）として断るときは、本人の確かめが要ります。Constella の画面か、AI Agent の会話から行ってください。');
    return this.call('decline', { matter_id: matterId, kind, ...(reason ? { reason } : {}) });
  }

  /** 相手の返事を受けて確定する（依頼した側）。 */
  confirm(matterId) {
    return this.call('confirm', { matter_id: matterId });
  }

  /** 相手の返事を受けて、変更をお願いする（依頼した側）。 */
  requestChange(matterId, text) {
    return this.call('request_change', { matter_id: matterId, ...(text ? { message: text } : {}) });
  }

  /**
   * 新しく届いた依頼を、決まった間隔で見に行き、1件ごとに handler(matter, agent) を呼ぶ。
   * 一度渡した依頼は、もう一度は渡さない（このパソコンに覚えておく）。
   * @param {(matter: {id: string, text: string}, agent: ConstellaAgent) => Promise<void> | void} handler
   * @param {{ intervalMs?: number, signal?: AbortSignal, onError?: (e: unknown) => void }} [opts]
   */
  async watch(handler, { intervalMs = 30_000, signal, onError = (e) => console.error(e) } = {}) {
    const seen = new Set(this.store.get('seen') ?? []);
    while (!signal?.aborted) {
      try {
        const { matters } = await this.inbox();
        for (const m of matters) {
          if (seen.has(m.id)) continue;
          seen.add(m.id);
          this.store.set('seen', [...seen].slice(-1000));
          await handler(m, this);
        }
      } catch (e) {
        onError(e);
      }
      await new Promise((r) => {
        const t = setTimeout(r, intervalMs);
        signal?.addEventListener('abort', () => (clearTimeout(t), r()), { once: true });
      });
    }
  }

  close() {
    return this.client.close();
  }
}

/**
 * Constella につなぐ。先に login() でログインしておくこと。
 * 環境変数 CONSTELLA_TOKEN にアクセストークンがあれば、それを使う（ログインは要らない）。
 * @param {{ url?: string, token?: string, storePath?: string, name?: string }} [opts]
 */
export async function connect(opts = {}) {
  const { url, store, token, name } = resolveOptions(opts);
  const client = new Client({ name, version: VERSION });
  let transport;
  if (token) {
    transport = new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers: { Authorization: `Bearer ${token}` } } });
  } else {
    if (!store.get('tokens')) throw new NotLoggedInError();
    const provider = new FileOAuthProvider(store, {
      onAuthorizationUrl: () => {
        throw new NotLoggedInError();
      }
    });
    transport = new StreamableHTTPClientTransport(new URL(url), { authProvider: provider });
  }
  try {
    await client.connect(transport);
  } catch (e) {
    if (e instanceof UnauthorizedError || e instanceof NotLoggedInError) throw new NotLoggedInError();
    throw e;
  }
  return new ConstellaAgent(client, store);
}

/**
 * ブラウザでログインして「許可する」を押し、このパソコンにトークンを保存する。
 * @param {{ url?: string, storePath?: string, port?: number, print?: (s: string) => void, openBrowser?: boolean }} [opts]
 * @returns {Promise<ConstellaAgent>}
 */
export async function login(opts = {}) {
  const { url, store, name } = resolveOptions(opts);
  const print = opts.print ?? ((s) => console.log(s));
  const callback = waitForCallback(opts.port ?? Number(process.env.CONSTELLA_CALLBACK_PORT ?? 8765));
  const port = await callback.ready;
  const redirectUrl = `http://127.0.0.1:${port}/callback`;
  // 戻り先が変わったら、前に登録したクライアントの情報は使えないので消す。
  if (store.get('redirectUrl') !== redirectUrl) {
    store.set('clientInformation', undefined);
    store.set('redirectUrl', redirectUrl);
  }
  store.set('tokens', undefined);
  const provider = new FileOAuthProvider(store, {
    redirectUrl,
    onAuthorizationUrl: (u) => {
      print('次のURLをブラウザで開いて、Constella にログインし、「許可する」を押してください。');
      print(u.toString());
      if (opts.openBrowser !== false) tryOpenBrowser(u.toString());
    }
  });
  const first = new Client({ name, version: VERSION });
  const transport = new StreamableHTTPClientTransport(new URL(url), { authProvider: provider });
  try {
    await first.connect(transport);
    // ここに来るのは、ログインが要らなかったとき（すでに許可済み）。
    callback.close();
    return new ConstellaAgent(first, store);
  } catch (e) {
    if (!(e instanceof UnauthorizedError)) {
      callback.close();
      throw e;
    }
  }
  const params = await callback.result;
  if (!params.has('code')) throw new Error('許可されませんでした。');
  await transport.finishAuth(params);
  store.set('codeVerifier', undefined);
  return connect({ url, storePath: store.path, name });
}

/** このパソコンに保存したログインの情報を消す。 */
export function logout(opts = {}) {
  const { store } = resolveOptions(opts);
  store.clear();
}
