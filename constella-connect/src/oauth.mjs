// OAuth（ログインして「許可する」を押す方式）で、Constella につなぐ。
// MCP の公式 SDK（@modelcontextprotocol/client）の OAuthClientProvider を、ファイルに保存する形で作る。
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';

export const CLIENT_NAME = 'constella-connect';

export class FileOAuthProvider {
  /**
   * @param {import('./store.mjs').FileStore} store
   * @param {{ redirectUrl?: string, onAuthorizationUrl?: (url: URL) => void }} [opts]
   */
  constructor(store, opts = {}) {
    this.store = store;
    this._redirectUrl = opts.redirectUrl ?? store.get('redirectUrl');
    this.onAuthorizationUrl = opts.onAuthorizationUrl;
    this.authorizationUrl = undefined;
  }
  get redirectUrl() {
    return this._redirectUrl;
  }
  get clientMetadata() {
    return {
      client_name: CLIENT_NAME,
      redirect_uris: this._redirectUrl ? [this._redirectUrl] : [],
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none'
    };
  }
  state() {
    const s = randomUUID();
    this.store.set('oauthState', s);
    return s;
  }
  clientInformation() {
    return this.store.get('clientInformation');
  }
  saveClientInformation(info) {
    this.store.set('clientInformation', info);
  }
  tokens() {
    return this.store.get('tokens');
  }
  saveTokens(tokens) {
    this.store.set('tokens', tokens);
  }
  redirectToAuthorization(url) {
    this.authorizationUrl = url;
    this.onAuthorizationUrl?.(url);
  }
  saveCodeVerifier(v) {
    this.store.set('codeVerifier', v);
  }
  codeVerifier() {
    const v = this.store.get('codeVerifier');
    if (!v) throw new Error('ログインの途中の情報がありません。もう一度 login からやり直してください。');
    return v;
  }
  saveDiscoveryState(s) {
    this.store.set('discoveryState', s);
  }
  discoveryState() {
    return this.store.get('discoveryState');
  }
  invalidateCredentials(scope) {
    if (scope === 'all' || scope === 'client') this.store.set('clientInformation', undefined);
    if (scope === 'all' || scope === 'tokens') this.store.set('tokens', undefined);
    if (scope === 'all' || scope === 'verifier') this.store.set('codeVerifier', undefined);
    if (scope === 'all' || scope === 'discovery') this.store.set('discoveryState', undefined);
  }
}

/**
 * 自分のパソコンの中だけで受ける戻り先（http://127.0.0.1:<port>/callback）を開き、
 * ブラウザで「許可する」を押したあとの戻りを1回だけ待つ。
 */
export function waitForCallback(port, { timeoutMs = 10 * 60 * 1000 } = {}) {
  let server;
  const ready = new Promise((resolveReady, rejectReady) => {
    server = createServer();
    server.once('error', rejectReady);
    server.listen(port, '127.0.0.1', () => resolveReady(server.address().port));
  });
  const result = new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      server.close();
      reject(new Error('10分のあいだに許可されませんでした。もう一度 login からやり直してください。'));
    }, timeoutMs);
    server.on('request', (req, res) => {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      if (url.pathname !== '/callback') {
        res.writeHead(404).end();
        return;
      }
      const ok = url.searchParams.has('code');
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(
        ok
          ? '<p>Constella への接続を許可しました。この画面を閉じて、元の画面にもどってください。</p>'
          : '<p>許可されませんでした。この画面を閉じてください。</p>'
      );
      clearTimeout(timer);
      server.close();
      resolve(url.searchParams);
    });
  });
  return { ready, result, close: () => server?.close() };
}

/** できればブラウザを開く。開けなくても、URL は画面に出しているので止めない。 */
export function tryOpenBrowser(url) {
  if (process.env.CONSTELLA_NO_BROWSER) return;
  const cmd = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'cmd' : 'xdg-open';
  const args = process.platform === 'win32' ? ['/c', 'start', '', url] : [url];
  try {
    const child = spawn(cmd, args, { stdio: 'ignore', detached: true });
    child.on('error', () => {});
    child.unref();
  } catch {
    // 開けなかったら何もしない。
  }
}
