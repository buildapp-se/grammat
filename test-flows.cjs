// node test-flows.cjs (jsdom som i test-ui.cjs, riktig worker mot SQLite, inget nätverk)
// Flöden som tidigare tappade data eller gjorde något användaren inte bett om. Varje fall är fristående.
const { JSDOM, VirtualConsole } = require('./backups/test-deps/node_modules/jsdom');
const { createTestDb } = require('./test-d1.cjs');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const tick = (ms = 15) => new Promise(resolve => setTimeout(resolve, ms));
async function until(check, label) {
  for (let i = 0; i < 200; i++) { if (await check()) return; await tick(); }
  throw new Error('Timed out: ' + label);
}
const html = fs.readFileSync('index.html', 'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '');
const recipe = (id, title, extra = {}) => ({ id, title, portions: 2, course: 'huvudratt', ingredients: [{ name: 'pasta', amount: 200, unit: 'g', cat: 'skafferi' }], steps: ['Koka.'], ...extra });
const blob = recipes => ({ recipes, selections: [], extras: [], checked: [], struck: {} });

async function setup() {
  const { default: worker } = await import('./worker/worker.js');
  const { db, sqlite } = createTestDb();
  const windows = [];
  const call = async (id, path, method = 'GET', body) => (await worker.fetch(new Request('https://test.invalid' + path, {
    method, headers: { Authorization: 'Bearer tok-' + id }, ...(body ? { body: JSON.stringify(body) } : {}) }), { DB: db })).json();
  const user = async (id, name, recipes) => {
    sqlite.prepare('INSERT INTO users (id,name,pin_hash,token) VALUES (?,?,?,?)').run(id, name, '', 'tok-' + id);
    if (recipes) await call(id, '/state', 'PUT', blob(recipes));
  };
  const remote = async id => (await call(id, '/state')).state;
  // net.down: API:t svarar inte. net.hold: ett löfte som svaren väntar på. storage: localStorage från en tidigare flik.
  async function open(who, hash = '#/', { storage = {}, net = {}, fbUser = {}, starter = [], auth = true } = {}) {
    const console = new VirtualConsole();
    const errors = [];
    console.on('jsdomError', e => errors.push(e.message));
    const w = new JSDOM(html, { url: 'https://test.invalid/' + hash, runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: console }).window;
    windows.push(w);
    for (const [k, v] of Object.entries(storage)) w.localStorage.setItem(k, v);
    w.confirm = () => true;
    w.alerts = [];
    w.alert = t => w.alerts.push(t);
    w.errors = errors;
    w.requests = [];
    w.fetch = async (url, opts = {}) => {
      if (url.startsWith('starter.json')) return Response.json(starter);
      if (url === 'nutrients.json') return Response.json({});
      if (url.startsWith('guide.json')) return Response.json(JSON.parse(fs.readFileSync('guide.json', 'utf8')));
      w.requests.push((opts.method || 'GET') + ' ' + new URL(url).pathname);
      if (net.hold) await net.hold;
      if (net.down) throw new TypeError('Failed to fetch');
      return worker.fetch(new Request(url, opts), { DB: db });
    };
    let cb;
    const fake = id => id && { uid: 'uid-' + id, email: 'x@example.invalid', providerData: [{ providerId: 'password' }], metadata: { lastSignInTime: new Date().toUTCString() }, getIdToken: async () => 'tok-' + id, delete: async () => { await cb(null); }, ...fbUser };
    w.signIn = id => cb(fake(id));
    w.fb = { auth: {}, onAuthStateChanged(_, f) { cb = f; if (auth) void f(fake(who) || null); }, signOut: async () => cb(null) };
    await w.eval(fs.readFileSync('app.js', 'utf8'));
    await tick(40);
    w.local = () => JSON.parse(w.localStorage.getItem('state') || 'null');
    w.go = async h => { w.location.hash = h; await tick(30); };
    w.text = () => w.document.querySelector('#view').textContent;
    w.$ = s => w.document.querySelector(s);
    w.submit = s => w.$(s).dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true }));
    w.dump = () => Object.fromEntries(Array.from({ length: w.localStorage.length }, (_, i) => w.localStorage.key(i)).map(k => [k, w.localStorage.getItem(k)]));
    return w;
  }
  return { call, user, remote, open, sqlite, close: () => { windows.forEach(w => w.close()); sqlite.close(); } };
}
const titles = s => s.recipes.map(r => r.title).sort();

const cases = {
  async 'blankt receptnamn sparas inte, och ett trasigt recept tömmer inte kontot'(t) {
    await t.user(1, 'alice', [recipe('a', 'Alices'), recipe('b', '   ')]);
    const w = await t.open(1);
    assert.deepEqual(titles(w.local()), ['Alices', 'Namnlöst recept'], 'övriga recept finns kvar');
    await w.go('#/nytt');
    w.$('#edTitle').value = '   ';
    w.$('.ed-name').value = 'salt';
    w.submit('#edForm');
    assert.equal(w.local().recipes.length, 2, 'blankt namn stoppas');
    assert.equal(w.alerts.length, 1);
    await w.go('#/lista');
    w.$('#extraText').value = '  ';
    w.submit('#extraForm');
    assert.equal(w.local().extras.length, 0, 'tom egen rad stoppas');
  },
};
(async () => {
  let failed = 0;
  for (const [name, run] of Object.entries(cases)) {
    if (process.argv[2] && !name.includes(process.argv[2])) continue;
    const t = await setup();
    try { await run(t); console.log('PASS ' + name); }
    catch (e) { failed++; console.log('FAIL ' + name + '\n  ' + String(e.message).split('\n').slice(0, 12).join('\n  ')); }
    await tick(100); // bakgrundshämtningar (guide.json) hinner klart före stängning
    t.close();
  }
  process.exit(failed ? 1 : 0);
})();
