// npm install --prefix backups/test-deps --no-save jsdom@29.1.1
// node test-ui.cjs (isolated DOM + real Worker and SQLite, no production requests)
const { JSDOM, VirtualConsole } = require('./backups/test-deps/node_modules/jsdom');
const { createTestDb } = require('./test-d1.cjs');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const tick = () => new Promise(resolve => setTimeout(resolve, 15));
async function until(check, label) {
  for (let i = 0; i < 150; i++) { if (check()) return; await tick(); }
  throw new Error('Timed out: ' + label);
}
(async () => {
  const { default: worker } = await import('./worker/worker.js');
  const { db, sqlite } = createTestDb();
  const errors = [];
  const windows = [];
  const recipe = (id, title, labels) => ({ id, title, portions: 2, course: 'huvudratt', labels, ingredients: [{name: 'pasta',amount: 200,unit: 'g',cat: 'skafferi'},{name: 'vetemjöl (special)',amount: 90,unit: 'g',cat: 'skafferi'}],steps:['Koka.'] });
  for (const [id, name, recipes] of [[1,'alice',[recipe('pasta','Alice pasta')]], [2,'bob',[recipe('pasta','Bob pasta',['snabbt'])]], [3,'grammat',[recipe('starter','Startrecept',['vegetariskt'])]]]) {
    sqlite.prepare('INSERT INTO users (id,name,pin_hash,token) VALUES (?,?,?,?)').run(id,name,'','test-only-session-' + id);
    await worker.fetch(new Request('https://test.invalid/state', {method:'PUT',headers:{Authorization:'Bearer test-only-session-' + id},body:JSON.stringify({recipes,selections:[],extras:[],checked:[],struck:{}})}),{DB:db});
  }
  const html = fs.readFileSync('index.html','utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g,'');
  async function open(user, hash, desktop) {
    const console = new VirtualConsole();
    console.on('jsdomError', error => errors.push(error.message));
    const dom = new JSDOM(html, {url:'https://test.invalid/' + hash,runScripts:'outside-only',pretendToBeVisual:true,virtualConsole:console});
    const w = dom.window;
    windows.push(w);
    let authCallback;
    w.confirm = () => true;
    w.alert = text => errors.push(text);
    w.matchMedia = () => ({matches:!!desktop,addEventListener() {}}); // jsdom 31 har egen matchMedia (1024 px bred): utan raden ritas datorvyn
    w.fetch = async (url, opts) => {
      if (url.startsWith('starter.json')) return Response.json([]);
      if (url.startsWith('nutrients.json')) return Response.json({});
      if (url.startsWith('guide.json')) return Response.json(JSON.parse(fs.readFileSync('guide.json','utf8')));
      assert.ok(url.startsWith('https://recept-api.buildapp.se/'));
      return worker.fetch(new Request(url, opts),{DB:db});
    };
    w.fb = {auth:{},onAuthStateChanged(auth, cb) { authCallback=cb; void cb(user ? {uid:'uid-' + user,email:'test@example.invalid',providerData:[{providerId:'password'}],getIdToken:async()=> 'test-only-session-' + user} : null); },signOut:async()=>authCallback(null)};
    await w.eval(fs.readFileSync('app.js','utf8'));
    await until(() => w.document.querySelector('#navUser').dataset.name === (user === 1 ? 'alice' : user === 2 ? 'bob' : ''), 'login');
    return w;
  }
  const text = w => w.document.querySelector('#view').textContent;
  const navigate = async (w, hash, selector) => {
    w.location.hash = hash;
    await tick(); // jsdom dispatches hashchange asynchronously.
    await until(() => w.document.querySelector(selector), 'navigate ' + hash);
  };
  const alice = await open(1, '#/allas');
  await until(() => text(alice).includes('Bob pasta'), 'public feed');
  assert.ok(!text(alice).includes('Alice pasta'), 'own recipe excluded from Allas');
  assert.ok(alice.document.querySelector('[data-add-allas="2|pasta"]'), 'same slug from another owner is addable');
  // Taggknappar överst i Allas recept: bara taggar som finns i listan, klick filtrerar, klick igen stänger av
  assert.deepEqual([...alice.document.querySelectorAll('[data-label-filter]')].map(b => b.dataset.labelFilter), ['vegetariskt', 'snabbt'], 'taggknappar i fast ordning överst i Allas recept');
  alice.document.querySelector('[data-label-filter="snabbt"]').click();
  await until(() => text(alice).includes('Bob pasta') && !text(alice).includes('Startrecept'), 'taggfilter visar bara matchande recept');
  assert.ok(alice.document.querySelector('[data-label-filter="snabbt"]').classList.contains('is-on'), 'vald tagg markeras');
  assert.ok(!text(alice).includes('Alice pasta'), 'egna recept är fortfarande gömda');
  alice.document.querySelector('[data-label-filter="snabbt"]').click();
  await until(() => text(alice).includes('Startrecept'), 'klick igen stänger av taggfiltret');
  await navigate(alice, '#/recept/1%7Cpasta', '[data-rstep]');
  assert.ok(!alice.document.querySelector('[data-add-allas]'), 'public own link cannot add a duplicate');
  alice.document.querySelector('[data-rstep="1"]').click();
  assert.ok(text(alice).includes('3 port'), 'own composite URL supports portion controls');
  alice.document.querySelector('[data-ing]').click();
  await until(() => JSON.parse(alice.localStorage.getItem('state')).struck.pasta?.length === 1, 'ingredient uses local recipe id');
  await navigate(alice, '#/konto', '#logout');
  const logout = alice.document.querySelector('#logout');
  assert.ok(logout.parentElement.previousElementSibling.textContent.includes('Inloggad som'), 'logout directly below identity');
  assert.ok(!text(alice).includes('namn + PIN'));
  assert.ok(text(alice).includes('JSON-fil'));
  let blob, filename;
  alice.URL.createObjectURL = value => {blob = value; return 'blob:test';};
  alice.URL.revokeObjectURL = () => {};
  alice.HTMLAnchorElement.prototype.click = function () {filename=this.download;};
  alice.document.querySelector('#exportBackup').click();
  assert.match(filename,/^grammat-backup-\d{4}-\d{2}-\d{2}\.json$/);
  assert.equal(blob.type,'application/json');
  const reader = new alice.FileReader();
  const backupText = await new Promise(resolve => {reader.onload=()=>resolve(reader.result);reader.readAsText(blob);});
  assert.equal(JSON.parse(backupText).state.recipes[0].title,'Alice pasta');
  assert.equal(alice.document.querySelector('[data-match="#/lista"]').textContent.trim(),'Lista');
  await navigate(alice, '#/lista', '.extra-form');
  assert.equal(alice.document.querySelector('h1').textContent,'Lista');

  await navigate(alice, '#/vanner', '#addFriend');
  await until(() => text(alice).includes('Inga vänner ännu'), 'empty friends state');
  alice.document.querySelector('#addFriend').click();
  let input=alice.document.querySelector('#friendName'); input.value='alice'; input.dispatchEvent(new alice.Event('input'));
  alice.document.querySelector('#friendForm').dispatchEvent(new alice.Event('submit',{bubbles:true,cancelable:true}));
  await until(() => alice.document.querySelector('#friendError').textContent.includes('Du kan inte lägga till dig själv'), 'request error visible in sheet');
  assert.equal(alice.document.querySelector('#friendError').hidden, false);
  input=alice.document.querySelector('#friendName'); input.value='bob'; input.dispatchEvent(new alice.Event('input'));
  alice.document.querySelector('#friendForm').dispatchEvent(new alice.Event('submit',{bubbles:true,cancelable:true}));
  await until(() => text(alice).includes('Väntar på svar'),'request outgoing');
  assert.equal(alice.document.querySelector('#sheet').hidden, true, 'sheet closes after request');
  assert.ok(!text(alice).includes('Bob pasta'), 'pending does not show recipes');
  const bob=await open(2,'#/vanner');
  await until(() => bob.document.querySelector('[data-accept-friend]'),'request incoming');
  bob.document.querySelector('[data-accept-friend]').click();
  await until(() => text(bob).includes('Alice pasta'),'recipient feed after accept');
  await navigate(alice,'#/','.view-head');
  await navigate(alice,'#/vanner','#addFriend'); // fliken laddas om vid varje besök, ingen Uppdatera-knapp
  await until(() => text(alice).includes('Bob pasta'),'sender feed after revisit');
  assert.ok(text(alice).includes('bob · 1'), 'friends recipes grouped per friend');
  // Desktop (AP8): samma data som numrerade rader med register, inga mobilrader.
  const wide=await open(2,'#/vanner',true);
  await until(() => wide.document.querySelector('#toc-van-1 .toc-row'),'desktop friends section per friend');
  assert.ok(wide.document.querySelector('#toc-van-1').textContent.includes('Alice pasta'));
  assert.equal(wide.document.querySelector('[data-toc="van-1"]').textContent,'alice1','register row per friend with count');
  assert.ok(wide.document.querySelector('.toc-side #addFriend') && wide.document.querySelector('#toc-friends [data-remove-friend]'),'add friend in sidebar, friend list in main');
  assert.equal(wide.document.querySelectorAll('.prow, .rcard').length,0,'no mobile rows on desktop');
  await navigate(wide,'#/allas','.toc[data-filter]');
  await until(() => wide.document.querySelector('[data-toc="huvudratt"]'),'desktop Allas register');
  // bob ser inte sitt eget recept i Allas, så bara startreceptets tagg blir knapp
  assert.deepEqual([...wide.document.querySelectorAll('.toc-side [data-label-filter]')].map(b => b.dataset.labelFilter), ['vegetariskt'],'taggknappar överst i sidopanelen på desktop');
  wide.document.querySelector('.toc-side [data-label-filter="vegetariskt"]').click();
  await until(() => text(wide).includes('Startrecept') && !text(wide).includes('Alice pasta'),'taggfilter på desktop');
  wide.document.querySelector('.toc-side [data-label-filter="vegetariskt"]').click();
  await until(() => text(wide).includes('Alice pasta'),'taggfiltret stängs av på desktop');
  wide.document.querySelector('[data-toc="huvudratt"]').click();
  assert.deepEqual([...wide.document.querySelectorAll('.toc-h')].map(h => h.textContent),['Huvudrätt'],'register filters Allas to one section');
  assert.ok(wide.document.querySelector('[data-toc="huvudratt"]').classList.contains('is-on'));
  await navigate(wide,'#/','.toc-row [data-toggle-list]');
  wide.document.querySelector('[data-toggle-list]').click();
  assert.deepEqual([...wide.document.querySelectorAll('.toc-h')].map(h => h.textContent),['I listan'],'listed recipe moves to I listan, not duplicated');
  const add=alice.document.querySelector('[data-add-allas="2|pasta"]');
  add.click(); add.click();
  assert.equal(JSON.parse(alice.localStorage.getItem('state')).recipes.length,2,'double click saves only once');
  assert.equal(JSON.parse(alice.localStorage.getItem('state')).recipes[1].src.owner,2,'same slug retains correct provenance');
  alice.document.querySelector('[data-remove-allas="2|pasta"]').click();
  assert.equal(JSON.parse(alice.localStorage.getItem('state')).recipes.length,1,'✓ removes the saved copy');
  alice.document.querySelector('#toast .toast-action').click();
  assert.deepEqual(JSON.parse(alice.localStorage.getItem('state')).recipes.map(r => r.src?.owner),[undefined,2],'Ångra restores the saved copy in place');
  await navigate(alice,'#/recept/2%7Cpasta','.rv-top');
  assert.ok(!alice.document.querySelector('[data-add-allas]'),'saved public detail cannot add twice');
  await navigate(alice,'#/vanner','#addFriend');
  await until(()=>alice.document.querySelector('[data-remove-friend]'),'friend ready');
  alice.document.querySelector('[data-remove-friend]').click();
  await until(()=>!text(alice).includes('Bob pasta') && text(alice).includes('Vännen har tagits bort.'),'remove friend');
  assert.equal(JSON.parse(alice.localStorage.getItem('state')).recipes.length,2,'friend removal retains saved copy');
  const invited=await open(null,'#/hej/bob');
  await until(() => text(invited).includes('bob bjöd in dig'), 'invite page');
  await until(() => text(invited).includes('Bob pasta'), 'inviter public recipes visible without account');
  assert.equal(invited.sessionStorage.getItem('grammat:invite'), 'bob', 'inviter remembered for after login');
  const guest=await open(null,'#/konto');
  assert.ok(!text(guest).includes('namn + PIN'));
  assert.ok(guest.document.querySelector('#emailForm'));
  await navigate(guest,'#/join/ABCD1234','a[href="#/vanner"]');
  assert.ok(text(guest).includes('gamla gruppinbjudan'));
  await navigate(guest,'#/vanner','a[href="#/konto"]');
  assert.ok(text(guest).includes('Logga in för att lägga till vänner'));
  await navigate(guest,'#/guide','.gtable tbody th a'); // guiden är publik, sous vide förvalt, tabeller
  assert.match(guest.document.querySelector('a.gwarn').getAttribute('href'),/^#\/guide\/sousvide\//,'Se säkerhet är en länk till kortet');
  assert.ok(guest.document.querySelector('.gsrcs a[href^="https://"]'),'källor länkas');
  assert.ok(guest.document.querySelector('.nav a[data-match="#/guide"]').classList.contains('active'));
  await navigate(guest,'#/guide/styckning/not','.gsvg .greg'); // gammal adress fungerar
  await navigate(guest,'#/guide/ugn','.gtable');
  await navigate(guest,'#/guide/kottbitar/not','.gsvg .greg');
  const firstCut=guest.document.querySelector('.gpart').getAttribute('href');
  await navigate(guest,firstCut,'.gcut');
  assert.ok(guest.document.querySelector('.gpart.is-on'),'vald del markerad');
  await navigate(guest,'#/guide/matt','#convOut .gconv');
  const amt=guest.document.querySelector('#convAmount'); amt.value='2'; amt.dispatchEvent(new guest.Event('input'));
  assert.match(guest.document.querySelector('#convOut').textContent,/\d/,'omvandlingen ger siffror');
  // Receptrad till måttomvandlingen: vara med känd densitet får en förifylld länk, raden stryks inte av den
  const conv2=await open(2,'#/recept/pasta');
  await until(() => conv2.document.querySelector('.ing-conv'),'länk till måttomvandlingen');
  assert.deepEqual([...conv2.document.querySelectorAll('.ing-conv')].map(a => a.getAttribute('href')),['#/guide/matt/90g/vetemjol'],'bara varan med densitet länkas');
  conv2.document.querySelector('[data-rstep="1"]').click();
  assert.equal(conv2.document.querySelector('.ing-conv').getAttribute('href'),'#/guide/matt/135g/vetemjol','länken följer portionerna');
  conv2.document.querySelector('.ing-conv').dispatchEvent(new conv2.MouseEvent('click',{bubbles:true,cancelable:true}));
  await tick();
  assert.ok(!JSON.parse(conv2.localStorage.getItem('state')).struck.pasta,'länken stryker inte raden');
  await navigate(conv2,'#/guide/matt/135g/vetemjol','#convOut .gconv');
  assert.equal(conv2.document.querySelector('#convAmount').value,'135');
  assert.equal(conv2.document.querySelector('#convUnit').value,'g');
  assert.equal(conv2.document.querySelector('#convIng').value,'vetemjol');
  assert.match(conv2.document.querySelector('#convOut').textContent,/2,25\s*deciliter/,'135 g vetemjöl är 2,25 dl');
  assert.equal(conv2.location.hash,'#/guide/matt','adressen städas så egna ändringar inte skrivs över');
  // Egen kategori: byt namn och ta bort i alla recept från rubriken i Mina recept, med ångra
  await worker.fetch(new Request('https://test.invalid/state',{method:'PUT',headers:{Authorization:'Bearer test-only-session-2'},body:JSON.stringify({recipes:[{...recipe('pasta','Bob pasta'),tags:['Vardag']},{...recipe('soppa','Bob soppa'),tags:['vardag','Jul']}],selections:[],extras:[],checked:[],struck:{}})}),{DB:db});
  const cat=await open(2,'#/');
  await until(() => cat.document.querySelector('[data-tag-edit="Vardag"]'),'egen kategori har Ändra');
  const tagsOf=() => JSON.parse(cat.localStorage.getItem('state')).recipes.map(r => r.tags);
  cat.document.querySelector('[data-tag-edit="Vardag"]').click();
  assert.equal(cat.document.querySelector('#tagName').value,'Vardag');
  cat.document.querySelector('#tagName').value='Snabbt, x';
  cat.document.querySelector('#tagForm').dispatchEvent(new cat.Event('submit',{bubbles:true,cancelable:true}));
  assert.deepEqual(tagsOf(),[['Snabbt'],['Snabbt','Jul']],'namnet byts i alla recept, oavsett skiftläge');
  assert.equal(cat.document.querySelector('#sheet').hidden,true);
  assert.ok(cat.document.querySelector('[data-tag-edit="Snabbt"]') && !cat.document.querySelector('[data-tag-edit="Vardag"]'),'rubriken följer med');
  cat.document.querySelector('#toast .toast-action').click();
  assert.deepEqual(tagsOf(),[['Vardag'],['vardag','Jul']],'Ångra återställer');
  cat.document.querySelector('[data-tag-edit="Jul"]').click();
  cat.document.querySelector('#tagRemove').click();
  assert.deepEqual(tagsOf(),[['Vardag'],['vardag']],'kategorin tas bort, recepten finns kvar');
  cat.document.querySelector('[data-tag-edit="Vardag"]').click();
  cat.document.querySelector('#tagForm').dispatchEvent(new cat.Event('submit',{bubbles:true,cancelable:true}));
  assert.deepEqual(tagsOf(),[['Vardag'],['vardag']],'oförändrat namn ändrar inget');
  // Direktlänk till någon annans recept i ett nytt fönster: flödet hämtas, inte "Receptet finns inte."
  const direct=await open(null,'#/recept/2%7Cpasta');
  await until(()=>text(direct).includes('Bob pasta'),'direktlänk till publikt recept');
  assert.ok(direct.document.querySelector('.rv-top a').textContent.includes('Allas recept'),'tillbaka leder till Allas recept');
  const directCook=await open(null,'#/recept/2%7Cpasta/laga/1');
  await until(()=>text(directCook).includes('Koka.'),'direktlänk till köksläget');
  await tick();
  assert.deepEqual(errors,[]);
  for (const w of windows) w.close();
  sqlite.close();
  console.log('PASS: DOM flows for two accounts, accept/remove, recipe ownership/collisions, duplicate guard, logout placement, JSON download, Handla and old-login removal');
})().catch(error => {console.error(error);process.exit(1);});
