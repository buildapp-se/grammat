import { friendFeed, handleFriends } from './friends.js';
import { corsHeaders } from './cors.js';
import { addToIca, IcaError } from './ica.js';

// API för "Grammat" (buildapp.se/grammat)
// Auth: Firebase ID-token (JWT, verifieras mot Googles JWKS) ELLER legacy uuid-token (utfasas).
// POST /login    {name,pin} -> {token,name}   (legacy, utfasas; max 10 fel/15 min per konto)
// (/register borttaget 2026-07-25, nya konton skapas via Firebase)
// POST /link     (Bearer Firebase-JWT) {legacyToken} -> {ok,name}  kopplar gammalt konto till Firebase-uid
// PUT  /name   (Bearer) {name} -> {ok,name}  byter kontonamn (unikt, 409 vid krock)
// GET  /state  (Bearer) -> {state,name}
// PUT  /state  (Bearer) <- hela state-blobben {recipes,selections,extras,checked,struck}
//   GET och PUT ger rev (hash av sparad state). PUT /state?rev=X svarar 409 om någon annan skrivit sedan dess;
//   utan rev (äldre klient) vinner sista skrivningen som förut.
// GET  /allas-recept (Bearer) -> [{...recipe, owner}, ...] från alla konton (utfasas, ersatt av /feed)
// GET  /feed   (ingen inloggning krävs) -> [{...recipe, owner, ownerId, saves}, ...] ur recipes_index
// GET  /users/:id/recipes (Bearer) -> {owner, ownerId, recipes:[...]} offentliga skapade recept
// GET /friends-feed (Bearer): public recipes from accepted friends only
// GET /friends: {friends,incoming,outgoing}
// POST /friend-requests {name}; POST /friend-requests/:id/accept
// DELETE /friend-requests/:id; DELETE /friends/:userId
// Old /groups and /join endpoints return 410. Stored groups remain for rollback.
// POST /save   (Bearer) {ownerId,recipeId} -> {ok,saves}   registrerar sparning
// DELETE /save (Bearer) {ownerId,recipeId} -> {ok,saves}   tar bort sparning
// DELETE /account (Bearer Firebase-JWT) -> {ok}  raderar D1-raden (Firebase-usern raderas client-side)
// POST /ica    (Bearer, bara ICA_ACCOUNTS) {items:[{name,quantity?,unit?}]} -> {added}  lägger raderna på den delade ICA-listan
const FIREBASE_PROJECT = 'grammat-78450';
const COURSES = ['testa', 'forratt', 'huvudratt', 'efterratt', 'dryck', 'sas'];
const LABELS = ['vegetariskt', 'veganskt', 'glutenfritt', 'laktosfritt', 'snabbt', 'vardag', 'fest', 'barnvänligt', 'frysvänligt', 'asiatiskt', 'italienskt', 'mexikanskt', 'indiskt', 'husmanskost'];
// Patrik och Julia har en delad ICA-lista. Andra konton får 403 på /ica. Samma lista står i app.js.
const ICA_ACCOUNTS = ['patrik', 'julia'];
const normalizeCourse = course => COURSES.includes(course) ? course : 'huvudratt';

// Samma spärr som klientens safeUrl i app.js: bara http/https släpps in i publikt index.
const safeUrl = value => {
  const s = typeof value === 'string' ? value.trim() : '';
  if (!s) return '';
  try {
    const u = new URL(s);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : '';
  } catch (e) {
    return '';
  }
};
async function sha256hex(s) {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
}

// ---- Firebase ID-token-verifiering (RS256 mot Googles publika JWKS, ingen SDK) ----
let jwksCache = null, jwksExpires = 0;
async function googleJwk(kid) {
  if (!jwksCache || Date.now() > jwksExpires) {
    const res = await fetch('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com');
    if (!res.ok) return null;
    const m = /max-age=(\d+)/.exec(res.headers.get('Cache-Control') || '');
    jwksExpires = Date.now() + (m ? Number(m[1]) : 3600) * 1000;
    jwksCache = (await res.json()).keys;
  }
  return jwksCache.find(k => k.kid === kid) || null;
}

function b64urlToBytes(s) {
  s = s.replace(/-/g, '+').replace(/_/g, '/');
  s += '='.repeat((4 - (s.length % 4)) % 4);
  return Uint8Array.from(atob(s), c => c.charCodeAt(0));
}

async function verifyFirebaseToken(token) {
  try {
    const [h, p, sig] = token.split('.');
    const header = JSON.parse(new TextDecoder().decode(b64urlToBytes(h)));
    if (header.alg !== 'RS256') return null;
    const jwk = await googleJwk(header.kid);
    if (!jwk) return null;
    const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
    const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64urlToBytes(sig), new TextEncoder().encode(h + '.' + p));
    if (!ok) return null;
    const c = JSON.parse(new TextDecoder().decode(b64urlToBytes(p)));
    const now = Date.now() / 1000;
    if (c.aud !== FIREBASE_PROJECT || c.iss !== 'https://securetoken.google.com/' + FIREBASE_PROJECT) return null;
    // iat/auth_time: avvisa token daterade i framtiden (samma kontroll som sipdeck gör)
    if (!(c.exp > now) || !(c.iat <= now) || !(c.auth_time <= now)) return null;
    if (typeof c.sub !== 'string' || !c.sub) return null;
    return c;
  } catch (e) {
    return null;
  }
}

// Första Firebase-inloggningen: skapa D1-rad. Namn från Google-displayName, aldrig från mejlen
// (lokaldelen blev publikt kontonamn fram till 2026-09-16), unikgörs med siffersuffix. pin_hash '' = kan inte PIN-loggas; token slumpas men lämnar aldrig servern.
async function createFirebaseUser(env, claims) {
  let base = String(claims.name || '')
    .toLowerCase().replace(/[^a-zåäö0-9_-]+/g, '').slice(0, 16);
  if (base.length < 2) base = 'kock';
  for (let i = ICA_ACCOUNTS.includes(base) ? 1 : 0; i < 100; i++) { // aldrig ett ICA-namn, se PUT /name
    try {
      await env.DB.prepare('INSERT INTO users (name, pin_hash, token, state, firebase_uid) VALUES (?,?,?,?,?)')
        .bind(i ? base + i : base, '', crypto.randomUUID(), '', claims.sub).run();
    } catch (e) {
      // namnkrock: prova nästa suffix. uid-krock (dubbelanrop): raden finns, hämta den.
      const existing = await env.DB.prepare('SELECT * FROM users WHERE firebase_uid = ?').bind(claims.sub).first();
      if (existing) return existing;
      continue;
    }
    return env.DB.prepare('SELECT * FROM users WHERE firebase_uid = ?').bind(claims.sub).first();
  }
  return null;
}

// Skriver om ägarens rader i recipes_index från state-bloben (privata recept hoppas över,
// de kan aldrig läcka via flöden). saves-tabellen är sanningen för saves_count.
// Skrivs bara om när recepten ändrats (PUT /state): en bock i listan skrev annars om hela indexet,
// och D1:s dagsgräns för skrivna rader delas av alla projekt på kontot.
// Klienten normaliserar (normalizeState) men en rå PUT mot API:t gör det inte. Fälten
// nedan renderas hos ALLA besökare via /feed, så typerna tvingas serverside: en sträng
// i portions/unit blev annars aktiv HTML i andras webbläsare.
// countUnit är fri text ("klyftor", "burk") och kan inte typas, den escapas vid render.
// Det här ritas hos alla: en post med fel form (titel som tal, ingrediens utan namn) kraschade
// Allas recept för varje besökare. Sådana indexeras inte. src = sparad kopia, originalägaren har den redan.
export const isIndexable = r => Boolean(r && typeof r === 'object' && r.private !== true && !r.src && r.id
  && typeof r.title === 'string' && r.title.trim()
  && Array.isArray(r.ingredients) && r.ingredients.every(i => i && typeof i.name === 'string' && i.name.trim()));
// Titel, steg och ingrediensnamn typas också: klientens sökning och receptvy förutsätter
// strängar och listor, och ett trasigt recept i /feed fick annars sidan att krascha för alla.
const posNum = v => typeof v === 'number' && Number.isFinite(v) && v > 0;
export function sanitizeIndexed(r) {
  const { tags, ...pub } = r; // egna kategorier är privata, når aldrig flöden
  return {
    ...pub,
    id: String(r.id),
    title: String(r.title),
    course: normalizeCourse(r.course),
    source: safeUrl(r.source),
    labels: Array.isArray(r.labels) ? LABELS.filter(l => r.labels.includes(l)) : [],
    portions: Number.isFinite(+r.portions) && +r.portions >= 1 ? Math.round(+r.portions) : 4,
    steps: Array.isArray(r.steps) ? r.steps.filter(t => typeof t === 'string') : [],
    ingredients: r.ingredients
      .filter(i => i && typeof i === 'object' && typeof i.name === 'string' && i.name.trim())
      .map(i => {
        const { amount, count, ...rest } = i;
        const out = { ...rest, unit: i.unit === 'ml' ? 'ml' : 'g' };
        if (posNum(amount)) out.amount = amount;
        if (posNum(count)) out.count = count;
        return out;
      }),
  };
}

// Raderna som hör hemma i det publika indexet, sanerade. Delas med reindex-all.js.
export function indexRows(recipes) {
  const rows = [];
  const seen = new Set(); // (owner_id, id) är primärnyckel: en dubblett fällde hela batchen och inget sparades
  for (const r of recipes) {
    if (!isIndexable(r) || seen.has(String(r.id))) continue;
    seen.add(String(r.id));
    rows.push({ id: String(r.id), title: String(r.title), course: normalizeCourse(r.course), data: JSON.stringify(sanitizeIndexed(r)) });
  }
  return rows;
}

function reindexStmts(env, ownerId, recipes) {
  return [
    env.DB.prepare('DELETE FROM recipes_index WHERE owner_id = ?').bind(ownerId),
    ...indexRows(recipes).map(row => env.DB.prepare(
      `INSERT INTO recipes_index (owner_id, id, title, course, visibility, saves_count, data)
       VALUES (?,?,?,?,'public',(SELECT COUNT(*) FROM saves WHERE owner_id = ? AND recipe_id = ?),?)`
    ).bind(ownerId, row.id, row.title, row.course, ownerId, row.id, row.data)),
  ];
}

function rowRecipe(r) {
  return { ...JSON.parse(r.data), owner: r.owner, ownerId: r.owner_id, saves: r.saves_count };
}

async function userFromRequest(req, env) {
  const t = (req.headers.get('Authorization') || '').replace(/^Bearer /, '');
  if (!t) return null;
  if (t.split('.').length === 3) {
    const claims = await verifyFirebaseToken(t);
    if (!claims) return null;
    const u = await env.DB.prepare('SELECT * FROM users WHERE firebase_uid = ?').bind(claims.sub).first();
    return u || createFirebaseUser(env, claims);
  }
  return env.DB.prepare('SELECT * FROM users WHERE token = ?').bind(t).first();
}

// En 4-siffrig PIN har 10 000 kombinationer, utan broms är /login en oskyddad
// gissningsyta. Låset sitter per konto, inte per IP: IP byts gratis, kontot man
// vill in i kan inte bytas. Nollställs av ett lyckat login.
const MAX_FAILS = 10, WINDOW = 900; // 10 försök per 15 min

async function throttled(env, key) {
  const row = await env.DB.prepare('SELECT fails, reset_at FROM login_attempts WHERE key = ?').bind(key).first();
  return Boolean(row && row.reset_at > Math.floor(Date.now() / 1000) && row.fails >= MAX_FAILS);
}

async function noteFail(env, key) {
  const now = Math.floor(Date.now() / 1000);
  // ?1 nyckel, ?2 nu, ?3 fönstrets slut. Utgånget fönster startar om på 1.
  await env.DB.prepare(
    `INSERT INTO login_attempts (key, fails, reset_at) VALUES (?1, 1, ?3)
     ON CONFLICT(key) DO UPDATE SET
       fails    = CASE WHEN reset_at > ?2 THEN fails + 1 ELSE 1 END,
       reset_at = CASE WHEN reset_at > ?2 THEN reset_at ELSE ?3 END`
  ).bind(key, now, now + WINDOW).run();
}

const clearFails = (env, key) => env.DB.prepare('DELETE FROM login_attempts WHERE key = ?').bind(key).run();

export default {
  async fetch(req, env) {
    // Alla API-svar får CORS per begäran (bara tillåtna origins, se cors.js); /state lägger även till no-store.
    const json = (d, s = 200, extra = {}) => Response.json(d, { status: s, headers: { ...corsHeaders(req), ...extra } });
    if (req.method === 'OPTIONS') return new Response(null, { headers: corsHeaders(req) });
    const path = new URL(req.url).pathname;
    // Hela kontots data på /state: ingen cache någonstans, inte ens felmeddelanden eller 404.
    const stateExtra = path === '/state' ? { 'Cache-Control': 'no-store' } : {};
    try {
      // /register borttaget 2026-07-25: PIN fasas ut till förmån för Firebase och
      // klienten anropade det aldrig. Kvar var ett oautentiserat konto-skapande
      // endpoint utan tak. Nya konton skapas via Firebase (createFirebaseUser).
      if (req.method === 'POST' && path === '/login') {
        const b = await req.json().catch(() => ({}));
        const name = String(b.name || '').trim().toLowerCase();
        const pin = String(b.pin || '');
        if (!/^[a-zåäö0-9_-]{2,20}$/.test(name) || pin.length < 4 || pin.length > 64) {
          return json({ error: 'Namn 2–20 tecken (bokstäver/siffror), PIN minst 4 tecken.' }, 400);
        }
        const loginKey = 'login:' + name;
        if (await throttled(env, loginKey)) {
          return json({ error: 'För många misslyckade försök. Vänta 15 minuter och försök igen.' }, 429);
        }
        const u = await env.DB.prepare('SELECT * FROM users WHERE name = ?').bind(name).first();
        if (!u || !u.pin_hash.includes(':')) {
          await noteFail(env, loginKey);
          return json({ error: 'Fel namn eller PIN.' }, 401);
        }
        const [salt, hash] = u.pin_hash.split(':');
        if (await sha256hex(salt + pin) !== hash) {
          await noteFail(env, loginKey);
          return json({ error: 'Fel namn eller PIN.' }, 401);
        }
        await clearFails(env, loginKey);
        return json({ token: u.token, name });
      }

      // Koppla gammalt namn+PIN-konto till inloggad Firebase-användare.
      // Kräver JWT + det gamla kontots token (bevisar innehav utan att PIN skickas igen).
      if (path === '/link' && req.method === 'POST') {
        const t = (req.headers.get('Authorization') || '').replace(/^Bearer /, '');
        const claims = t.split('.').length === 3 ? await verifyFirebaseToken(t) : null;
        if (!claims) return json({ error: 'Inte inloggad.' }, 401);
        const b = await req.json().catch(() => ({}));
        const legacy = await env.DB.prepare('SELECT * FROM users WHERE token = ?').bind(String(b.legacyToken || '')).first();
        if (!legacy) return json({ error: 'Hittar inte det gamla kontot.' }, 404);
        if (legacy.firebase_uid === claims.sub) return json({ ok: true, name: legacy.name });
        if (legacy.firebase_uid) return json({ error: 'Kontot är redan kopplat till en annan inloggning.' }, 409);
        const current = await env.DB.prepare('SELECT * FROM users WHERE firebase_uid = ?').bind(claims.sub).first();
        if (current) {
          if (current.state && current.state !== '') return json({ error: 'Din nya inloggning har redan egna recept, kan inte koppla ihop automatiskt.' }, 409);
          await env.DB.prepare('DELETE FROM users WHERE id = ?').bind(current.id).run();
        }
        await env.DB.prepare('UPDATE users SET firebase_uid = ? WHERE id = ?').bind(claims.sub, legacy.id).run();
        return json({ ok: true, name: legacy.name });
      }

      if (path === '/name' && req.method === 'PUT') {
        const u = await userFromRequest(req, env);
        if (!u) return json({ error: 'Inte inloggad.' }, 401);
        const b = await req.json().catch(() => ({}));
        const name = String(b.name || '').trim().toLowerCase();
        if (!/^[a-zåäö0-9_-]{2,20}$/.test(name)) return json({ error: 'Namn 2–20 tecken (små bokstäver, siffror, - eller _).' }, 400);
        if (name === u.name) return json({ ok: true, name });
        // Namnet ger åtkomst till ICA-listan: är det ledigt (namnbyte, raderat konto) får ingen annan ta det
        if (ICA_ACCOUNTS.includes(name)) return json({ error: 'Namnet är upptaget.' }, 409);
        try {
          await env.DB.prepare('UPDATE users SET name = ? WHERE id = ?').bind(name, u.id).run();
        } catch (e) {
          return json({ error: 'Namnet är upptaget.' }, 409);
        }
        return json({ ok: true, name });
      }

      if (path === '/allas-recept' && req.method === 'GET') {
        const u = await userFromRequest(req, env);
        if (!u) return json({ error: 'Inte inloggad.' }, 401);
        const { results } = await env.DB.prepare('SELECT name, state FROM users').all();
        const out = [];
        for (const row of results) {
          if (!row.state) continue;
          let s;
          try { s = JSON.parse(row.state); } catch (e) { continue; }
          if (!s || !Array.isArray(s.recipes)) continue;
          for (const r of s.recipes) {
            if (isIndexable(r)) out.push({ ...sanitizeIndexed(r), owner: row.name });
          }
        }
        return json(out);
      }

      if (path === '/state') {
        const stateJson = (d, s = 200) => json(d, s, stateExtra);
        const u = await userFromRequest(req, env);
        if (!u) return stateJson({ error: 'Inte inloggad.' }, 401);
        if (req.method === 'GET') return stateJson({ state: u.state ? JSON.parse(u.state) : null, name: u.name, rev: await sha256hex(u.state) });
        if (req.method === 'PUT') {
          const body = await req.text();
          if (body.length > 262144) return stateJson({ error: 'För mycket data (max 256 kB).' }, 413);
          let s;
          try { s = JSON.parse(body); } catch (e) { return stateJson({ error: 'Ogiltig data.' }, 400); }
          if (!s || typeof s !== 'object' || !Array.isArray(s.recipes)) return stateJson({ error: 'Ogiltig data.' }, 400);
          const next = JSON.stringify(s), rev = new URL(req.url).searchParams.get('rev');
          let was = u.state;
          for (let tries = 1; ; tries++) {
            if (rev && rev !== await sha256hex(was)) return stateJson({ error: 'Kontot har ändrats på en annan enhet.' }, 409);
            const same = JSON.stringify(was ? JSON.parse(was).recipes : null) === JSON.stringify(s.recipes);
            try {
              await env.DB.batch([
                // json('x') är ett fel och rullar tillbaka hela satsen: state och index skrivs bara från det läge vi läste
                env.DB.prepare(`SELECT json(CASE WHEN state = ? THEN '1' ELSE 'x' END) FROM users WHERE id = ?`).bind(was, u.id),
                env.DB.prepare('UPDATE users SET state = ? WHERE id = ?').bind(next, u.id),
                ...(same ? [] : reindexStmts(env, u.id, s.recipes)),
              ]);
              break;
            } catch (e) {
              const now = await env.DB.prepare('SELECT state FROM users WHERE id = ?').bind(u.id).first();
              if (!now || now.state === was || tries === 3) throw e;
              was = now.state;
            }
          }
          return stateJson({ ok: true, rev: await sha256hex(next) });
        }
      }

      // Publika fliken: läser indexet, aldrig blobbarna. Mest sparade först.
      // Ingen inloggning krävs, publika recept ska synas för alla (bara Lägg till/spara kräver konto).
      // ponytail: LIMIT utan offset-paginering, riktig paginering när sajten närmar sig 200 publika recept.
      if (path === '/feed' && req.method === 'GET') {
        const { results } = await env.DB.prepare(
          `SELECT i.owner_id, i.saves_count, i.data, u.name AS owner FROM recipes_index i
           JOIN users u ON u.id = i.owner_id WHERE i.visibility = 'public'
           ORDER BY i.saves_count DESC, i.title LIMIT 200`).all();
        return json(results.map(rowRecipe));
      }

      if (path === '/friends-feed' && req.method === 'GET') {
        const u = await userFromRequest(req, env);
        if (!u) return json({ error: 'Inte inloggad.' }, 401);
        return json((await friendFeed(env.DB, u.id)).map(rowRecipe));
      }

      if (path === '/friends' || path.startsWith('/friends/') || path === '/friend-requests' || path.startsWith('/friend-requests/')) {
        return await handleFriends(req, env.DB, await userFromRequest(req, env), path);
      }

      const userRecipes = path.match(/^\/users\/(\d+)\/recipes$/);
      if (userRecipes && req.method === 'GET') {
        const u = await userFromRequest(req, env);
        if (!u) return json({ error: 'Inte inloggad.' }, 401);
        const ownerId = Number(userRecipes[1]);
        const owner = await env.DB.prepare('SELECT id, name FROM users WHERE id = ?').bind(ownerId).first();
        if (!owner) return json({ error: 'Användaren finns inte.' }, 404);
        const { results } = await env.DB.prepare(
          `SELECT i.owner_id, i.saves_count, i.data, u.name AS owner FROM recipes_index i
           JOIN users u ON u.id = i.owner_id
           WHERE i.visibility = 'public' AND i.owner_id = ?
           ORDER BY i.saves_count DESC, i.title LIMIT 200`).bind(ownerId).all();
        return json({
          owner: owner.name,
          ownerId,
          recipes: results.map(rowRecipe),
        });
      }

      if (path === '/groups' || path.startsWith('/groups/') || path.startsWith('/join/')) {
        return json({ error: 'Grupper har ersatts av vänner. Ladda om Grammat och öppna Vänner.' }, 410);
      }

      // Sparräknaren: registreras när "Lägg till i mina recept" trycks, PK gör dubbelsparning ofarlig.
      if (path === '/save' && (req.method === 'POST' || req.method === 'DELETE')) {
        const u = await userFromRequest(req, env);
        if (!u) return json({ error: 'Inte inloggad.' }, 401);
        const b = await req.json().catch(() => ({}));
        const ownerId = Number(b.ownerId), recipeId = String(b.recipeId || '');
        if (req.method === 'POST' && ownerId === u.id) return json({ error: 'Receptet är redan ditt.' }, 400);
        if (!Number.isInteger(ownerId) || !recipeId) return json({ error: 'Ogiltig data.' }, 400);
        const write = req.method === 'POST'
          ? env.DB.prepare('INSERT OR IGNORE INTO saves (user_id, owner_id, recipe_id) VALUES (?,?,?)').bind(u.id, ownerId, recipeId)
          : env.DB.prepare('DELETE FROM saves WHERE user_id = ? AND owner_id = ? AND recipe_id = ?').bind(u.id, ownerId, recipeId);
        // räknaren sätts från saves (sanningen), aldrig +1/-1: idempotent, kan inte driva
        const [, , row] = await env.DB.batch([
          write,
          env.DB.prepare(`UPDATE recipes_index SET saves_count =
            (SELECT COUNT(*) FROM saves WHERE owner_id = ? AND recipe_id = ?)
            WHERE owner_id = ? AND id = ?`).bind(ownerId, recipeId, ownerId, recipeId),
          env.DB.prepare('SELECT saves_count FROM recipes_index WHERE owner_id = ? AND id = ?').bind(ownerId, recipeId),
        ]);
        return json({ ok: true, saves: row.results[0] ? row.results[0].saves_count : 0 });
      }

      if (path === '/ica' && req.method === 'POST') {
        const u = await userFromRequest(req, env);
        if (!u) return json({ error: 'Inte inloggad.' }, 401);
        if (!ICA_ACCOUNTS.includes(u.name)) return json({ error: 'ICA-listan är inte kopplad till ditt konto.' }, 403);
        if (!env.ICA_LIST) return json({ error: 'ICA-listan är inte inkopplad.' }, 503);
        const b = await req.json().catch(() => ({}));
        const items = Array.isArray(b.items) && b.items.length && b.items.length <= 200 ? b.items : null;
        const valid = items && items.every(i => i && typeof i.name === 'string' && i.name.trim() && i.name.length <= 100 &&
          (i.quantity === undefined || (typeof i.quantity === 'number' && i.quantity > 0 && i.quantity <= 100000)) &&
          (i.unit === undefined || (typeof i.unit === 'string' && i.unit.length <= 12)));
        if (!valid) return json({ error: 'Ogiltig lista.' }, 400);
        try {
          return json({ added: await addToIca(items.map(i => ({ name: i.name.trim(), quantity: i.quantity, unit: i.unit })), env.ICA_LIST, env.DB, env) });
        } catch (e) {
          // Felet visas för Patrik och Julia, annars syns bara "Serverfel" när ICA ändrar något.
          return json({ error: e instanceof IcaError ? e.message : 'ICA svarade med fel: ' + e.message }, e instanceof IcaError ? 400 : 502);
        }
      }

      // GDPR: raderar all serverdata (user-rad, indexrader, sparningar åt båda håll).
      // Firebase-användaren raderas client-side (user.delete()).
      if (path === '/account' && req.method === 'DELETE') {
        const u = await userFromRequest(req, env);
        if (!u) return json({ error: 'Inte inloggad.' }, 401);
        await env.DB.batch([
          env.DB.prepare('DELETE FROM invites WHERE created_by = ? OR used_by = ? OR group_id IN (SELECT id FROM groups WHERE created_by = ?)').bind(u.id, u.id, u.id),
          env.DB.prepare('DELETE FROM group_members WHERE user_id = ? OR group_id IN (SELECT id FROM groups WHERE created_by = ?)').bind(u.id, u.id),
          env.DB.prepare('DELETE FROM groups WHERE created_by = ?').bind(u.id),
          env.DB.prepare('DELETE FROM friendships WHERE user_low = ? OR user_high = ?').bind(u.id, u.id),
          env.DB.prepare('DELETE FROM users WHERE id = ?').bind(u.id),
          env.DB.prepare('DELETE FROM recipes_index WHERE owner_id = ?').bind(u.id),
          env.DB.prepare('DELETE FROM saves WHERE user_id = ? OR owner_id = ?').bind(u.id, u.id),
          // användarens sparningar försvann: räkna om räknarna (sällsynt op, helt index ok)
          env.DB.prepare(`UPDATE recipes_index SET saves_count =
            (SELECT COUNT(*) FROM saves s WHERE s.owner_id = recipes_index.owner_id AND s.recipe_id = recipes_index.id)`),
        ]);
        return json({ ok: true });
      }
    } catch (e) {
      return json({ error: 'Serverfel.' }, 500, stateExtra);
    }
    return json({ error: 'Hittades inte.' }, 404, stateExtra);
  },
};
