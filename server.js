import http from 'http';
import fs from 'fs';
import crypto from 'crypto';
import { WebSocketServer } from 'ws';
const here = f => new URL(f, import.meta.url);
const server = http.createServer((q, r) => {
  if (!['/', '/index.html'].includes(q.url.split('?')[0])) return r.writeHead(404).end();
  r.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(fs.readFileSync(here('index.html')));
});
const port = process.env.PORT || 3000;
server.listen(port, () => console.log('http://localhost:' + port));
let db = {};
try { db = JSON.parse(fs.readFileSync(here('save.json'))); } catch {}
const save = () => fs.writeFileSync(here('save.json'), JSON.stringify(db));
const wss = new WebSocketServer({ server, maxPayload: 2048 });
const all = () => [...wss.clients].filter(c => c.p);
const send = (c, m) => c.readyState === 1 && c.send(JSON.stringify(m));
let nextId = 1;
wss.on('connection', ws => {
  ws.on('error', () => {});
  ws.on('message', raw => {
    let m; try { m = JSON.parse(raw); } catch { return; }
    if (!m) return;
    if (m.t === 'join' && !ws.p) {
      let token = typeof m.token === 'string' ? m.token : '';
      if (!Object.hasOwn(db, token)) { token = crypto.randomUUID(); db[token] = { coins: 500 }; save(); }
      let room = (typeof m.room === 'string' && m.room || 'PUBLIC').toUpperCase().slice(0, 6);
      if (room === 'NEW') room = Array.from({ length: 5 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ'[crypto.randomInt(24)]).join('');
      if (all().filter(c => c.p.room === room).length >= 16) return send(ws, { t: 'full' });
      ws.p = { id: nextId++, token, room, s: null, moved: 0, active: 0 };
      send(ws, { t: 'welcome', id: ws.p.id, token, room, coins: db[token].coins });
    } else if (m.t === 'state' && ws.p && Array.isArray(m.s) && m.s.length === 6 && m.s.every(Number.isFinite)) {
      const o = ws.p.s;
      if (!o || Math.hypot(o[0] - m.s[0], o[2] - m.s[2]) > 0.2) ws.p.moved = Date.now();
      ws.p.s = m.s;
    } else if (m.t === 'repair' && ws.p) {
      db[ws.p.token].coins = Math.max(0, db[ws.p.token].coins - 50); save();
      send(ws, { t: 'repaired', coins: db[ws.p.token].coins });
    }
  });
});
setInterval(() => {
  const cs = all();
  for (const c of cs) send(c, { t: 'snap', n: cs.filter(o => o.p.room === c.p.room).length,
    players: cs.filter(o => o !== c && o.p.room === c.p.room && o.p.s).map(o => [o.p.id, ...o.p.s]) });
}, 50);
setInterval(() => {
  for (const c of all()) {
    if (Date.now() - c.p.moved > 120000 || ++c.p.active < 60) continue;
    c.p.active = 0; db[c.p.token].coins += 10; save();
    send(c, { t: 'coins', coins: db[c.p.token].coins });
  }
}, 1000);
