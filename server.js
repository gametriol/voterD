// Opinion 404: group decisions that actually end. Zero dependencies, Node 18+.
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const PORT = process.env.PORT || 3000;
const DATA = process.env.DATA_DIR || path.join(__dirname, 'data');
const PUB = path.join(__dirname, 'public');
fs.mkdirSync(DATA, { recursive: true });
const DBF = path.join(DATA, 'rooms.json');
let rooms = {};
try { rooms = JSON.parse(fs.readFileSync(DBF, 'utf8')); } catch (e) {}
let timer;
const save = () => { clearTimeout(timer); timer = setTimeout(() => fs.writeFile(DBF + '.tmp', JSON.stringify(rooms), e => { if (!e) fs.rename(DBF + '.tmp', DBF, () => {}); }), 300); };
const txt = (s, n) => String(s == null ? '' : s).replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, n);

// Scoring: each person rates every option 0-3 and has ONE veto. Vetoed options are out
// (unless everything is vetoed). Highest total wins. Ties are broken by a fixed dice roll per room.
function view(r) {
  const names = Object.keys(r.votes), n = r.options.length;
  const totals = r.options.map((_, i) => names.reduce((a, k) => a + (r.votes[k].scores[i] || 0), 0));
  const vetoes = r.options.map((_, i) => names.filter(k => r.votes[k].veto === i).length);
  let pool = [...Array(n).keys()].filter(i => !vetoes[i]);
  const relaxed = !pool.length;
  if (relaxed) pool = [...Array(n).keys()];
  const best = Math.max(...pool.map(i => totals[i]));
  const tied = pool.filter(i => totals[i] === best);
  return {
    id: r.id, question: r.question, options: r.options, people: r.people, totals, vetoes, relaxed,
    voters: names, missing: Math.max(0, r.people - names.length), done: names.length >= r.people,
    winner: names.length ? tied[parseInt(r.id, 16) % tied.length] : null, tie: names.length > 0 && tied.length > 1
  };
}

const hits = new Map();
const limited = (ip, max) => { const now = Date.now(), a = (hits.get(ip) || []).filter(t => now - t < 60000); a.push(now); hits.set(ip, a); return a.length > max; };
setInterval(() => hits.clear(), 600000).unref();
const send = (res, c, o) => { res.writeHead(c, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(o)); };
const body = req => new Promise((ok, no) => { let s = ''; req.on('data', c => { s += c; if (s.length > 10000) { no(new Error('big')); req.destroy(); } }); req.on('end', () => { try { ok(JSON.parse(s || '{}')); } catch (e) { no(new Error('json')); } }); });
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png' };

http.createServer(async (req, res) => {
  const ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
  const url = new URL(req.url, 'http://x'), p = url.pathname;
  try {
    if (p === '/api/rooms' && req.method === 'POST') {
      if (limited(ip + 'c', 8)) return send(res, 429, { error: 'Too many rooms. Breathe, then retry.' });
      const b = await body(req);
      const options = [...new Set((Array.isArray(b.options) ? b.options : []).map(o => txt(o, 40)).filter(Boolean))].slice(0, 8);
      const question = txt(b.question, 80), people = Math.min(50, Math.max(2, parseInt(b.people) || 2));
      if (!question) return send(res, 400, { error: 'Type the question first.' });
      if (options.length < 2) return send(res, 400, { error: 'Give at least 2 different options.' });
      if (Object.keys(rooms).length > 5000) { const old = Object.values(rooms).sort((a, c) => a.ts - c.ts)[0]; delete rooms[old.id]; }
      let id; do { id = crypto.randomBytes(3).toString('hex'); } while (rooms[id]);
      rooms[id] = { id, question, options, people, votes: {}, ts: Date.now() };
      save();
      return send(res, 200, { id });
    }
    const m = p.match(/^\/api\/rooms\/([a-f0-9]{6})(\/vote)?$/);
    if (m) {
      const r = rooms[m[1]];
      if (!r) return send(res, 404, { error: 'No such room.' });
      if (!m[2] && req.method === 'GET') return send(res, 200, view(r));
      if (m[2] && req.method === 'POST') {
        if (limited(ip + 'v', 30)) return send(res, 429, { error: 'Too many votes. Breathe.' });
        const b = await body(req), name = txt(b.name, 20), n = r.options.length;
        if (!name) return send(res, 400, { error: 'Type your name first.' });
        const scores = Array.isArray(b.scores) && b.scores.length === n ? b.scores.map(x => Math.min(3, Math.max(0, parseInt(x) || 0))) : null;
        if (!scores) return send(res, 400, { error: 'Rate every option.' });
        const veto = Number.isInteger(b.veto) && b.veto >= 0 && b.veto < n ? b.veto : null;
        const key = name.toLowerCase(), known = Object.keys(r.votes).find(k => k.toLowerCase() === key);
        if (!known && Object.keys(r.votes).length >= 50) return send(res, 400, { error: 'Room is full.' });
        r.votes[known || name] = { scores, veto };
        save();
        return send(res, 200, view(r));
      }
    }
    if (p.startsWith('/api/')) return send(res, 404, { error: 'No such endpoint.' });
    let f = path.normalize(path.join(PUB, p === '/' || p.startsWith('/r/') ? 'index.html' : decodeURIComponent(p))), code = 200;
    if (!f.startsWith(PUB) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { f = path.join(PUB, 'index.html'); code = 404; }
    res.writeHead(code, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' });
    fs.createReadStream(f).pipe(res);
  } catch (e) { send(res, 500, { error: e.message === 'big' ? 'Too big.' : 'Something broke on our side.' }); }
}).listen(PORT, '0.0.0.0', () => console.log('Opinion 404 on ' + PORT));
