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
  // net.lost: servern gör det men svaret försvinner. net.late: ett svar som dröjer efter läsningen.
  // net.block: bara den adressen svarar inte. net.down: API:t svarar inte. net.hold: ett löfte som svaren väntar på. storage: localStorage från en tidigare flik.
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
      if (net.down || (net.block && url.includes(net.block))) throw new TypeError('Failed to fetch');
      const res = await worker.fetch(new Request(url, opts), { DB: db });
      const late = net.late; net.late = null; // engång: svaret är läst på servern men kommer fram senare
      if (late) await late;
      if (net.lost) throw new TypeError('Failed to fetch'); // servern fick det, svaret försvann
      return res;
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
    w.show = async () => { w.document.dispatchEvent(new w.Event('visibilitychange')); await tick(60); }; // fliken blir synlig igen
    w.submit = s => w.$(s).dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true }));
    w.dump = () => Object.fromEntries(Array.from({ length: w.localStorage.length }, (_, i) => w.localStorage.key(i)).map(k => [k, w.localStorage.getItem(k)]));
    return w;
  }
  return { call, user, remote, open, sqlite, db, close: () => { windows.forEach(w => w.close()); sqlite.close(); } };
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
  async 'ändring utan nät finns kvar efter omladdning och når servern'(t) {
    await t.user(1, 'alice', [recipe('a', 'A'), recipe('b', 'B')]);
    const net = {};
    const w = await t.open(1, '#/', { net });
    net.down = true;
    w.$('[data-toggle-list="a"]').click();
    await tick(900);
    // en annan enhet lägger till och ändrar under tiden
    await t.call(1, '/state', 'PUT', blob([recipe('a', 'A'), recipe('b', 'B ändrad'), recipe('c', 'C')]));
    const w2 = await t.open(1, '#/', { storage: w.dump() });
    assert.deepEqual(w2.local().selections.map(s => s.id), ['a'], 'valet finns kvar');
    assert.deepEqual(titles(w2.local()), ['A', 'B ändrad', 'C'], 'den andra enhetens ändringar finns kvar');
    await until(async () => (await t.remote(1)).selections.length === 1, 'valet når servern');
    assert.deepEqual(titles(await t.remote(1)), ['A', 'B ändrad', 'C']);
  },
  async 'misslyckad hämtning följt av nät skriver inte över ett annat kontos recept'(t) {
    await t.user(1, 'alice', [recipe('a', 'Alices')]);
    await t.user(2, 'bob', [recipe('b', 'Bobs')]);
    const a = await t.open(1);
    const net = { down: true };
    const b = await t.open(2, '#/', { storage: a.dump(), net });
    net.down = false;
    b.dispatchEvent(new b.Event('online'));
    await tick(1800);
    assert.deepEqual(titles(await t.remote(2)), ['Bobs'], 'Bobs konto är orört');
    assert.deepEqual(titles(b.local()), ['Bobs']);
  },
  async 'nytt konto i en webbläsare där någon annan varit inloggad får inte dennes recept'(t) {
    await t.user(1, 'alice', [recipe('a', 'Alices')]);
    await t.user(2, 'bob');
    const a = await t.open(1);
    const b = await t.open(2, '#/', { storage: a.dump() });
    await tick(900);
    assert.deepEqual(titles(await t.remote(2)), []);
    const anon = await t.open(null, '#/', { storage: { state: JSON.stringify(blob([recipe('x', 'Utan konto')])) } });
    await t.user(3, 'carol');
    await anon.signIn(3);
    await tick(900);
    assert.deepEqual(titles(await t.remote(3)), ['Utan konto'], 'recept skrivna utan konto följer med som förut');
  },
  async 'ändring medan servern hämtas skrivs inte över'(t) {
    await t.user(1, 'alice', [recipe('a', 'A')]);
    const first = await t.open(1);
    let release;
    const net = { hold: new Promise(r => { release = r; }) };
    const w = await t.open(1, '#/', { storage: first.dump(), net });
    w.$('[data-toggle-list="a"]').click();
    release();
    await tick(60);
    assert.deepEqual(w.local().selections.map(s => s.id), ['a']);
  },
  async 'redigering behåller grupp, vattenflagga och styckenhet'(t) {
    const ings = [{ name: 'vatten', cat: 'övrigt', amount: 500, unit: 'ml', skipList: true }, { name: 'vitlök', cat: 'grönt', amount: 10, unit: 'g', count: 2, countUnit: 'klyftor', group: 'Sås' }];
    await t.user(1, 'alice', [recipe('a', 'A', { ingredients: ings })]);
    const w = await t.open(1, '#/redigera/a');
    await until(() => w.$('#edForm'), 'redigeraren');
    w.submit('#edForm');
    assert.deepEqual(w.local().recipes[0].ingredients, ings);
  },
  async 'sparat utan konto: källan följer med, och bocken tar bort receptet'(t) {
    await t.user(5, 'grammat', [recipe('kebab', 'Kebab')]);
    await t.user(6, 'bob', [recipe('soppa', 'Bobs soppa')]);
    const w = await t.open(null, '#/allas');
    await until(() => w.$('[data-add-allas="6|soppa"]'), 'flödet');
    w.$('[data-add-allas="6|soppa"]').click();
    assert.deepEqual(w.local().recipes[0].src, { owner: 6, id: 'soppa' });
    w.$('[data-remove-allas="6|soppa"]').click();
    assert.equal(w.local().recipes.length, 0);
    // äldre kopia av ett startrecept, sparad utan src
    const old = await t.open(null, '#/allas', { storage: { state: JSON.stringify(blob([recipe('kebab', 'Kebab')])) } });
    await until(() => old.$('[data-remove-allas="5|kebab"]'), 'bocken');
    old.$('[data-remove-allas="5|kebab"]').click();
    assert.equal(old.local().recipes.length, 0, 'bocken gör något');
  },
  async 'radera konto med gammal inloggning raderar ingenting på servern'(t) {
    await t.user(1, 'alice', [recipe('a', 'A')]);
    const w = await t.open(1, '#/konto', { fbUser: { metadata: { lastSignInTime: 'Mon, 01 Jun 2026 10:00:00 GMT' }, delete: async () => { throw Object.assign(new Error('x'), { code: 'auth/requires-recent-login' }); } } });
    w.$('#deleteAccount').click();
    await tick(60);
    assert.deepEqual(titles(await t.remote(1)), ['A']);
    assert.match(w.alerts[0], /logga in igen/);
    const fresh = await t.open(1, '#/konto');
    fresh.$('#deleteAccount').click();
    await tick(900);
    assert.equal(t.sqlite.prepare('SELECT COUNT(*) AS n FROM users').get().n, 0, 'nyss inloggad: kontot raderas och återskapas inte');
    assert.deepEqual(titles(fresh.local()), ['A'], 'recepten finns kvar lokalt');
  },
  async 'inbjudningslänk hos en inloggad skickar ingen förfrågan av sig själv'(t) {
    await t.user(1, 'alice', []);
    await t.user(2, 'bob', []);
    const w = await t.open(1, '#/hej/bob');
    await tick(100);
    assert.ok(!w.requests.includes('POST /friend-requests'), 'inget skickat');
    assert.ok(w.$('[data-invite-add="bob"]'), 'knappen finns');
    const guest = await t.open(null, '#/hej/bob');
    await guest.signIn(1);
    assert.ok(guest.requests.includes('POST /friend-requests'), 'utloggad som loggar in via länken: skickas som förut');
  },
  async 'bakgrundsladdning tömmer inte redigeraren eller inloggningen'(t) {
    await t.user(1, 'alice', [recipe('a', 'A')]);
    const w = await t.open(null, '#/nytt', { auth: false });
    w.$('#edTitle').focus();
    w.$('#edTitle').value = 'Halvskrivet';
    await w.signIn(1);
    assert.equal(w.$('#edTitle').value, 'Halvskrivet');
    const k = await t.open(null, '#/konto', { auth: false });
    k.$('#authEmail').value = 'a@b.se';
    await k.signIn(null);
    assert.equal(k.$('#authEmail').value, 'a@b.se');
    await k.signIn(1);
    assert.ok(k.$('#logout'), 'inloggning ritar om kontot');
  },
  async 'recept som försvunnit medan redigeraren stod öppen sparas ändå'(t) {
    await t.user(1, 'alice', [recipe('b', 'B')]);
    const w = await t.open(null, '#/redigera/a', { auth: false, storage: { state: JSON.stringify(blob([recipe('a', 'A')])) } });
    w.$('#edTitle').focus();
    await w.signIn(1);
    w.submit('#edForm');
    assert.deepEqual(titles(w.local()), ['A', 'B']);
  },
  async 'PIN-inloggning: osparad ändring når servern efter omladdning'(t) {
    await t.user(1, 'alice', [recipe('a', 'A')]);
    const auth = JSON.stringify({ name: 'alice', token: 'tok-1' });
    const net = {};
    const w = await t.open(null, '#/', { storage: { auth }, net });
    net.down = true;
    w.$('[data-toggle-list="a"]').click();
    await tick(900);
    await t.open(null, '#/', { storage: w.dump() });
    await until(async () => (await t.remote(1)).selections.length === 1, 'valet når servern');
  },
  async 'direktlänk till ett publikt recept hämtar flödet'(t) {
    await t.user(6, 'bob', [recipe('soppa', 'Bobs soppa')]);
    const w = await t.open(null, '#/recept/6%7Csoppa');
    await until(() => w.text().includes('Bobs soppa'), 'receptet');
    const c = await t.open(null, '#/recept/6%7Csoppa/laga/1');
    await until(() => c.$('#cook'), 'köksläget');
    const none = await t.open(null, '#/recept/6%7Cborta');
    await until(() => none.text().includes('Receptet finns inte'), 'okänt recept');
  },
  async 'tangentbord: ingredienser är knappar och fokus finns kvar efter omritning'(t) {
    await t.user(1, 'alice', [recipe('a', 'A', { ingredients: ['lök', 'morot', 'salt'].map(name => ({ name, cat: 'grönt', amount: 100, unit: 'g' })) })]);
    const w = await t.open(1, '#/recept/a');
    const btn = () => [...w.document.querySelectorAll('.ing-btn')].find(b => b.textContent === 'lök');
    btn().focus();
    btn().click();
    assert.equal(btn().getAttribute('aria-pressed'), 'true');
    assert.deepEqual(w.local().struck.a, ['lök']);
    assert.equal(w.document.activeElement, btn());
    btn().click();
    w.$('[data-toggle-list]').click();
    await w.go('#/lista');
    w.$('[data-check="lök"]').focus();
    w.$('[data-check="lök"]').click();
    assert.equal(w.document.activeElement.dataset.check, 'morot', 'nästa rad får fokus när raden flyttas till vagnen');
  },
  async 'svaret på en skrivning försvann: ångrad bock och ändrat nytt recept blir rätt'(t) {
    await t.user(1, 'alice', [recipe('a', 'A')]);
    const net = {};
    const w = await t.open(1, '#/', { net });
    net.lost = true;
    w.$('[data-toggle-list="a"]').click();
    await w.go('#/nytt');
    w.$('#edTitle').value = 'Ny';
    w.$('.ed-name').value = 'salt';
    w.submit('#edForm');
    await tick(900);
    assert.equal((await t.remote(1)).selections.length, 1, 'servern fick skrivningen');
    net.lost = false;
    await w.go('#/redigera/ny');
    w.$('.ed-name').value = 'peppar';
    w.submit('#edForm');
    await w.go('#/');
    w.$('[data-toggle-list="a"]').click();
    await tick(1900);
    const s = await t.remote(1);
    assert.deepEqual(titles(s), ['A', 'Ny'], 'ingen dubblett');
    assert.equal(s.recipes.find(r => r.id === 'ny').ingredients[0].name, 'peppar');
    assert.equal(s.selections.length, 0, 'det borttagna valet kommer inte tillbaka');
  },
  async 'ett försenat svar på hämtningen skriver inte över det som redan sparats'(t) {
    await t.user(1, 'alice', [recipe('a', 'A')]);
    const first = await t.open(1);
    let release;
    const w = await t.open(1, '#/', { storage: first.dump(), net: { late: new Promise(r => { release = r; }) } });
    w.$('[data-toggle-list="a"]').click();
    await until(async () => (await t.remote(1)).selections.length === 1, 'valet når servern');
    await tick(60);
    release();
    await tick(60);
    assert.equal(w.local().selections.length, 1);
  },
  async 'återhämtning efter tappat nät tömmer inte fältet man skriver i'(t) {
    await t.user(1, 'alice', [recipe('a', 'A')]);
    const net = {};
    const w = await t.open(1, '#/lista', { net });
    net.down = true;
    const add = text => { w.$('#extraText').value = text; w.submit('#extraForm'); };
    add('tvål');
    await tick(900);
    net.down = false;
    add('mjölk');
    w.$('#extraText').focus();
    w.$('#extraText').value = 'halvskri';
    await tick(1900);
    assert.equal(w.$('#extraText').value, 'halvskri');
    assert.equal((await t.remote(1)).extras.length, 2);
  },
  async 'orörd redigerare visar serverns version, inte den gamla lokala'(t) {
    await t.user(1, 'alice', [recipe('a', 'A')]);
    const first = await t.open(1);
    await t.call(1, '/state', 'PUT', blob([recipe('a', 'A', { steps: ['Koka länge.'] })]));
    const w = await t.open(null, '#/redigera/a', { storage: first.dump(), auth: false });
    await w.signIn(1);
    w.submit('#edForm');
    assert.deepEqual(w.local().recipes[0].steps, ['Koka länge.']);
  },
  async 'raden "köps inte" som blir en annan vara hamnar i listan'(t) {
    await t.user(1, 'alice', [recipe('a', 'A', { ingredients: [{ name: 'vatten', cat: 'övrigt', amount: 500, unit: 'ml', skipList: true }] })]);
    const w = await t.open(1, '#/redigera/a');
    w.$('.ed-name').value = 'grädde';
    w.submit('#edForm');
    assert.equal(w.local().recipes[0].ingredients[0].skipList, undefined);
  },
  async 'oläsbar lokal kopia med osparat märke tömmer inte kontot'(t) {
    await t.user(1, 'alice', [recipe('a', 'A')]);
    const dump = (await t.open(1)).dump();
    await t.open(1, '#/', { storage: { ...dump, state: '{"recipes":7}', 'sync:dirty': '1' } });
    await tick(900);
    assert.deepEqual(titles(await t.remote(1)), ['A']);
  },
  async 'tangentbord: startad timer flyttar inte fokus till samma tid i ett annat steg'(t) {
    await t.user(1, 'alice', [recipe('a', 'A', { steps: ['Koka 20 min.', 'Vila 20 min.'] })]);
    const w = await t.open(1, '#/recept/a');
    const second = w.document.querySelectorAll('[data-timer]')[1];
    second.focus();
    second.click();
    assert.notEqual(w.document.activeElement.dataset.timer, '20');
  },
  async 'en flik som legat öppen raderar inte det en annan enhet lagt till'(t) {
    await t.user(1, 'alice', [recipe('a', 'A')]);
    const w = await t.open(1);
    await t.call(1, '/state', 'PUT', blob([recipe('a', 'A'), recipe('b', 'Partnerns nya')]));
    const now = w.Date.now;
    w.Date.now = () => now() + 60000; // en minut senare, utan att fliken dolts
    w.$('[data-toggle-list="a"]').click();
    await until(async () => (await t.remote(1)).selections.length === 1, 'bocken når servern');
    assert.deepEqual(titles(await t.remote(1)), ['A', 'Partnerns nya']);
    assert.deepEqual(titles(w.local()), ['A', 'Partnerns nya']);
  },
  async 'två enheter bockar samtidigt: båda bockarna finns kvar'(t) {
    await t.user(1, 'alice', [recipe('a', 'A', { ingredients: ['lök', 'morot'].map(name => ({ name, cat: 'grönt', amount: 100, unit: 'g' })) })]);
    const first = await t.open(1);
    first.$('[data-toggle-list="a"]').click();
    await until(async () => (await t.remote(1)).selections.length === 1, 'listan');
    const w1 = await t.open(1, '#/lista'), w2 = await t.open(1, '#/lista');
    w1.$('[data-check="lök"]').click();
    w2.$('[data-check="morot"]').click();
    await until(async () => (await t.remote(1)).checked.length === 2, 'båda bockarna');
    await tick(900);
    assert.deepEqual((await t.remote(1)).checked.sort(), ['lök', 'morot']);
  },
  async 'servern: skrivning mitt i en annan skrivning ger rätt index, gammal klient fungerar'(t) {
    await t.user(1, 'alice', [recipe('a', 'A')]);
    const { rev } = await t.call(1, '/state');
    assert.equal(rev, (await t.call(1, '/state')).rev);
    const batch = t.db.batch;
    t.db.batch = async stmts => { // en annan enhet hinner före mellan läsning och skrivning
      t.db.batch = batch;
      await t.call(1, '/state', 'PUT', blob([recipe('b', 'B')]));
      return batch(stmts);
    };
    const list = { ...blob([recipe('a', 'A')]), checked: ['x'] };
    assert.equal((await t.call(1, '/state', 'PUT', list)).ok, true, 'utan rev: sista skrivningen vinner som förut');
    assert.deepEqual(t.sqlite.prepare('SELECT id FROM recipes_index').all().map(r => r.id), ['a'], 'indexet följer kontot');
    assert.match((await t.call(1, '/state?rev=' + rev, 'PUT', blob([]))).error, /annan enhet/);
    assert.deepEqual(titles(await t.remote(1)), ['A'], 'nekad skrivning ändrar inget');
  },
  async 'fliken hämtar andra enheters ändringar när den blir synlig'(t) {
    await t.user(1, 'alice', [recipe('a', 'A')]);
    const w = await t.open(1);
    await t.call(1, '/state', 'PUT', blob([recipe('a', 'A'), recipe('b', 'Partnerns nya')]));
    await w.show();
    assert.match(w.text(), /Partnerns nya/);
    // Töm listan väntar på Ångra: hämtningen får inte lägga tillbaka listan
    w.$('[data-toggle-list="a"]').click();
    await w.go('#/lista');
    await tick(900);
    w.$('#clearList').click();
    await w.show();
    assert.match(w.text(), /Listan är tom/);
  },
  async 'två flikar i samma webbläsare: den ena raderar inte den andras recept'(t) {
    await t.user(1, 'alice', [recipe('a', 'A')]);
    const net = {};
    const w1 = await t.open(1, '#/', { net });
    await t.call(1, '/state', 'PUT', blob([recipe('a', 'A'), recipe('b', 'Flik två')]));
    const w2 = await t.open(1, '#/', { storage: w1.dump() });
    // samma localStorage: flik ett ser det flik två skrev
    for (const [k, v] of Object.entries(w2.dump())) w1.localStorage.setItem(k, v);
    w1.dispatchEvent(new w1.StorageEvent('storage', { key: 'state', newValue: w2.localStorage.getItem('state') }));
    net.down = true;
    w1.$('[data-toggle-list="a"]').click();
    await tick(900);
    net.down = false;
    w1.dispatchEvent(new w1.Event('online'));
    await until(async () => (await t.remote(1)).selections.length === 1, 'bocken når servern');
    assert.deepEqual(titles(await t.remote(1)), ['A', 'Flik två']);
  },
  async 'PIN-konto: tappat nät när Google kopplas låser inte ute från kontot'(t) {
    await t.user(1, 'alice', [recipe('a', 'Alices')]);
    await t.user(9, 'kock');
    const auth = JSON.stringify({ name: 'alice', token: 'tok-1' });
    const w = await t.open(null, '#/', { storage: { auth }, net: { block: '/link' } });
    await w.signIn(9);
    await tick(900);
    assert.equal(w.localStorage.getItem('auth'), auth, 'PIN-inloggningen är kvar');
    assert.deepEqual(titles(w.local()), ['Alices']);
    assert.equal(await t.remote(9), null, 'inget nytt konto fylls, det hade spärrat kopplingen för gott');
    assert.match(w.alerts[0], /kopplas/);
  },
  async 'recept skrivet utan konto finns kvar efter inloggning på ett befintligt konto'(t) {
    await t.user(1, 'alice', [recipe('a', 'Alices')]);
    const w = await t.open(null, '#/nytt');
    w.$('#edTitle').value = 'Skrivet utan konto';
    w.$('.ed-name').value = 'salt';
    w.submit('#edForm');
    await w.signIn(1);
    await until(async () => (await t.remote(1)).recipes.length === 2, 'receptet når kontot');
    assert.deepEqual(titles(w.local()), ['Alices', 'Skrivet utan konto']);
  },
  async 'uppgradering: gammal lokal kopia utan synkmärken läggs inte tillbaka i kontot'(t) {
    await t.user(1, 'alice', [recipe('a', 'A')]);
    const w = await t.open(1, '#/', { auth: false, storage: { authName: 'alice', state: JSON.stringify(blob([recipe('a', 'A'), recipe('b', 'Raderat på annan enhet')])) } });
    w.$('[data-toggle-list="a"]').click();
    await w.signIn(1);
    await tick(900);
    assert.deepEqual(titles(await t.remote(1)), ['A']);
  },
  async 'konto raderat på en annan enhet laddas inte upp på nytt'(t) {
    await t.user(1, 'alice', [recipe('a', 'A')]);
    const w = await t.open(1);
    t.sqlite.prepare("UPDATE users SET state = ''").run(); // workern skapar en tom rad så länge inloggningen gäller
    t.sqlite.prepare('DELETE FROM recipes_index').run();
    await w.show();
    await tick(900);
    assert.equal(await t.remote(1), null);
    assert.equal(t.sqlite.prepare('SELECT COUNT(*) AS n FROM recipes_index').get().n, 0, 'inget publiceras igen');
    assert.deepEqual(titles(w.local()), ['A'], 'recepten finns kvar lokalt');
    assert.match(w.alerts[0], /raderat/);
  },
  async 'logga ut skickar det som väntar, och frågar om det inte går'(t) {
    await t.user(1, 'alice', [recipe('a', 'A')]);
    const net = {};
    const w = await t.open(1, '#/', { net });
    w.$('[data-toggle-list="a"]').click();
    await w.go('#/konto');
    w.$('#logout').click();
    await until(() => w.$('#emailForm'), 'utloggad');
    assert.equal((await t.remote(1)).selections.length, 1);
    await w.signIn(1);
    await w.go('#/');
    net.down = true;
    w.$('[data-toggle-list="a"]').click();
    await w.go('#/konto');
    let asked = 0;
    w.confirm = () => { asked++; return false; };
    w.$('#logout').click();
    await tick(60);
    assert.equal(asked, 1);
    assert.ok(w.$('#logout'), 'fortfarande inloggad');
  },
  async 'servern nekar för stor data: sidan säger det i stället för "synkas sen"'(t) {
    await t.user(1, 'alice', [recipe('a', 'A', { steps: ['x'.repeat(261700)] })]);
    const w = await t.open(1, '#/lista');
    for (let i = 0; i < 6; i++) { w.$('#extraText').value = 'vara '.repeat(16); w.submit('#extraForm'); }
    await tick(1000);
    assert.equal((await t.remote(1)).extras.length, 0);
    assert.match(w.$('#syncPill').textContent, /För mycket data/);
  },
  async 'ett tillfälligt serverfel görs om av sig självt'(t) {
    await t.user(1, 'alice', [recipe('a', 'A')]);
    const net = {};
    const w = await t.open(1, '#/', { net });
    w.eval('var realTimeout = setTimeout; setTimeout = (f, ms) => realTimeout(f, ms === 60000 ? 50 : ms)');
    net.down = true;
    w.$('[data-toggle-list="a"]').click();
    await tick(850);
    net.down = false;
    await until(async () => (await t.remote(1)).selections.length === 1, 'nytt försök utan att något tryckts');
  },
  async 'full lagring: ändringen syns, når servern och användaren får veta'(t) {
    await t.user(1, 'alice', [recipe('a', 'A')]);
    const w = await t.open(1);
    w.Storage.prototype.setItem = () => { throw new w.DOMException('full', 'QuotaExceededError'); };
    w.$('[data-toggle-list="a"]').click();
    assert.match(w.text(), /I listan/);
    assert.match(w.alerts[0], /full/);
    await until(async () => (await t.remote(1)).selections.length === 1, 'ändringen når servern');
  },
  async 'ICA: dubbeltryck skickar listan en gång'(t) {
    await t.user(1, 'patrik', [recipe('a', 'A')]);
    let release;
    const net = {};
    const w = await t.open(1, '#/', { net });
    w.$('[data-toggle-list="a"]').click();
    await tick(900);
    await w.go('#/lista');
    net.hold = new Promise(r => { release = r; });
    w.requests.length = 0;
    w.$('#sendIca').click();
    w.$('#sendIca').click();
    await tick(30);
    assert.equal(w.requests.filter(r => r === 'POST /ica').length, 1);
    release();
    await tick(60);
    assert.equal(w.$('#sendIca').disabled, false);
  },
  async 'Töm listan, ny rad, Ångra: listan finns kvar på servern'(t) {
    await t.user(1, 'alice', [recipe('a', 'A')]);
    const w = await t.open(1);
    w.$('[data-toggle-list="a"]').click();
    await w.go('#/lista');
    w.$('#clearList').click();
    w.$('#extraText').value = 'mjölk';
    w.submit('#extraForm');
    w.$('.toast-action').click();
    await tick(900);
    assert.equal(w.local().selections.length, 1);
    assert.equal((await t.remote(1)).selections.length, 1);
  },
  async 'oläsbar lokal kopia och en ny rad före inloggningen tömmer inte kontot'(t) {
    await t.user(1, 'alice', [recipe('a', 'A')]);
    const dump = (await t.open(1)).dump();
    const w = await t.open(1, '#/lista', { auth: false, storage: { ...dump, state: '{"recipes":7}' } });
    w.$('#extraText').value = 'mjölk';
    w.submit('#extraForm');
    await w.signIn(1);
    await until(async () => (await t.remote(1)).extras.length === 1, 'raden når servern');
    assert.deepEqual(titles(await t.remote(1)), ['A']);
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
