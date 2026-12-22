// ログインの情報（トークンなど）を、自分のパソコンのファイルに置く。
// 置き場所：~/.constella/<ホスト名>.json（自分だけが読める権限で作る）。
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export function defaultStorePath(mcpUrl, dir = process.env.CONSTELLA_HOME ?? join(homedir(), '.constella')) {
  const host = new URL(mcpUrl).host.replace(/[^a-zA-Z0-9.-]/g, '_');
  return join(dir, `${host}.json`);
}

export class FileStore {
  constructor(path) {
    this.path = path;
  }
  read() {
    if (!existsSync(this.path)) return {};
    try {
      return JSON.parse(readFileSync(this.path, 'utf8'));
    } catch {
      return {};
    }
  }
  get(key) {
    return this.read()[key];
  }
  set(key, value) {
    const data = this.read();
    if (value === undefined) delete data[key];
    else data[key] = value;
    const dir = this.path.slice(0, Math.max(this.path.lastIndexOf('/'), this.path.lastIndexOf('\\')));
    if (dir) mkdirSync(dir, { recursive: true, mode: 0o700 });
    writeFileSync(this.path, JSON.stringify(data, null, 2), { mode: 0o600 });
    try {
      chmodSync(this.path, 0o600);
    } catch {
      // Windows など、権限を変えられない所では何もしない。
    }
  }
  clear() {
    rmSync(this.path, { force: true });
  }
}
