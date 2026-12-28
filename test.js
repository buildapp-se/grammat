// ponytail: minsta möjliga check av summering/skalning - körs med: node test.js
const assert = require('assert');
const fs = require('fs');
const { ingLabel, stepIngredients, aggregate, fmtNum, fmtItem, icaItems, fmtIngredient, recipeAsText, spiceHint, parseImport, normalizeState, makeBackup, safeUrl, nutritionPerPortion, COURSES, normalizeCourse, normTags, normLabels, dedupeAllas, matchesQuery, stepTimers, timerNotice, labelsIn, matchesLabel } = require('./app.js');

const recipes = JSON.parse(fs.readFileSync(__dirname + '/starter.json', 'utf8'));

// 1. Summering över två recept: vitlök finns i både köttfärssås (20 g) och kebab (5 g)
let items = aggregate(recipes, [{ id: 'kottfarssas', portions: 6 }, { id: 'kebab', portions: 6 }]);
const vitlok = items.find(i => i.key === 'vitlök');
assert.strictEqual(vitlok.amount, 25, 'vitlök ska summeras till 25 g');
assert.strictEqual(vitlok.count, 5, 'vitlök ~5 klyftor');
assert.strictEqual(vitlok.sources.length, 2, 'två källrecept');
const olivolja = items.find(i => i.key === 'olivolja');
assert.strictEqual(olivolja.amount, 170, 'olivolja 100+70 ml');

// 2. Skalning: veg-lasagne 16 -> 4 portioner = fjärdedel
items = aggregate(recipes, [{ id: 'veg-lasagne', portions: 4 }]);
assert.strictEqual(items.find(i => i.key === 'lasagneplattor').amount, 250, 'lasagneplattor 1000/4');
assert.strictEqual(items.find(i => i.key === 'riven ost').amount, 65, 'riven ost (160+100)/4');

// 3. skipList: vatten ska inte hamna i listan
assert.ok(!items.find(i => i.key === 'vatten'), 'vatten utesluts');

// 3b. struck: bockade ingredienser (har hemma/redan i grytan) utesluts per recept
items = aggregate(recipes, [{ id: 'kottfarssas', portions: 6 }, { id: 'kebab', portions: 6 }], { kottfarssas: ['vitlök'] });
assert.strictEqual(items.find(i => i.key === 'vitlök').amount, 5, 'bara kebabens vitlök kvar');
items = aggregate(recipes, [{ id: 'kottfarssas', portions: 6 }], { kottfarssas: ['vitlök'] });
assert.ok(!items.find(i => i.key === 'vitlök'), 'helt bockad vara försvinner ur listan');

// 4. efter smak: svartpeppar i veg-lasagne saknar mängd
const peppar = items.find(i => i.key === 'svartpeppar');
assert.strictEqual(fmtItem(peppar), 'efter smak');

// 5. svenskt talformat
assert.strictEqual(fmtNum(1234), '1 235', 'avrundas till närmsta 5, tusentalsmellanslag');
assert.strictEqual(fmtNum(2.5), '2,5', 'decimalkomma');

// 6. AI-import: kodstaket + prat runt JSON ska tolereras, fält normaliseras, alltid array tillbaka
const aiSvar = 'Här är receptet!\n```json\n{"title":"Testgryta","portions":4,"ingredients":[{"name":"Gul Lök ","amount":110,"unit":"g","count":1,"cat":"grönt"},{"name":"salt","toTaste":true,"cat":"felkategori"},{"name":"vatten","amount":500,"unit":"ml","skipList":true,"cat":"övrigt"}],"steps":["Koka.",""]}\n```';
const [imp, ...rest] = parseImport(aiSvar, ['testgryta']);
assert.strictEqual(rest.length, 0, 'enstaka objekt ger array med ett recept');
assert.strictEqual(imp.id, 'testgryta-2', 'krockande id får suffix');
assert.strictEqual(imp.ingredients[0].name, 'Gul Lök', 'namn trimmas');
assert.strictEqual(imp.ingredients[1].cat, 'övrigt', 'okänd kategori faller tillbaka');
assert.strictEqual(imp.ingredients[1].toTaste, true);
assert.strictEqual(imp.ingredients[2].skipList, true);
assert.strictEqual(imp.steps.length, 1, 'tomma steg filtreras');
assert.strictEqual(imp.course, 'huvudratt', 'saknad/okänd course faller tillbaka till huvudratt');
assert.throws(() => parseImport('inget json här', []), /Hittar ingen JSON/);
assert.throws(() => parseImport('{"portions":4}', []), /title/);

// 6b. AI-import av flera recept i en array: id-krock inom batchen, allt eller inget vid fel
const ing = '[{"name":"pasta","amount":200,"unit":"g","cat":"skafferi"}]';
const multi = parseImport(`Här! [{"title":"Soppa","ingredients":${ing}},{"title":"Soppa","ingredients":${ing}}]`, []);
assert.strictEqual(multi.length, 2, 'två recept läses in');
assert.strictEqual(multi[0].id, 'soppa');
assert.strictEqual(multi[1].id, 'soppa-2', 'id-krock inom samma inklistring får suffix');
assert.throws(() => parseImport(`[{"title":"Ok","ingredients":${ing}},{"portions":4}]`, []), /Recept 2: .*title/, 'fel pekar ut vilket recept, inget importeras');
assert.throws(() => parseImport('[]', []), /tom/);
const [medHakar] = parseImport(`prat [med hakar] i {"title":"Hak","ingredients":${ing}} slutet]`, []);
assert.strictEqual(medHakar.id, 'hak', 'hakparenteser i prat runt ett objekt lurar inte tolkningen');

// 7. Backup: wrapper + rå state tolereras, trasiga/okända fält normaliseras
assert.strictEqual(safeUrl('javascript:alert(1)'), '', 'osäkra käll-länkar stoppas');
assert.ok(!fs.readFileSync(__dirname + '/app.js', 'utf8').includes('href="${esc(r.source)}"'), 'Källa-länken går genom safeUrl, flödets recept är främmande data');
const backup = makeBackup({
  recipes: [{
    id: 'test',
    title: 'Backuprecept',
    portions: 2,
    source: 'javascript:alert(1)',
    ingredients: [{ name: 'pasta', amount: 200, unit: 'g', cat: 'skafferi' }],
    steps: ['Koka.'],
  }],
  selections: [{ id: 'test', portions: 2 }, { id: 'saknas', portions: 4 }],
  extras: [{ id: 1, text: 'mjölk' }],
  checked: ['pasta'],
  struck: { test: ['pasta'], saknas: ['x'], trasig: 'inte en array' },
});
const restored = normalizeState(backup);
assert.strictEqual(restored.recipes.length, 1, 'backup wrapper läses');
assert.deepStrictEqual(restored.struck, { test: ['pasta'] }, 'struck utan recept eller med trasigt format filtreras');
assert.deepStrictEqual(normalizeState({ recipes: [] }).struck, {}, 'gammal state utan struck får tomt objekt');
assert.strictEqual(restored.recipes[0].source, '', 'osäker källa följer inte med backup');
assert.strictEqual(restored.recipes[0].course, 'huvudratt', 'saknad course i backup faller tillbaka till huvudratt');
assert.ok(COURSES.includes('sas'), 'såser & röror finns som course');
assert.strictEqual(normalizeCourse('testa'), 'testa', 'Att testa är en egen course');
assert.strictEqual(restored.selections.length, 1, 'val utan recept filtreras');
assert.strictEqual(normalizeState(restored).extras[0].text, 'mjölk', 'rå state kan också återställas');

// 8. Näringsvärde per portion: skalning, efter smak-uteslutning, saknad data flaggas
const testNutrients = { 'lök': { kcal: 40, protein: 1, carbs: 9, fat: 0.1 }, 'salt': { kcal: 0, protein: 0, carbs: 0, fat: 0 } };
const testRecipe = { portions: 2, ingredients: [
  { name: 'lök', amount: 200 },
  { name: 'salt', toTaste: true },
  { name: 'okänd ingrediens', amount: 100 },
] };
const nutr = nutritionPerPortion(testRecipe, testNutrients);
assert.strictEqual(nutr.kcal, 40, 'lök 200 g à 40 kcal/100g delat på 2 portioner = 40 kcal/portion');
assert.deepStrictEqual(nutr.missing, ['okänd ingrediens'], 'okänd ingrediens flaggas, efter smak räknas inte som saknad');

// 9. spiceHint: krm/tsk/msk-gissning för ovägda kryddor, bara för skafferi under 30 g utan count
assert.strictEqual(spiceHint(2, 'g', 'skafferi'), '2 krm');
assert.strictEqual(spiceHint(10, 'g', 'skafferi'), '2 tsk');
assert.strictEqual(spiceHint(30, 'g', 'skafferi'), '2 msk');
assert.strictEqual(spiceHint(50, 'g', 'skafferi'), '', 'för stor mängd, ingen gissning');
assert.strictEqual(spiceHint(5, 'g', 'grönt'), '', 'bara skafferi');
assert.strictEqual(spiceHint(5, 'ml', 'skafferi'), '', 'bara g, redan volym i ml');
assert.strictEqual(fmtIngredient({ amount: 3, unit: 'g', cat: 'skafferi' }, 1), '3 g (~3 krm)');
assert.strictEqual(fmtIngredient({ amount: 220, unit: 'g', count: 2, countUnit: 'st', cat: 'grönt' }, 1), '220 g (~2 st)', 'count vinner över spiceHint');

// 10. Allas recept: startpaket-id:n filtreras bort, ägarnamn visas på andras recept
const allasList = [
  { id: 'starter-1', title: 'Redan i startpaketet', owner: 'julia' },
  { id: 'unik', title: 'Bara julias', owner: 'julia' },
  { id: 'kollision', title: 'Kollision A', owner: 'julia' },
  { id: 'kollision', title: 'Kollision B', owner: 'hans' },
];
const others = dedupeAllas(allasList, ['starter-1']);
assert.strictEqual(others.length, 3, 'startpaket-id filtreras bort');
assert.strictEqual(others.find(r => r.id === 'unik')._ownerLabel, 'julia', 'ägaretikett visas alltid för andras recept');
assert.strictEqual(others.find(r => r.id === 'unik')._idCollision, false, 'unik slug flaggas inte som krock');
assert.strictEqual(others.find(r => r.owner === 'julia' && r.id === 'kollision')._ownerLabel, 'julia', 'ägaretikett vid krock');
assert.strictEqual(others.find(r => r.owner === 'hans')._ownerLabel, 'hans', 'ägaretikett vid krock');
assert.strictEqual(others.find(r => r.owner === 'hans')._idCollision, true, 'slug-krock flaggas');
assert.strictEqual(normalizeCourse('Huvudrätt'), 'huvudratt', 'visningsetikett som course normaliseras till huvudratt');
assert.strictEqual(normalizeCourse('huvudratt'), 'huvudratt', 'giltig course behålls');

// 10b. private + src överlever normalisering (sync/backup), skräp-src slängs
const privState = normalizeState({ recipes: [
  { id: 'hemlis', title: 'Hemlis', private: true, ingredients: [{ name: 'pasta', amount: 200, unit: 'g', cat: 'skafferi' }] },
  { id: 'sparad', title: 'Sparad', src: { owner: 3, id: 'original' }, ingredients: [{ name: 'pasta', amount: 200, unit: 'g', cat: 'skafferi' }] },
  { id: 'trasig-src', title: 'Trasig', src: { owner: 'inte-ett-tal' }, ingredients: [{ name: 'pasta', amount: 200, unit: 'g', cat: 'skafferi' }] },
] });
assert.strictEqual(privState.recipes[0].private, true, 'private överlever normalisering');
assert.strictEqual(privState.recipes[1].private, undefined, 'private smittar inte');
assert.deepStrictEqual(privState.recipes[1].src, { owner: 3, id: 'original' }, 'src överlever normalisering');
assert.strictEqual(privState.recipes[2].src, undefined, 'trasig src slängs');

// 11. Kopiera recept: ren text för sms/texteditor, inte JSON
const copyRecipe = {
  title: 'Testpasta',
  portions: 2,
  source: 'https://example.com/recept',
  ingredients: [
    { name: 'pasta', amount: 200, unit: 'g', cat: 'skafferi' },
    { name: 'salt', toTaste: true, cat: 'skafferi', group: 'Sås' },
  ],
  steps: ['Koka pastan.', 'Blanda med såsen.'],
};
assert.strictEqual(recipeAsText(copyRecipe, 4), [
  'Testpasta',
  '',
  '4 portioner',
  '',
  'Ingredienser',
  '- pasta: 400 g',
  '',
  'Sås',
  '- salt: efter smak',
  '',
  'Gör så här',
  '1. Koka pastan.',
  '2. Blanda med såsen.',
  '',
  'Källa',
  'https://example.com/recept',
].join('\n'), 'kopierat recept är läsbar ren text');

// Serverns saneringsgräns: en rå PUT (curl, utan klientens normalizeState) får inte
// lägga aktiv HTML i publika flödet via portions/unit.
import('./worker/worker.js').then(({ sanitizeIndexed }) => {
  const hostile = sanitizeIndexed({
    id: 'x', title: 'x', portions: '<img src=x onerror=alert(1)>', course: 'skräp',
    ingredients: [{ name: 'salt', unit: '<script>alert(1)</script>' }],
  });
  assert.strictEqual(hostile.portions, 4, 'portions tvingas till tal');
  assert.strictEqual(hostile.ingredients[0].unit, 'g', 'unit tvingas till g/ml');
  assert.strictEqual(hostile.course, 'huvudratt', 'okänd course normaliseras');
  assert.strictEqual(sanitizeIndexed({ portions: 6.4, ingredients: [{ unit: 'ml' }] }).portions, 6, 'giltiga portions behålls');
  assert.strictEqual(sanitizeIndexed({ tags: ['Hemligt'], ingredients: [] }).tags, undefined, 'egna kategorier når aldrig publika indexet');
  assert.strictEqual(sanitizeIndexed({ source: 'javascript:alert(1)', ingredients: [] }).source, '', 'osäker käll-länk stoppas i publika indexet');
  assert.strictEqual(sanitizeIndexed({ source: 'https://example.com/recept', ingredients: [] }).source, 'https://example.com/recept', 'giltig käll-länk behålls');
// 12. Sök: titel eller ingrediens, skiftlägesokänsligt, tom fras matchar allt
assert.ok(matchesQuery(recipes[0], ''), 'tom sökning matchar');
assert.strictEqual(recipes.filter(r => matchesQuery(r, 'VITLÖK')).length >= 2, true, 'ingrediens-sök hittar minst köttfärssås och kebab');
assert.ok(recipes.some(r => r.id === 'veg-lasagne' && matchesQuery(r, 'lasagne')), 'titel-sök');
assert.ok(!matchesQuery(recipes[0], 'xyzzy'), 'ingen träff');

// 14. Böjning: ett recept med en ingrediens
assert.strictEqual(ingLabel(1), '1 ingrediens');
assert.strictEqual(ingLabel(15), '15 ingredienser');

// 15. Köksläget: ingredienser som nämns i ett steg, hela namn eller ordstam med ordgräns
const cookIngs = [{ name: 'gul lök' }, { name: 'vitlök' }, { name: 'räkor, avrunna' }, { name: 'mango (fryst)' }, { name: 'salt' }];
assert.deepStrictEqual(stepIngredients('Fräs löken och vitlöken', cookIngs).map(i => i.name), ['gul lök', 'vitlök']);
assert.deepStrictEqual(stepIngredients('Lägg i räkorna och mangon', cookIngs).map(i => i.name), ['räkor, avrunna', 'mango (fryst)']);
assert.deepStrictEqual(stepIngredients('Servera.', cookIngs), [], 'inget nämnt ger tom lista');

// 13. Timer ur stegtext: min och tim, intervall ger övre gränsen, dubbletter bort, sekunder ignoreras
assert.deepStrictEqual(stepTimers('Koka i 20 min, rör om'), [{ label: '20 min', minutes: 20 }]);
assert.deepStrictEqual(stepTimers('Låt vila 1 tim i kylen'), [{ label: '1 tim', minutes: 60 }]);
assert.deepStrictEqual(stepTimers('Sjud 10-15 minuter').map(t => t.minutes), [15]);
assert.deepStrictEqual(stepTimers('Stek 2 min per sida, 2 min till').length, 1, 'dubblett bort');
assert.deepStrictEqual(stepTimers('Vispa 30 sek'), [], 'sekunder ignoreras');
assert.deepStrictEqual(stepTimers('Servera med 200 g ris'), [], 'gram är ingen tid');

// 13b. Timer i bakgrundsflik: systemnotis när fliken är dold och tillstånd finns, annars inte
assert.deepStrictEqual(timerNotice('20 min', 'hidden', 'granted'), { title: 'Grammat', body: '20 min är klar' }, 'dold flik + beviljad notis ger systemnotis');
assert.strictEqual(timerNotice('20 min', 'visible', 'granted'), null, 'synlig flik: ljud och röd bricka räcker');
assert.strictEqual(timerNotice('20 min', 'hidden', 'denied'), null, 'nekat tillstånd ger ingen notis');
assert.strictEqual(timerNotice('20 min', 'hidden', 'default'), null, 'obesvarat tillstånd ger ingen notis');

  console.log('Alla test OK');
});
// Egna kategorier: trimmas, dubbletter oavsett skiftläge bort, överlever backup
assert.deepStrictEqual(normTags(' Vardag, vardag ,,Julbord'), ['Vardag', 'Julbord'], 'kommasträng normaliseras');
assert.deepStrictEqual(normTags([1, 'Fest']), ['Fest'], 'icke-strängar bort');
assert.deepStrictEqual(normalizeState({ recipes: [{ title: 'T', ingredients: [{ name: 'salt' }], tags: ['Fest'] }] }).recipes[0].tags, ['Fest'], 'taggar överlever normalizeState');
assert.ok(matchesQuery({ title: 'x', ingredients: [], tags: ['Julbord'] }, 'julb'), 'sök träffar egen kategori');
// Taggar: fast lista, okända bort, följer med import och backup, sökbara
assert.deepStrictEqual(normLabels(['snabbt', 'hackat', 'vegetariskt']), ['vegetariskt', 'snabbt'], 'bara kända taggar, i listans ordning');
assert.deepStrictEqual(parseImport('{"title":"T","labels":["veganskt","x"],"ingredients":[{"name":"salt"}]}', [])[0].labels, ['veganskt'], 'import behåller kända taggar');
assert.deepStrictEqual(normalizeState({ recipes: [{ title: 'T', ingredients: [{ name: 'salt' }], labels: ['fest'] }] }).recipes[0].labels, ['fest'], 'taggar överlever backup');
assert.ok(matchesQuery({ title: 'x', ingredients: [], labels: ['vegetariskt'] }, 'vegetar'), 'sök hittar tagg');
// Taggfilter överst i Allas recept: knappar för taggarna i listan i fast ordning, filtret väljer vilka recept som visas
assert.deepStrictEqual(labelsIn([{ labels: ['snabbt'] }, { labels: ['vegetariskt', 'snabbt'] }, {}]), ['vegetariskt', 'snabbt'], 'taggar i listan i fast ordning');
assert.deepStrictEqual(labelsIn([{ labels: ['påhittad', 'fest'] }, {}]), ['fest'], 'okända taggar ger ingen knapp');
assert.deepStrictEqual(labelsIn([]), [], 'tom lista ger inga knappar');
assert.ok(matchesLabel({ labels: ['snabbt'] }, null), 'inget filter visar alla');
assert.ok(matchesLabel({ labels: ['snabbt'] }, 'snabbt'), 'träff på vald tagg');
assert.ok(!matchesLabel({ labels: ['snabbt'] }, 'veganskt'), 'recept utan taggen visas inte');
assert.ok(!matchesLabel({}, 'snabbt'), 'recept utan taggar visas inte vid filter');
assert.strictEqual(COURSES[0], 'testa', 'Att testa står först');
// Egen kategori: byta namn och ta bort i alla recept på en gång
{
  const { renameTag } = require('./app.js');
  const rs = [{ id: 'a', tags: ['Vardag', 'Jul'] }, { id: 'b', tags: ['vardag'] }, { id: 'c', tags: ['Jul'] }, { id: 'd' }];
  const changed = renameTag(rs, 'Vardag', 'Snabbt');
  assert.deepStrictEqual(rs.map(r => r.tags), [['Snabbt', 'Jul'], ['Snabbt'], ['Jul'], undefined], 'byter namn oavsett skiftläge, rör inget annat');
  assert.deepStrictEqual(changed.map(([r, old]) => [r.id, old]), [['a', ['Vardag', 'Jul']], ['b', ['vardag']]], 'gamla tags för ångra');
  renameTag(rs, 'Snabbt', 'Jul');
  assert.deepStrictEqual(rs.map(r => r.tags), [['Jul'], ['Jul'], ['Jul'], undefined], 'slås ihop med befintlig kategori utan dubblett');
  rs[0].tags = ['Jul', 'Fest'];
  renameTag(rs, 'jul', '');
  assert.deepStrictEqual(rs.map(r => 'tags' in r ? r.tags : null), [['Fest'], null, null, null], 'tar bort kategorin, tomt fält stryks');
  assert.deepStrictEqual(renameTag(rs, 'finns inte', 'x'), [], 'okänd kategori ändrar inget');
}
import('./worker/worker.js').then(({ sanitizeIndexed }) => {
  assert.deepStrictEqual(sanitizeIndexed({ labels: ['vegetariskt', '<img onerror=x>'], ingredients: [] }).labels, ['vegetariskt'], 'workern vitlistar taggar');
});

// Guide: måttomvandling
{
  const { parseAmount, fmtAmount, convertUnit, cToF, fToC } = require('./app.js');
  assert.strictEqual(parseAmount('1,5'), 1.5);
  assert.strictEqual(parseAmount('1 1/2'), 1.5);
  assert.strictEqual(parseAmount('3/4'), 0.75);
  assert.throws(() => parseAmount('abc'));
  assert.throws(() => parseAmount(''));
  assert.strictEqual(fmtAmount(236.588), '237');
  assert.strictEqual(fmtAmount(1.4786), '1,48');
  assert.strictEqual(fmtAmount(12500), '12 500');
  const dl = { ml: 100 }, msk = { ml: 15 }, g = { g: 1 }, cup = { ml: 236.588 };
  assert.strictEqual(convertUnit(1, dl, msk), 100 / 15);
  assert.strictEqual(fmtAmount(convertUnit(1, cup, dl)), '2,37');
  assert.strictEqual(convertUnit(2, dl, g, 60), 120, '2 dl vetemjöl = 120 g');
  assert.strictEqual(convertUnit(120, g, dl, 60), 2, 'och tillbaka');
  assert.throws(() => convertUnit(1, dl, g), 'volym till vikt utan densitet kastar');
  assert.strictEqual(cToF(180), 356);
  assert.strictEqual(fToC(212), 100);
}

// Guide: datakontroll av guide.json (svensk text, kopplingar, enheter)
{
  const g = JSON.parse(fs.readFileSync(__dirname + '/guide.json', 'utf8'));
  const bad = [];
  const walk = (v, path) => {
    if (typeof v === 'string') {
      if (/—/.test(v)) bad.push(path + ': tankstreck');
      if (!/^(sources|url|svg|body|viewBox|d)\b|\.(en|url|id|cutId|animal|viewBox|body)$|\.svg\.|\.sources\./.test(path) && /\d\.\d/.test(v)) bad.push(path + ': decimalpunkt i "' + v + '"');
    } else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) walk(x, path + '.' + k);
  };
  walk(g, 'guide');
  const cutIds = new Set(g.cuts.animals.flatMap(a => a.regions.map(r => r.id)));
  for (const x of [...g.sousvide, ...g.ugn]) if (x.cutId && !cutIds.has(x.cutId)) bad.push(x.id + ': okänd cutId ' + x.cutId);
  for (const a of g.cuts.animals) if (a.svg) {
    for (const id of Object.keys(a.svg.regions)) if (!a.regions.some(r => r.id === id)) bad.push(a.id + ': svg-region utan del ' + id);
    for (const r of a.regions) if (!a.svg.regions[r.id]) bad.push(a.id + ': del utan svg-region ' + r.id);
    for (const r of a.regions) if (!(a.svg.labels[r.id] || (a.svg.callouts || {})[r.id])) bad.push(a.id + ': del utan text i bilden ' + r.id);
  }
  for (const u of [...g.matt.volume, ...g.matt.weight]) if (!(u.ml > 0) === !(u.g > 0)) bad.push(u.id + ': enhet behöver ml eller g');
  for (const d of g.matt.density) if (!(d.gPerDl > 0)) bad.push(d.id + ': gPerDl saknas');
  // Receptrad till densitet: exakt namn eller aka, parentes och komma bortses, aldrig delsträng
  const { densityFor, isUnverified } = require('./app.js');
  const dens = name => (densityFor(name, g.matt.density) || {}).id || null;
  assert.strictEqual(dens('vetemjöl'), 'vetemjol');
  assert.strictEqual(dens('ris (gärna jasmin)'), 'ris');
  assert.strictEqual(dens('Olivolja (salsa)'), 'olja');
  assert.strictEqual(dens('salt'), 'salt-fint');
  assert.strictEqual(dens('flingsalt (till glaskanten)'), 'flingsalt');
  assert.strictEqual(dens('röda linser (torkade)'), 'linser');
  assert.strictEqual(dens('jordnötssmör'), null, 'delsträng matchar inte');
  assert.strictEqual(dens('rött vin (eller vatten)'), null, 'alternativ i parentes matchar inte');
  assert.strictEqual(dens('nötfärs'), null);
  for (const d of g.matt.density) for (const a of d.aka || []) assert.strictEqual(dens(a), d.id, 'aka ' + a + ' krockar med en annan rad');
  if (new Set(g.sousvide.map(x => x.id)).size !== g.sousvide.length || new Set(g.ugn.map(x => x.id)).size !== g.ugn.length) bad.push('dubbla id i tider');
  // Osäkra värden enligt docs/guide-research/SOURCES.md ("Osäkert") ska vara märkta unverified i
  // guide.json och appen ska visa dem som overifierade: vilt sous vide, julskinka, lammlägg,
  // rabarber, omelett, ägg 70 °C samt ugnstider för grönsaker utom rotfrukter.
  const osakraSousvide = ['vilt-algfile', 'vilt-algstek', 'vilt-hjort', 'vilt-vildsvin', 'vilt-radjurssadel', 'gris-julskinka', 'lamm-lagg', 'gronsak-rabarber', 'ovrigt-omelett'];
  for (const id of osakraSousvide) { const x = g.sousvide.find(i => i.id === id); if (!x || !x.unverified || !isUnverified(x)) bad.push(id + ': osäkert sous vide-värde saknar unverified-markering'); }
  for (const x of g.ugn.filter(i => i.animal === 'gronsak')) if (x.id !== 'gronsak-rotfrukter' && (!x.unverified || !isUnverified(x))) bad.push(x.id + ': osäker ugnstid saknar unverified-markering');
  const agg70 = (g.sousvide.find(i => i.id === 'ovrigt-agg').options.find(o => o.tempC === 70) || {});
  if (!/overifierad/i.test(agg70.note || '')) bad.push('ägg 70 °C 20 min saknar overifierad-markering');
  if (isUnverified(g.sousvide.find(i => i.id === 'not-entrecote'))) bad.push('verifierad detalj får inte vara overifierad');
  assert.deepStrictEqual(bad, [], 'guide.json:\n' + bad.join('\n'));
}

// 10. icaItems: rader till ICA-listan. Styck vinner, kryddmått för små skafferimängder, annars avrundad vikt/volym.
// Bockade rader (även egna) skickas inte, egna rader går som text.
assert.deepStrictEqual(icaItems([
  { key: 'vitlök', name: 'vitlök', amount: 25, unit: 'g', count: 5, countUnit: 'klyftor', cat: 'grönt' },
  { key: 'salt', name: 'salt', amount: 10, unit: 'g', count: 0, cat: 'skafferi' },
  { key: 'olivolja', name: 'olivolja', amount: 172, unit: 'ml', count: 0, cat: 'skafferi' },
  { key: 'svartpeppar', name: 'svartpeppar', amount: 0, unit: null, count: 0, toTaste: true, cat: 'skafferi' },
  { key: 'mjölk', name: 'mjölk', amount: 1, unit: 'l', count: 0, cat: 'mejeri' },
], [{ id: 'a', text: '2 l mjölk' }, { id: 'b', text: 'tvål' }], ['mjölk', 'extra:b']), [
  { name: 'vitlök', quantity: 5, unit: 'klyftor' },
  { name: 'salt', quantity: 2, unit: 'tsk' },
  { name: 'olivolja', quantity: 170, unit: 'ml' },
  { name: 'svartpeppar' },
  { name: '2 l mjölk' },
]);

// 16. Legacy-endpointen /allas-recept: egna kategorier (tags) stryks serverside även där,
//     precis som i /feed via sanitizeIndexed (beslut 2026-09-25: egna kategorier är privata).
import('./worker/worker.js').then(async ({ default: worker }) => {
  const { createTestDb } = require('./test-d1.cjs');
  const { db, sqlite } = createTestDb();
  sqlite.prepare('INSERT INTO users (id,name,pin_hash,token) VALUES (?,?,?,?)').run(1, 'alice', '', 'tok-alice');
  sqlite.prepare('INSERT INTO users (id,name,pin_hash,token) VALUES (?,?,?,?)').run(2, 'bob', '', 'tok-bob');
  const put = (token, state) => worker.fetch(new Request('https://test.invalid/state', {
    method: 'PUT',
    headers: { Authorization: 'Bearer ' + token },
    body: JSON.stringify(state),
  }), { DB: db });
  await put('tok-alice', { recipes: [{ id: 'a', title: 'A', tags: ['Hemligt'], ingredients: [{ name: 'salt' }] }] });
  await put('tok-bob', { recipes: [{ id: 'b', title: 'B', private: true, tags: ['Hemligt'], ingredients: [{ name: 'salt' }] }] });
  const res = await worker.fetch(new Request('https://test.invalid/allas-recept', {
    headers: { Authorization: 'Bearer tok-alice' },
  }), { DB: db });
  assert.strictEqual(res.status, 200);
  const list = await res.json();
  assert.deepStrictEqual(list.map(r => r.id), ['a'], 'privata recept filtreras redan bort');
  assert.strictEqual(list[0].owner, 'alice');
  assert.strictEqual(list[0].tags, undefined, 'egna kategorier läcker inte via /allas-recept');
  console.log('Alla test OK (allas-recept utan tags)');
});

// 17. CORS utan `*` och Cache-Control på /state: ACAO speglas bara för buildapp.se
//     och localhost, alla andra origins får ingen ACAO alls; /state är alltid no-store.
import('./worker/worker.js').then(async ({ default: worker }) => {
  const { createTestDb } = require('./test-d1.cjs');
  const { db, sqlite } = createTestDb();
  sqlite.prepare('INSERT INTO users (id,name,pin_hash,token) VALUES (?,?,?,?)').run(1, 'alice', '', 'tok-alice');
  const call = (path, opts = {}) => worker.fetch(new Request('https://test.invalid' + path, opts), { DB: db });

  let res = await call('/state', { method: 'OPTIONS', headers: { Origin: 'https://buildapp.se' } });
  assert.strictEqual(res.headers.get('Access-Control-Allow-Origin'), 'https://buildapp.se', 'preflight från buildapp.se speglas');
  res = await call('/state', { method: 'OPTIONS', headers: { Origin: 'https://evil.example' } });
  assert.strictEqual(res.headers.get('Access-Control-Allow-Origin'), null, 'främmande origin får ingen ACAO på preflight');

  res = await call('/feed', { headers: { Origin: 'https://evil.example' } });
  assert.strictEqual(res.status, 200);
  assert.strictEqual(res.headers.get('Access-Control-Allow-Origin'), null, 'inga API-svar tillåter vilken origin som helst');

  res = await call('/state', { headers: { Authorization: 'Bearer tok-alice', Origin: 'https://buildapp.se' } });
  assert.strictEqual(res.status, 200);
  assert.strictEqual(res.headers.get('Access-Control-Allow-Origin'), 'https://buildapp.se');
  assert.strictEqual(res.headers.get('Cache-Control'), 'no-store', 'GET /state är no-store');

  res = await call('/state', { method: 'PUT', headers: { Authorization: 'Bearer tok-alice', Origin: 'http://localhost:8000', 'Content-Type': 'application/json' }, body: JSON.stringify({ recipes: [] }) });
  assert.strictEqual(res.status, 200);
  assert.strictEqual(res.headers.get('Access-Control-Allow-Origin'), 'http://localhost:8000', 'lokal utveckling får CORS');
  assert.strictEqual(res.headers.get('Cache-Control'), 'no-store', 'PUT /state är no-store');

  res = await call('/friends', { headers: { Authorization: 'Bearer tok-alice', Origin: 'https://evil.example' } });
  assert.strictEqual(res.headers.get('Access-Control-Allow-Origin'), null, 'vän-endpoints har ingen `*` heller');
  res = await call('/friends', { headers: { Authorization: 'Bearer tok-alice', Origin: 'https://buildapp.se' } });
  assert.strictEqual(res.headers.get('Access-Control-Allow-Origin'), 'https://buildapp.se');
  assert.strictEqual(res.headers.get('Cache-Control'), 'no-store');

  // /state är alltid no-store, även när metoden inte finns (404) eller DB kastar (500).
  res = await call('/state', { method: 'POST', headers: { Authorization: 'Bearer tok-alice', Origin: 'https://buildapp.se' } });
  assert.strictEqual(res.status, 404);
  assert.strictEqual(res.headers.get('Cache-Control'), 'no-store', 'POST /state (404) är no-store');
  assert.strictEqual(res.headers.get('Access-Control-Allow-Origin'), 'https://buildapp.se');

  const brokenDb = { ...db, batch: async () => { throw new Error('D1 nere'); } };
  res = await worker.fetch(new Request('https://test.invalid/state', {
    method: 'PUT',
    headers: { Authorization: 'Bearer tok-alice', Origin: 'https://buildapp.se', 'Content-Type': 'application/json' },
    body: JSON.stringify({ recipes: [] }),
  }), { DB: brokenDb });
  assert.strictEqual(res.status, 500);
  assert.strictEqual(res.headers.get('Cache-Control'), 'no-store', 'PUT /state vid DB-fel (500) är no-store');
  assert.strictEqual(res.headers.get('Access-Control-Allow-Origin'), 'https://buildapp.se');

  console.log('Alla test OK (CORS utan `*`, /state no-store)');
});

// Egen sparad data lagas (lenient), en backupfil med samma fel avvisas
{
  const trasig = { recipes: [null, { id: 'a', title: ' ', ingredients: [{ name: 'salt' }, null, { name: '' }] }, { id: 'b', title: 'Hel', ingredients: [{ name: 'salt' }] }] };
  assert.deepStrictEqual(normalizeState(trasig, true).recipes.map(r => [r.id, r.title, r.ingredients.length]), [['a', 'Namnlöst recept', 1], ['b', 'Hel', 1]]);
  assert.throws(() => normalizeState(trasig));
  // En backup av den lagade datan måste gå att läsa in igen, även ett recept som blev utan ingredienser
  assert.strictEqual(normalizeState(JSON.parse(JSON.stringify(require('./app.js').makeBackup({ recipes: [{ title: 'Tom', ingredients: [null] }] })))).recipes.length, 1);
}

// Hopslagning av osparade lokala ändringar med serverns state
{
  const { mergeStates } = require('./app.js');
  const r = (id, title = id) => ({ id, title, ingredients: [{ name: 'salt' }] });
  const base = { recipes: [r('a'), r('b'), r('c')], checked: ['x', 'y'], struck: { a: ['salt'] } };
  const local = { recipes: [r('a', 'a här'), r('b'), r('soppa', 'Soppa')], checked: ['x', 'z'], struck: {}, extras: [{ id: 1, text: 'tvål' }] };
  const server = { recipes: [r('b', 'b där'), r('a'), r('c'), r('d'), { ...r('soppa', 'Soppa'), portions: 9 }], checked: ['x', 'y', 'q'], struck: { a: ['salt'], b: ['salt'] }, selections: [{ id: 'd', portions: 2 }] };
  const m = mergeStates(base, local, server);
  assert.deepStrictEqual(m.recipes.map(x => [x.id, x.title, x.portions]), [['b', 'b där', 4], ['a', 'a här', 4], ['d', 'd', 4], ['soppa', 'Soppa', 4], ['soppa-2', 'Soppa', 9]], 'ändringar från båda håll, borttaget c är borta, två nya med samma id finns båda');
  assert.deepStrictEqual([m.checked, m.struck, m.extras.length, m.selections.length], [['x', 'q', 'z'], { b: ['salt'] }, 1, 1]);
  assert.deepStrictEqual(mergeStates(base, base, server), normalizeState(server), 'inget ändrat här ger serverns state');
  assert.deepStrictEqual(mergeStates({ recipes: [] }, local, { recipes: [] }).recipes.length, 3, 'utan gemensamt läge tappas inget lokalt');
}

// Tider i steg: svenska ord är inga timmar, bråk läses rätt
assert.deepStrictEqual(stepTimers('Koka 2 hönsägg och 3 hårdkokta'), []);
assert.deepStrictEqual(stepTimers('Vila 1/2 timme, sedan 1 1/2 tim eller 1,5 h').map(t => t.minutes), [30, 90]);

// Pyttesmå mängder: noll nekas av workern och fällde hela sändningen till ICA
assert.deepStrictEqual(icaItems([
  { key: 'salt', name: 'salt', amount: 0.17, unit: 'g', count: 0, cat: 'skafferi' },
  { key: 'saffran', name: 'saffran', amount: 0.03, unit: 'g', count: 0, cat: 'övrigt' },
], [], []), [{ name: 'salt', quantity: 0.5, unit: 'krm' }, { name: 'saffran' }]);

// 18. Rå PUT med fel form når varken /feed eller /allas-recept, övriga recept gör det
import('./worker/worker.js').then(async ({ default: worker }) => {
  const { db, sqlite } = require('./test-d1.cjs').createTestDb();
  sqlite.prepare('INSERT INTO users (id,name,pin_hash,token) VALUES (?,?,?,?)').run(1, 'alice', '', 'tok');
  const call = async (path, opts = {}) => (await worker.fetch(new Request('https://test.invalid' + path, { headers: { Authorization: 'Bearer tok' }, ...opts }), { DB: db })).json();
  const ok = [{ name: 'salt' }];
  await call('/state', { method: 'PUT', body: JSON.stringify({ recipes: [null, { id: 'tal', title: 7, ingredients: ok }, { id: 'namnlos', title: 'X', ingredients: [{}] },
    { id: 'kopia', title: 'Kopia', src: { owner: 9, id: 'x' }, ingredients: ok }, { id: 'bra', title: 'Bra', portions: '<b>', ingredients: ok, steps: 'x' }] }) });
  for (const path of ['/feed', '/allas-recept']) assert.deepStrictEqual((await call(path)).map(r => [r.id, r.portions, r.steps]), [['bra', 4, []]], path);
  console.log('Alla test OK (felformade recept indexeras inte)');
});

// 19. PUT /state rör indexet bara när recepten ändrats
import('./worker/worker.js').then(async ({ default: worker }) => {
  const { db, sqlite } = require('./test-d1.cjs').createTestDb();
  sqlite.prepare('INSERT INTO users (id,name,pin_hash,token) VALUES (?,?,?,?)').run(1, 'alice', '', 'tok');
  const recipes = Array.from({ length: 20 }, (_, i) => ({ id: 'r' + i, title: 'R' + i, ingredients: [{ name: 'salt' }] }));
  const rows = async state => {
    const n = () => sqlite.prepare('SELECT total_changes() AS n').get().n, before = n();
    await worker.fetch(new Request('https://test.invalid/state', { method: 'PUT', headers: { Authorization: 'Bearer tok' }, body: JSON.stringify(state) }), { DB: db });
    return n() - before;
  };
  assert.strictEqual(await rows({ recipes, checked: [] }), 21, 'första sparningen: konto + 20 indexrader');
  assert.strictEqual(await rows({ recipes, checked: ['salt'] }), 1, 'en bock skriver bara kontoraden');
  assert.strictEqual(await rows({ recipes: recipes.slice(1), checked: [] }), 40, 'borttaget recept: indexet skrivs om');
  assert.strictEqual(sqlite.prepare('SELECT COUNT(*) AS n FROM recipes_index').get().n, 19);
  console.log('Alla test OK (indexet skrivs bara när recepten ändrats)');
});

// 20. reindex-all.js går att köra och släpper varken egna kategorier, hemliga recept eller sparade kopior
{
  const dump = require('path').join(require('os').tmpdir(), 'grammat-reindex-' + process.pid + '.json');
  const r = (id, extra) => ({ id, title: id, ingredients: [{ name: 'salt' }], ...extra });
  fs.writeFileSync(dump, JSON.stringify([{ results: [{ id: 1, state: JSON.stringify({ recipes: [r('oppet', { tags: ['Privatkategori'] }), r('hemligt', { private: true }), r('kopia', { src: { owner: 2, id: 'x' } })] }) }] }]));
  const sql = require('child_process').execFileSync(process.execPath, [__dirname + '/worker/reindex-all.js', dump], { encoding: 'utf8' });
  fs.unlinkSync(dump);
  assert.strictEqual(sql.match(/INSERT INTO/g).length, 1);
  assert.ok(sql.includes("'oppet'") && !/Privatkategori|hemligt|kopia/.test(sql));
}

{
 const g=JSON.parse(fs.readFileSync(__dirname+'/guide.json','utf8'));
 const option=g.sousvide.find(i=>i.id==='ovrigt-agg').options.find(o=>o.tempC===70);
 assert.equal(require('./app.js').isUnverified(option),true,'bara äggalternativet 70 grader märks');
 assert.equal(require('./app.js').isUnverified(g.sousvide.find(i=>i.id==='ovrigt-agg')),false,'övriga äggalternativ dras inte med');
}

// 18. Rå PUT /state med trasiga recept: servern ska inte svara 500 (då sparas inget alls),
//     och det som hamnar i /feed måste tåla klientens sökning och receptvy hos alla besökare.
import('./worker/worker.js').then(async ({ default: worker }) => {
  const { createTestDb } = require('./test-d1.cjs');
  const { db, sqlite } = createTestDb();
  sqlite.prepare('INSERT INTO users (id,name,pin_hash,token) VALUES (?,?,?,?)').run(1, 'alice', '', 'tok-alice');
  const put = state => worker.fetch(new Request('https://test.invalid/state', {
    method: 'PUT', headers: { Authorization: 'Bearer tok-alice' }, body: JSON.stringify(state),
  }), { DB: db });
  let res = await put({ recipes: [null, { id: 'a', title: 'A', ingredients: [{ name: 'salt' }] }] });
  assert.strictEqual(res.status, 200, 'null i receptlistan ger inte serverfel');
  res = await put({ recipes: [{ id: 'a', title: 'A', ingredients: [{ name: 'salt' }] }, { id: 'a', title: 'A igen', ingredients: [{ name: 'peppar' }] }] });
  assert.strictEqual(res.status, 200, 'dubblett-id ger inte serverfel');
  res = await put({ recipes: [{ id: 'x', title: 5, ingredients: [{ name: 'salt' }] }, { id: 'b', title: 'B', ingredients: [{ name: 'mjöl', amount: '2', unit: 'ml' }], steps: 'Koka' }] });
  assert.strictEqual(res.status, 200);
  const feed = await (await worker.fetch(new Request('https://test.invalid/feed'), { DB: db })).json();
  assert.deepStrictEqual(feed.map(r => r.id), ['b']);
  const [b] = feed;
  assert.strictEqual(b.title, 'B', 'titel som inte är text indexeras inte');
  assert.deepStrictEqual(b.steps, [], 'steg är alltid en lista med text');
  assert.deepStrictEqual(b.ingredients, [{ name: 'mjöl', unit: 'ml' }], 'mängd bara som tal');
  assert.strictEqual(matchesQuery(b, 'mjöl'), true, 'sökningen i Allas recept kraschar inte');
  console.log('Alla test OK (trasig PUT /state)');
});

// 19. reindex-all.js (engångsskript mot D1) ger samma index som PUT /state: egna kategorier och
//     sparade kopior når inte det publika flödet. Körs mot SQLite, aldrig mot produktion.
Promise.all([import('./worker/worker.js'), import('./worker/reindex-all.js')]).then(async ([{ default: worker }, { reindexSql }]) => {
  const { createTestDb } = require('./test-d1.cjs');
  const { db, sqlite } = createTestDb();
  sqlite.prepare('INSERT INTO users (id,name,pin_hash,token) VALUES (?,?,?,?)').run(1, 'alice', '', 'tok-alice');
  const state = { recipes: [
    { id: 'a', title: 'A', tags: ['Hemligt'], ingredients: [{ name: 'salt', amount: 2, unit: 'g' }], steps: ['Koka.'] },
    { id: 'kopia', title: 'Kopia', src: { owner: 2, id: 'x' }, ingredients: [{ name: 'salt' }] },
    { id: 'p', title: 'P', private: true, ingredients: [{ name: 'salt' }] },
  ] };
  await worker.fetch(new Request('https://test.invalid/state', { method: 'PUT', headers: { Authorization: 'Bearer tok-alice' }, body: JSON.stringify(state) }), { DB: db });
  const viaPut = sqlite.prepare('SELECT owner_id, id, title, course, data FROM recipes_index ORDER BY id').all();
  sqlite.exec('DELETE FROM recipes_index');
  const sql = reindexSql([{ id: 1, state: JSON.stringify(state) }]);
  assert.ok(!sql.includes('Hemligt'), 'egna kategorier stryks i reindex-skriptet');
  sqlite.exec(sql);
  assert.deepStrictEqual(sqlite.prepare('SELECT owner_id, id, title, course, data FROM recipes_index ORDER BY id').all(), viaPut, 'samma index som PUT /state');
  assert.deepStrictEqual(viaPut.map(r => r.id), ['a']);
  console.log('Alla test OK (reindex-all = PUT /state)');
});

// 20. Kontroller från mutationstestet 2026-11-04 (audit-kolumnen Mutation, `npx stryker run`).
//     Varje block låser ett beteende som en överlevande mutant visade att inget test såg.
{
  const app = require('./app.js');
  const worker = fs.readFileSync(__dirname + '/worker/worker.js', 'utf8');
  const list = name => JSON.parse(worker.match(new RegExp('const ' + name + ' = (\\[.*?\\]);'))[1].replace(/'/g, '"'));

  // Listor som klient och worker delar: drar de isär stryker workern taggar eller kurser tyst.
  assert.deepStrictEqual(list('LABELS'), app.LABELS, 'taggarna är samma i app.js och worker.js');
  assert.deepStrictEqual(list('COURSES'), app.COURSES, 'kurserna är samma i app.js och worker.js');
  for (const c of app.COURSES) assert.ok(app.COURSE_LABELS[c], 'kursen ' + c + ' har en rubrik');
  for (const r of recipes) for (const i of r.ingredients) assert.ok(app.CATS.includes(i.cat), 'startpaketets avdelning ' + i.cat + ' är giltig');
  assert.deepStrictEqual(app.normLabels(undefined), [], 'inga taggar utan lista');
  assert.deepStrictEqual(app.normLabels(['fest', 'okänd', 'vardag']), ['vardag', 'fest'], 'okända taggar bort, fast ordning');

  // aggregate: första enheten vinner, enhet och styckenhet får standardvärden, källor skalas.
  const agg = aggregate([
    { id: 'a', title: 'A', portions: 2, ingredients: [
      { name: 'Lök', amount: 100, unit: 'ml', count: 1, countUnit: 'klyftor', cat: 'grönt' },
      { name: 'salt', toTaste: true, cat: 'skafferi' },
      { name: 'peppar', cat: 'skafferi' },
      { name: 'vatten', amount: 1, skipList: true },
    ] },
    { id: 'b', title: 'B', portions: 1, ingredients: [
      { name: 'lök ', amount: 50, unit: 'g', count: 1, cat: 'grönt' },
      { name: 'mjöl', amount: 30, count: 2, cat: 'okänd' },
      { name: 'salt', amount: 2, unit: 'g', cat: 'skafferi' },
    ] },
  ], [{ id: 'a', portions: 4 }, { id: 'saknas', portions: 2 }, { id: 'b', portions: 3 }]);
  assert.deepStrictEqual(agg, [
    { key: 'lök', name: 'Lök', cat: 'grönt', amount: 350, unit: 'ml', count: 5, countUnit: 'klyftor', toTaste: false,
      sources: [{ title: 'A', amount: 200, unit: 'ml' }, { title: 'B', amount: 150, unit: 'g' }] },
    { key: 'salt', name: 'salt', cat: 'skafferi', amount: 6, unit: 'g', count: 0, countUnit: null, toTaste: true,
      sources: [{ title: 'A', amount: null, unit: null }, { title: 'B', amount: 6, unit: 'g' }] },
    { key: 'peppar', name: 'peppar', cat: 'skafferi', amount: 0, unit: null, count: 0, countUnit: null, toTaste: false,
      sources: [{ title: 'A', amount: null, unit: null }] },
    { key: 'mjöl', name: 'mjöl', cat: 'övrigt', amount: 90, unit: 'g', count: 6, countUnit: 'st', toTaste: false,
      sources: [{ title: 'B', amount: 90, unit: null }] },
  ], 'summering över två recept med okänt val däremellan');

  // Talformat och mängdtexter
  assert.strictEqual(fmtNum(12.34), '12', 'från 10 heltal');
  assert.strictEqual(fmtNum(1234567), '1 234 565', 'flera tusentalsgrupper');
  assert.strictEqual(fmtItem({ amount: 350, unit: 'ml', count: 5, countUnit: 'klyftor' }), '350 ml (~5 klyftor)');
  assert.strictEqual(fmtItem({ amount: 200, unit: 'g', count: 2, countUnit: null }), '200 g (~2 st)');
  assert.strictEqual(fmtItem({ amount: 6, unit: 'g', cat: 'skafferi', count: 0, toTaste: true }), '6 g (~1 tsk) + efter smak');
  assert.strictEqual(fmtItem({ amount: 500, unit: 'g', cat: 'grönt', count: 0, toTaste: false }), '500 g');
  assert.strictEqual(fmtIngredient({ amount: 100 }, 1), '100 g', 'gram när enhet saknas');
  assert.strictEqual(fmtIngredient({ amount: 100, unit: 'ml' }, 1), '100 ml');
  assert.strictEqual(fmtIngredient({ amount: 100, count: 2, cat: 'grönt' }, 2), '200 g (~4 st)', 'styck skalas och får st');
  assert.strictEqual(spiceHint(0, 'g', 'skafferi'), '', 'noll gram ger inget mått');
  assert.strictEqual(spiceHint(4, 'g', 'skafferi'), '1 tsk', '4 g är tesked');
  assert.strictEqual(spiceHint(12.5, 'g', 'skafferi'), '1 msk', '12,5 g är matsked');

  // ICA: kryddmått som mängd och enhet, styck utan enhet blir st
  assert.deepStrictEqual(icaItems([
    { key: 's', name: 'salt', amount: 3, unit: 'g', cat: 'skafferi' },
    { key: 'k', name: 'kanel', amount: 7.5, unit: 'g', cat: 'skafferi' },
    { key: 'l', name: 'lök', amount: 220, unit: 'g', count: 2, cat: 'grönt' },
  ], [], []), [
    { name: 'salt', quantity: 3, unit: 'krm' },
    { name: 'kanel', quantity: 1.5, unit: 'tsk' },
    { name: 'lök', quantity: 2, unit: 'st' },
  ]);

  // recipeAsText: grupprubrik bara när gruppen byts, inga steg, utan källa
  assert.strictEqual(recipeAsText({ title: 'T', portions: 2, source: 'https://x.se', steps: [], ingredients: [
    { name: 'a', amount: 100 }, { name: 'b', amount: 50, group: 'Sås' }, { name: 'c', amount: 10, group: 'Sås' }, { name: 'd' },
  ] }, 4), ['T', '', '4 portioner', '', 'Ingredienser', '- a: 200 g', '', 'Sås', '- b: 100 g', '- c: 20 g', '- d: efter smak',
    '', 'Gör så här', 'Inga steg nedskrivna.', '', 'Källa', 'https://x.se'].join('\n'));
  assert.ok(recipeAsText({ title: 'U', portions: 2, ingredients: [{ name: 'a', amount: 1 }] }).endsWith('Gör så här\nInga steg nedskrivna.'), 'utan källa ingen källrad');

  // Näring: hela ord, längsta nyckeln, specialtecken i nyckeln, alla fyra värdena per portion
  const nut = { 'färskost': { id: 'f' }, 'vitlök': { id: 'v' }, 'ost': { id: 'o' }, 'ost (riven)': { id: 'r' } };
  assert.strictEqual(app.findNutrient('Färskost med vitlök', nut).id, 'f', 'längsta helordsträffen vinner');
  assert.strictEqual(app.findNutrient('färskost', { 'ost': {} }), null, 'ost i färskost är ingen träff');
  assert.strictEqual(app.findNutrient('ostkaka', { 'ost': {} }), null, 'ost i ostkaka är ingen träff');
  assert.strictEqual(app.findNutrient('lagrad ost (riven)', nut).id, 'r', 'parentes i nyckeln tolkas inte som regex');
  assert.deepStrictEqual(nutritionPerPortion({ portions: 4, ingredients: [{ name: 'x', amount: 200 }] }, { x: { kcal: 40, protein: 2, carbs: 10, fat: 4 } }),
    { kcal: 20, protein: 1, carbs: 5, fat: 2, missing: [] });

  // slugify och safeUrl
  assert.strictEqual(app.slugify('Åsa Öl', []), 'asa-ol');
  assert.strictEqual(app.slugify(' A  & B ', []), 'a-b', 'ett bindestreck mellan ord, inga i kanterna');
  assert.strictEqual(app.slugify('!!!', []), 'recept');
  assert.strictEqual(app.slugify('x', ['x', 'x-2']), 'x-3');
  assert.strictEqual(safeUrl('https://ex.se/a'), 'https://ex.se/a');
  assert.strictEqual(safeUrl('http://ex.se'), 'http://ex.se/');
  assert.strictEqual(safeUrl('ftp://ex.se'), '');
  assert.strictEqual(safeUrl('inte en länk'), '');

  // normalizeState: allt som saneras, i ett svep
  assert.throws(() => normalizeState(null), { message: 'Backupen innehåller ingen giltig state.' });
  assert.throws(() => normalizeState('text'), { message: 'Backupen innehåller ingen giltig state.' });
  assert.throws(() => normalizeState({ state: 'x' }), { message: 'Backupen saknar receptlista.' });
  assert.deepStrictEqual(normalizeState({ state: { recipes: [] } }), { recipes: [], selections: [], extras: [], checked: [], struck: {} });
  assert.deepStrictEqual(normalizeState({ recipes: [], struck: null }).struck, {});
  assert.deepStrictEqual(normalizeState({ recipes: [], struck: ['a'] }).struck, {});
  const bad = r => () => normalizeState({ recipes: [r] });
  assert.throws(bad(null), { message: 'Backupen innehåller ett trasigt recept.' });
  assert.throws(bad('text'), { message: 'Backupen innehåller ett trasigt recept.' });
  assert.strictEqual(normalizeState({ recipes: [{ title: 'A', src: { owner: 1, id: 5 }, ingredients: [{ name: 'x' }] }] }).recipes[0].src, undefined, 'src med id som inte är text slängs');
  assert.throws(bad({ title: 5, ingredients: [{ name: 'x' }] }), { message: 'Ett recept i backupen saknar namn.' });
  assert.throws(bad({ title: '  ', ingredients: [{ name: 'x' }] }), { message: 'Ett recept i backupen saknar namn.' });
  assert.throws(bad({ title: 'A' }), { message: 'Receptet "A" saknar ingredienser.' });
  assert.deepStrictEqual(normalizeState({ recipes: [{ title: 'A', ingredients: [] }] }).recipes[0].ingredients, [], 'tom lista går att läsa in, en lagad kopia kan ha en');
  for (const x of [null, 'lök', { name: 5 }, { name: '  ' }]) assert.throws(bad({ title: 'A', ingredients: [x] }), { message: 'En ingrediens i "A" saknar namn.' });
  const ns = normalizeState({
    recipes: [
      { id: ' Min Gryta ', title: '  Gryta ', portions: 2.6, course: 'sas', source: ' https://ex.se/a ', tags: ['Fest', 'fest '], labels: ['fest', 'okänd'],
        ingredients: [
          { name: ' lök ', amount: 110, unit: 'ml', count: 1, countUnit: ' klyftor ', cat: 'grönt', skipList: true, group: ' Sås ' },
          { name: 'salt', amount: 0, unit: 'ml', count: 0, countUnit: 'st', cat: 'skafferi', skipList: 'ja', group: '  ' },
          { name: 'kött', amount: '5', count: '2', cat: 'kött' },
          { name: 'mjölk', amount: 1, unit: 'l', count: 1, countUnit: '  ', cat: 'mejeri' },
          { name: 'ägg', amount: 50, count: 1, countUnit: 5, cat: 'okänd' },
        ],
        steps: [' Koka. ', '', '  ', 7, 'Servera.'] },
      { id: 'min-gryta', title: 'Dubblett', portions: 0, src: null, ingredients: [{ name: 'x', amount: -1, cat: 'fryst' }] },
      { title: 'Åsa Öl', portions: '6', private: true, src: { owner: 0, id: 'o' }, ingredients: [{ name: 'y' }] },
      { id: '   ', title: 'Tom Id', portions: 1, private: 'ja', src: { owner: 2.5, id: 'a' }, ingredients: [{ name: 'z' }] },
    ],
    selections: [{ id: 'min-gryta', portions: 2.4 }, { id: 'tom-id', portions: 0 }, { portions: 3 }, { id: 'asa-ol', portions: 'x' }],
    extras: [{ id: 0, text: '  mjölk  ' }, { text: 'x'.repeat(100) }, { id: 5, text: '   ' }, { id: 6 }],
    checked: [1, 'a'],
    struck: { 'min-gryta': ['lök', '', 3], 'tom-id': [], 'okänd': ['a'] },
  });
  assert.deepStrictEqual(ns.recipes, [
    { id: 'min-gryta', title: 'Gryta', portions: 3, course: 'sas', source: 'https://ex.se/a', tags: ['Fest'], labels: ['fest'],
      ingredients: [
        { name: 'lök', cat: 'grönt', amount: 110, unit: 'ml', count: 1, countUnit: 'klyftor', skipList: true, group: 'Sås' },
        { name: 'salt', cat: 'skafferi', toTaste: true },
        { name: 'kött', cat: 'kött', toTaste: true },
        { name: 'mjölk', cat: 'mejeri', amount: 1, unit: 'g', count: 1, countUnit: 'st' },
        { name: 'ägg', cat: 'övrigt', amount: 50, unit: 'g', count: 1, countUnit: 'st' },
      ],
      steps: ['Koka.', 'Servera.'] },
    { id: 'min-gryta-2', title: 'Dubblett', portions: 4, course: 'huvudratt', source: '', ingredients: [{ name: 'x', cat: 'fryst', toTaste: true }], steps: [] },
    { id: 'asa-ol', title: 'Åsa Öl', portions: 4, course: 'huvudratt', source: '', private: true, src: { owner: 0, id: 'o' }, ingredients: [{ name: 'y', cat: 'övrigt', toTaste: true }], steps: [] },
    { id: 'tom-id', title: 'Tom Id', portions: 1, course: 'huvudratt', source: '', ingredients: [{ name: 'z', cat: 'övrigt', toTaste: true }], steps: [] },
  ]);
  assert.deepStrictEqual(ns.selections, [{ id: 'min-gryta', portions: 2 }, { id: 'tom-id', portions: 1 }, { id: 'asa-ol', portions: 1 }]);
  assert.strictEqual(ns.extras.length, 2, 'tomma extrarader bort');
  assert.deepStrictEqual(ns.extras[0], { id: 0, text: 'mjölk' }, 'id 0 behålls, texten trimmas');
  assert.strictEqual(typeof ns.extras[1].id, 'number', 'saknat id får ett tal');
  assert.strictEqual(ns.extras[1].text, 'x'.repeat(80), 'högst 80 tecken');
  assert.deepStrictEqual(ns.checked, ['1', 'a']);
  assert.deepStrictEqual(ns.struck, { 'min-gryta': ['lök'] });
  const bk = makeBackup({ recipes: [] });
  assert.strictEqual(bk.app, 'grammat');
  assert.strictEqual(bk.version, 1);

  // parseImport: objekt med en enda array, text efter arrayen, trasig JSON, felmeddelanden utan prefix för ett recept
  const one = '{"title":"A","ingredients":[{"name":"salt"}]}';
  assert.strictEqual(parseImport('X' + one, [])[0].title, 'A', 'objekt med en array inuti läses som objektet');
  assert.strictEqual(parseImport('[' + one + ',' + one + '] Hoppas det smakar!', []).length, 2, 'prat efter arrayen');
  assert.throws(() => parseImport('} bara {', []), /Hittar ingen JSON/);
  assert.throws(() => parseImport('{trasig}', []), /^Error: Trasig JSON: /);
  assert.throws(() => parseImport('{"portions":4}', []), { message: 'Fältet "title" saknas.' }, 'ett recept: inget nummer framför');
  const takenBefore = ['a'];
  assert.strictEqual(parseImport(one, takenBefore)[0].id, 'a-2');
  assert.deepStrictEqual(takenBefore, ['a'], 'anroparens lista ändras inte');
  const imp1 = r => () => parseImport(JSON.stringify(r), []);
  assert.throws(imp1([null]), { message: 'Receptet är inte ett JSON-objekt.' });
  assert.throws(imp1([5]), { message: 'Receptet är inte ett JSON-objekt.' });
  assert.throws(imp1({ title: '  ', ingredients: [{ name: 'x' }] }), { message: 'Fältet "title" saknas.' });
  assert.throws(imp1({ title: 'A' }), { message: 'Fältet "ingredients" saknas eller är tomt.' });
  assert.throws(imp1({ title: 'A', ingredients: [] }), { message: 'Fältet "ingredients" saknas eller är tomt.' });
  for (const x of [null, 'lök', 42, { name: 5 }, { name: '  ' }]) assert.throws(imp1({ title: 'A', ingredients: [x] }), { message: 'En ingrediens saknar namn.' });
  assert.deepStrictEqual(parseImport(JSON.stringify([
    { title: ' Gryta ', portions: 2.6, course: 'sas', labels: ['fest', 'okänd'], source: 'https://ex.se/a',
      ingredients: [
        { name: ' lök ', amount: 110, unit: 'ml', count: 1, countUnit: ' klyftor ', cat: 'grönt', skipList: true, group: ' Sås ' },
        { name: 'salt', amount: 0, unit: 'ml', count: 0, cat: 'skafferi', skipList: 'ja', group: '  ' },
        { name: 'kött', amount: '5', count: '2', cat: 'kött' },
        { name: 'ägg', amount: 50, unit: 'l', count: 1, countUnit: '  ', cat: 'okänd' },
      ],
      steps: [' Koka. ', '', '  ', 7, 'Servera.'] },
    { title: 'B', portions: 1, ingredients: [{ name: 'x' }] },
    { title: 'C', portions: 0, ingredients: [{ name: 'x' }] },
    { title: 'D', portions: '6', ingredients: [{ name: 'x' }] },
  ]), []), [
    { id: 'gryta', title: 'Gryta', portions: 3, course: 'sas', labels: ['fest'], source: 'https://ex.se/a',
      ingredients: [
        { name: 'lök', cat: 'grönt', amount: 110, unit: 'ml', count: 1, countUnit: 'klyftor', skipList: true, group: 'Sås' },
        { name: 'salt', cat: 'skafferi', toTaste: true },
        { name: 'kött', cat: 'kött', toTaste: true },
        { name: 'ägg', cat: 'övrigt', amount: 50, unit: 'g', count: 1, countUnit: 'st' },
      ],
      steps: ['Koka.', 'Servera.'] },
    { id: 'b', title: 'B', portions: 1, course: 'huvudratt', labels: [], source: '', ingredients: [{ name: 'x', cat: 'övrigt', toTaste: true }], steps: [] },
    { id: 'c', title: 'C', portions: 4, course: 'huvudratt', labels: [], source: '', ingredients: [{ name: 'x', cat: 'övrigt', toTaste: true }], steps: [] },
    { id: 'd', title: 'D', portions: 4, course: 'huvudratt', labels: [], source: '', ingredients: [{ name: 'x', cat: 'övrigt', toTaste: true }], steps: [] },
  ]);

  // Sök, egna kategorier
  assert.strictEqual(matchesQuery({ title: 'Pastagratäng', ingredients: [{ name: 'ost' }] }, '  PASTA '), true, 'frasen trimmas och gemenas');
  assert.deepStrictEqual(normTags(undefined), []);
  assert.deepStrictEqual(normTags([' Fest ']), ['Fest']);
  assert.deepStrictEqual(normTags(['x'.repeat(40)]), ['x'.repeat(30)], 'högst 30 tecken');
  assert.strictEqual(normTags('a,b,c,d,e,f,g,h,i,j,k').length, 10, 'högst tio egna kategorier');

  // Timrar: decimaler, utan mellanslag, noll och mer än ett dygn bort, dubbletter bort
  assert.deepStrictEqual(stepTimers('Vila 1,25 tim').map(t => t.minutes), [75]);
  assert.deepStrictEqual(stepTimers('Koka 20min').map(t => t.minutes), [20]);
  assert.deepStrictEqual(stepTimers('0 min'), []);
  assert.deepStrictEqual(stepTimers('Mörkna 24 tim, sedan 25 tim').map(t => t.minutes), [1440]);
  assert.deepStrictEqual(stepTimers('Koka 10 min, rör, koka 10 min till').map(t => t.minutes), [10]);
  assert.deepStrictEqual(stepTimers('Koka 10 min, vila 5 min').map(t => t.minutes), [10, 5]);

  // Köksläget: ordgräns framför, hela korta namn, småord och korta ord ger ingen träff
  assert.deepStrictEqual(stepIngredients('Fräs vitlöken', [{ name: 'lök' }]), []);
  assert.strictEqual(stepIngredients('Häll i öl', [{ name: 'öl' }]).length, 1, 'kort namn träffar som helt namn');
  assert.deepStrictEqual(stepIngredients('Häll i vatten.', [{ name: 'mango i bitar' }]), [], 'ord under tre tecken räknas inte');
  assert.deepStrictEqual(stepIngredients('Strö över färsk persilja.', [{ name: 'färsk koriander' }]), [], 'färsk är ett småord');
  assert.deepStrictEqual(stepIngredients('Skiva gul paprika.', [{ name: 'gul lök' }]), [], 'gul är ett småord');

  // Guide: mängder, format och omvandling
  const pa = app.parseAmount;
  assert.strictEqual(pa('0'), 0, 'noll är en giltig mängd');
  assert.throws(() => pa('-1'), { message: 'Ogiltig mängd: -1' });
  for (const s of ['1/2 dl', 'ca 1/2']) assert.throws(() => pa(s), /Ogiltig mängd/, s);
  assert.strictEqual(pa('10/4'), 2.5);
  assert.strictEqual(pa('3/10'), 0.3);
  assert.strictEqual(pa('12 1/2'), 12.5);
  assert.strictEqual(pa('1  1/2'), 1.5, 'flera mellanslag');
  assert.strictEqual(app.fmtAmount(1234.5), '1 235', 'heltal från 100');
  assert.strictEqual(app.fmtAmount(1234567), '1 234 567');
  const cu = app.convertUnit;
  assert.strictEqual(cu(1, { g: 1000 }, { g: 1 }), 1000, 'kg till g utan ingrediens');
  assert.strictEqual(cu(1, { g: 1000 }, { g: 100 }), 10, 'kg till hg');
  assert.ok(app.densityFor('ingefära, riven', [{ sv: 'ingefära' }]), 'allt efter komma räknas inte');
  assert.throws(() => cu(1, { ml: 100 }, { g: 1 }), { message: 'Volym och vikt kräver en ingrediens' });
  assert.strictEqual(cu(2, { ml: 100 }, { g: 100 }, 60), 1.2, '2 dl mjöl i hg');
  assert.strictEqual(cu(0.12, { g: 1000 }, { ml: 100 }, 60), 2, '0,12 kg mjöl i dl');
  const iu = app.isUnverified;
  assert.strictEqual(iu({}), false);
  assert.strictEqual(iu({ sources: [] }), false, 'ingen källa är inte samma sak som bara arket');
  assert.strictEqual(iu({ sources: ['https://docs.google.com/x'] }), true);
  assert.strictEqual(iu({ sources: ['https://docs.google.com/x', 'https://www.livsmedelsverket.se/'] }), false);
  console.log('Alla test OK (mutationskontroller)');
}
