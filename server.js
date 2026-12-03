// ラッキールーレット：ローカル専用サーバー（サイト表示＋管理画面）
// 起動: node server.js  →  http://localhost:8842/admin/
const http = require('http');
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

const ROOT = __dirname;
const PORT = Number(process.env.PORT) || 8842;
const CONFIG_FILE = path.join(ROOT, 'config.js');
const PREFIX = 'window.ROULETTE_CONFIG = ';
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };

function readConfig() {
  const raw = fs.readFileSync(CONFIG_FILE, 'utf8').trim();
  return JSON.parse(raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1));
}

function writeConfig(cfg) {
  const prizes = cfg.prizes.map(p => '    ' + JSON.stringify(p)).join(',\n');
  const body = `{\n  "shopName": ${JSON.stringify(cfg.shopName)},\n  "oncePerDay": ${cfg.oncePerDay},\n  "validDays": ${cfg.validDays},\n  "prizes": [\n${prizes}\n  ]\n}`;
  fs.writeFileSync(CONFIG_FILE, `${PREFIX}${body};\n`);
}

// 入力チェック。問題があれば日本語のメッセージで Error を投げる
function normalize(input) {
  const str = (v, max) => String(v == null ? '' : v).replace(/[\u0000-\u001f]/g, '').trim().slice(0, max);
  if (!input || !Array.isArray(input.prizes)) throw new Error('データの形式が正しくありません。');
  const shopName = str(input.shopName, 40);
  if (!shopName) throw new Error('店名を入力してください。');
  const validDays = Math.floor(Number(input.validDays));
  if (!(validDays >= 1 && validDays <= 365)) throw new Error('有効日数は 1〜365 の数字で入力してください。');
  if (input.prizes.length < 2 || input.prizes.length > 8) throw new Error('賞は 2〜8 個にしてください。');

  const used = new Set();
  const prizes = input.prizes.map((p, i) => {
    const row = `${i + 1}行目`;
    const name = str(p.name, 8), benefit = str(p.benefit, 20);
    if (!name) throw new Error(`${row}：賞の名前を入力してください。`);
    if (!benefit) throw new Error(`${row}：特典の内容を入力してください。`);
    const weight = Number(p.weight);
    if (!(weight >= 0 && weight <= 100000)) throw new Error(`${row}：当たりやすさは 0 以上の数字で入力してください。`);
    const slots = Math.floor(Number(p.slots));
    if (!(slots >= 1 && slots <= 6)) throw new Error(`${row}：マスの数は 1〜6 で入力してください。`);
    let id = /^[A-Za-z0-9_-]{1,20}$/.test(p.id || '') ? p.id : '';
    while (!id || used.has(id)) id = 'p' + Math.random().toString(36).slice(2, 8);
    used.add(id);
    return { id, name, benefit, weight, slots };
  });
  if (!(prizes.reduce((t, p) => t + p.weight, 0) > 0)) throw new Error('当たりやすさがすべて 0 です。どれか 1 つは 1 以上にしてください。');
  const totalSlots = prizes.reduce((t, p) => t + p.slots, 0);
  if (totalSlots < 4 || totalSlots > 12) throw new Error(`マスの数の合計は 4〜12 にしてください（いま ${totalSlots}）。`);
  return { shopName, oncePerDay: !!input.oncePerDay, validDays, prizes };
}

const git = (...args) => new Promise(resolve => {
  execFile('git', args, { cwd: ROOT, timeout: 60000 }, (err, stdout, stderr) =>
    resolve({ ok: !err, out: `${stdout}${stderr}`.trim() }));
});

async function publish() {
  await git('add', 'config.js');
  const staged = await git('diff', '--cached', '--quiet');   // 差分があると ok=false
  if (!staged.ok) {
    const c = await git('commit', '-m', '管理画面から設定を更新');
    if (!c.ok) return { ok: false, message: '保存内容の記録に失敗しました。', detail: c.out };
  }
  const ahead = await git('rev-list', '--count', '@{u}..HEAD');
  if (ahead.ok && ahead.out === '0') return { ok: true, message: '公開中の内容と同じです。変更はありませんでした。' };
  const p = await git('push');
  if (!p.ok) return { ok: false, message: 'GitHub への送信に失敗しました。ネット接続を確認して、もう一度お試しください。', detail: p.out };
  return { ok: true, message: '公開しました。1〜2分ほどで公開ページに反映されます。' };
}

function send(res, code, data, type = 'application/json; charset=utf-8') {
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(typeof data === 'string' || Buffer.isBuffer(data) ? data : JSON.stringify(data));
}

const sameOrigin = req => {
  const o = req.headers.origin;
  return !o || /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(o);
};

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (url.pathname === '/api/config' && req.method === 'GET') return send(res, 200, readConfig());
    if (url.pathname.startsWith('/api/') && req.method === 'POST') {
      if (!sameOrigin(req)) return send(res, 403, { ok: false, message: 'この操作は許可されていません。' });
      let body = '';
      for await (const chunk of req) { body += chunk; if (body.length > 1e5) return send(res, 413, { ok: false, message: 'データが大きすぎます。' }); }
      if (url.pathname === '/api/config') {
        let cfg;
        try { cfg = normalize(JSON.parse(body || '{}')); }
        catch (e) { return send(res, 400, { ok: false, message: e.message }); }
        writeConfig(cfg);
        return send(res, 200, { ok: true, message: '保存しました。', config: cfg });
      }
      if (url.pathname === '/api/publish') return send(res, 200, await publish());
    }
    if (url.pathname.startsWith('/api/')) return send(res, 404, { ok: false, message: 'not found' });

    // 静的ファイル
    let rel = decodeURIComponent(url.pathname);
    if (rel.endsWith('/')) rel += 'index.html';
    const file = path.join(ROOT, rel);
    if (!file.startsWith(ROOT + path.sep) || rel.split('/').some(s => s.startsWith('.'))) return send(res, 403, 'forbidden', 'text/plain');
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) return send(res, 404, 'not found', 'text/plain');
    send(res, 200, fs.readFileSync(file), TYPES[path.extname(file)] || 'application/octet-stream');
  } catch (e) {
    send(res, 500, { ok: false, message: 'エラーが発生しました：' + e.message });
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`ルーレット   http://localhost:${PORT}/`);
  console.log(`管理画面     http://localhost:${PORT}/admin/`);
});
