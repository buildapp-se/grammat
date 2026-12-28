---
schemaVersion: 1
status: active
currentGoal: Hålla grammat i drift och stänga de sista punkterna före lansering i privat krets
nextAction: Ja från Patrik till att släppa grenen slapp/2026-12-28 (december plus novembers PR 2 till 7), sedan deployordningen under 2026-12-26 omgång 6. Därefter provar ägaren vänförfrågan mellan två riktiga konton
blockers:
  - OAuth-branding kräver Google Cloud Console med lösenordsinloggning, en agent kan inte göra det steget
  - Legacy-PIN kan inte rensas förrän julia och hans loggat in via Firebase
reviewedAt: 2026-12-28
---
**2026-11-02:** kontaktadressen är nu `kontakt@buildapp.se` (förut `kontakt@orgutveckling.se`). Integritetstexten version 1.4.

# Handoff

## 2026-12-28: december och november hopslagna (gren `slapp/2026-12-28`, väntar på Patriks ja)

Bygger på `kvot/2026-12-26` och tar in `merge/grammat-2026-11-05` (PR 2 till 7). Bara i `grammat-vantar`, aldrig till det publika repot före ett ja. Steg 1 i deployordningen under omgång 6 är därmed gjort, resten gäller oförändrat.

- **Där de två krockade gäller december:** ett recept med fel form indexeras inte alls (november städade det och visade resten), och en backup med ett recept utan ingredienser går att läsa in. Två tester från november är ändrade efter det.
- **Från november:** osäkra guidevärden märks, dubblett-id fäller inte sparningen, `indexRows` delas av workern och `reindex-all.js`, `normIngredient`, mutationstesterna.
- `test-ui.cjs` låser mobilvyn själv, eftersom jsdom 31 har `matchMedia`. `app.js?v=samlad-20261228`.
- **Verifierat:** alla fem testfilerna gröna. Inte provat: riktig inloggning, telefon, workern i produktion.

## 2026-11-04: backloggpunkter på grenen `claude/backlog-2026-11-04` (staplad på mutationsgrenen, PR #7)

Bara det som går att koda utan ägarens beslut; inga nya funktioner, ingen deploy, ingen D1.

- **`normIngredient`** i `app.js` ersätter de två nästan lika kopiorna av ingrediensreglerna i
  `normalizeState` och `importRecipe`. Bara felmeddelandet skiljer. Beteendet oförändrat, versionsfrågan
  på `app.js` därför inte höjd. Strykers `mutate` är nu `app.js:1-442` (exporten flyttade upp).
- `node test.js`, `test-friends.cjs`, `test-ica.cjs` och `test-ui.cjs` gröna.
- Resten av BACKLOG väntar på ägaren (inloggade kontroller, OAuth-branding, legacy-PIN, innehåll,
  riktig telefon) eller är designfråga (guidens 17 px-länkar).

## 2026-11-04: mutationstest på grenen `claude/mutation-2026-11-04` (staplad på samlingsgrenen)

Audit-kolumnen Mutation. Stryker 9 med command runner (`node test.js`) på de rena funktionerna i
`app.js` (rad 1-447), inte UI-delen. Kör: `npm i --no-save @stryker-mutator/core@9 && npx stryker run`,
cirka 40 sekunder. Konfigurationen i `stryker.config.json`, rapporterna i `reports/` (ignoreras).

- **57,55 % före, 92,49 % efter** (1 185 mutanter). Nya kontroller i block 20 i `test.js`: bland annat att
  `LABELS` och `COURSES` är lika i `app.js` och `worker/worker.js`, hela utdatan från `aggregate`,
  `normalizeState` och `parseImport`, felmeddelandena, gränserna i `spiceHint`, `stepTimers` och
  `parseAmount`, samt måttomvandlingen.
- Ingen produktionskod ändrad, ingen bugg hittad.
- **89 överlevande, granskade:** stoppordlistan i köksläget (17, data), visningstexter (`CAT_LABELS`,
  `LABEL_TEXT`, `AI_PROMPT`), kodstaketsreglerna i `parseImport` (likvärdiga: JSON plockas ut med
  klammerindex ändå), grenordningen i `icaItems` (kryddmåttet räknas bara där det används),
  `|| []`-reserver och gränsfall som `n >= 100` mot `n > 100` som ger samma tal.
- Noterat utan ändring: ingrediensnormaliseringen finns i två nästan lika kopior (`normalizeState`
  och `importRecipe`). Testerna låser båda.

## 2026-11-04: samlingsgren `claude/samlad-2026-11-04`

Slår ihop PR #3 (märkning av osäkra guidevärden) och PR #2 (förbättringsrundan nedan) utan konflikter.
Gemensam version `app.js?v=overifierat-a11y-20261104` ersätter båda grenarnas versionsfrågor; `GUIDE_V = '20261104'`
från PR #3. Ingen deploy. Workern behöver deployas efter merge för att PR #2:s workerändringar ska gälla.

## 2026-11-04: förbättringsrunda på grenen `claude/forbattringar-2026-11-04` (PR #2, inte mergad)

Inga nya funktioner, ingen deploy, ingen D1. PIN-inloggningen, `authhost/` och receptinnehåll orörda.

- **Worker:** `null` eller dubblett-id i en rå PUT /state gav 500 och inget sparades (primärnyckeln
  i `recipes_index`). `indexRows` hoppar över dem, `sanitizeIndexed` typar även titel, steg och
  ingredienser så ett trasigt recept i `/feed` inte kraschar sökningen hos andra. Test 18.
  **Kräver workerdeploy för att gälla.**
- **`worker/reindex-all.js`** kraschade på `require` (ESM) och hade annars indexerat `tags` och
  `src`. Nu ESM och delar `indexRows` med workern. Test 19 jämför mot PUT /state. Inte kört mot D1.
- **Direktlänk till någon annans recept** (fyndet från 2026-10-06) hämtar nu flödet i receptvyn och
  köksläget; tillbaka säger Allas recept när sidan öppnats direkt. Test i `test-ui.cjs`.
- **a11y:** köksläget har `h1` och `role="progressbar"`, köttbitarnas SVG `role="group"`,
  `integritet.html` har `<main>` och 44 px länkar utanför texten. axe 20 fynd före, 0 efter
  (13 sidor × 390/1280 px × in/utloggad, lokal worker på SQLite).
- **Start:** `starter.json` och `nutrients.json` hämtas parallellt, `nutrients.json` har versionsfråga.
- Version: `app.js?v=a11y-20261104`. Hämta inte den adressen innan Pages publicerat (cachefällan 2026-09-25).
- `test-ui.cjs` kräver `npm install --prefix backups/test-deps --no-save jsdom@29.1.1` i en ny klon.
- **Inte verifierat:** riktig telefon, riktig Firebase-inloggning, workern i Cloudflare.

## 2026-10-21: Skicka till ICA

Listans rubrikrad har tre ikonknappar med tooltip: Kopiera, Skicka till ICA-listan och Töm listan (⋯-menyn på listan borttagen 2026-10-21, Patrik hittade inte valen där). ICA-knappen syns för kontona `patrik` och `julia` (`ICA_ACCOUNTS` i `app.js` och `worker/worker.js`). `icaItems` gör det obockade till rader med mängd och enhet: styck när receptet har det, kryddmått för små skafferimängder, annars avrundad vikt eller volym. Egna rader går som text. Appen anropar `POST /ica` i workern (`worker/ica.js`), som lägger raderna på den delade ICA-listan "tjööööp" (`ICA_LIST` i `wrangler.toml`) via ICA-appens inofficiella API. Inloggning: secrets `ICA_USERNAME` (personnummer) och `ICA_PASSWORD` på workern, token och egen klient i tabellen `ica` (`migrations/0002_ica.sql`, körd remote). Workern förnyar token själv och loggar in igen när förnyelsen dör (högst 90 dagar), inget handgrepp behövs. Byter Patrik ICA-lösenord: `wrangler secret put ICA_PASSWORD` i `worker/`. Artikelindexet `worker/ica-articles.json` är kopierat från Metarecept (repot `recept`). Worker deployad version `62e2d5c3`. Tester: `test-ica.cjs` (behörighet, validering, radernas form) och test 10 i `test.js`. Full inloggning, klientregistrering och förnyelse provade skarpt i Node mot ICA. **Inte provat:** inloggningen inifrån Cloudflare (ICA kan neka deras IP) och menyvalet i inloggad webbläsare.

## 2026-10-06: nattbatch på grenen `batch/2026-10-06` (mergad till main och deployad 2026-10-07)

Mergad till main 2026-10-07 på Patriks order, vilket är deploy av frontend (Pages). Inga ändringar i workerkoden, ingen D1.

- **Länk från receptrad till måttomvandlingen.** Varor vars namn finns i guidens
  densitetstabell får "↔ dl" (gramrader) eller "↔ g" (ml-rader) efter mängden. Länken öppnar
  omräknaren under Guide, Mått, förifylld med radens mängd för valda portioner. Namnet matchas
  exakt mot `sv` utan parentes eller mot nya fältet `aka` i `guide.json` (`densityFor` i
  `app.js`), aldrig på delsträng. Länken stryker inte raden.
- Val tagna åt Patrik: receptvyn hämtar nu `guide.json` (98 kB okomprimerad, en gång per
  session) i bakgrunden och ritar om raderna när den kommit, utom när ett fält har fokus.
  `loadGuide` försöker inte igen efter ett fel förrän sidan laddas om: tidigare hämtade
  guidefliken om i en slinga utan nät. Adressen städas till `#/guide/matt` när omräknaren
  fyllts i, så bakåt går till receptet.
- **Egen kategori: byt namn eller ta bort i alla recept.** "Ändra" vid kategorins rubrik i Mina
  recept (mobil och dator) öppnar ett blad med namnfält och "Ta bort kategorin". `renameTag` i
  `app.js` ändrar `tags` i alla recept oavsett skiftläge och slår ihop med en kategori som redan
  finns. Sparas direkt med vanliga `save()`, toast med Ångra i 4 s. Recepten rörs inte i övrigt.
- `worker/package-lock.json` incheckad (inga beroenden), `npm audit` ger 0 sårbarheter.
- Versioner: `app.js?v=kategori-20261006`, `GUIDE_V = '20261006'`.
- Verifierat: `node --check app.js`, `node test.js`, `node test-ui.cjs`, `node test-friends.cjs`,
  Playwright lokalt 375 och 1280 px (länkyta 44×44, radhöjd oförändrad 37 px, ingen sidscroll,
  inga konsolfel). **Inte verifierat:** riktig telefon, inloggat konto i riktig webbläsare.
- **Fynd, inte åtgärdat:** en direktlänk till ett publikt recept (`#/recept/5%7Ckottfarssas`)
  visar "Receptet finns inte." för den som inte först öppnat Allas recept. Samma i produktion,
  `findRecipe` i `app.js` känner bara flödet när det redan hämtats.
- Hoppat över: guidens overifierade värden (källor saknades redan i förra researchen, och det
  är ett livsmedelssäkerhetsval vad som ska stå kvar), taggknappar i Allas (villkorad av om
  sökningen räcker), allt under Före lansering och Verifiering (kräver Patrik, Julia eller telefon).

## 2026-10-02: Guide v3, illustrationer och rekommendationer

- Köttbitar använder Codex-genererade illustrationer (`guide-img/*.webp`) med snitt,
  etiketter och streck ovanpå. Handskriven SVG gav för fula djur. Pipeline i
  `docs/guide-art/` (PROMPT.md, prepare.py, geometry.py), beskriven i CONTEXT.
- Sous vide och ugn: en rad per detalj, alternativen i kolumner. Vanliga grader i rubriken
  (Blodig, Rosa, Ljust rosa, Medium, Genomstekt, Klar), övriga i en andra tabell sorterad
  från minst till mest tillagat. Rekommenderat alternativ har ljusröd ruta.
- Ugn har tid och ugnsvärme per grad för en angiven storlek (`refSize`), med friskrivning.
  Tiderna är delvis interpolerade, se `docs/guide-research/SOURCES-rec-ugntider.md`.
  Minst säkra: julskinka sous vide, pulled pork 6–8 h, revbensstek 48–72 h.
- Mått: "Gram per mått, per ingrediens" ligger sist.
- Verifierat: tester gröna, Playwright 375 och 1280 px, ingen horisontell scroll.

## 2026-09-30 kväll: Guide v2

- Sous vide och ugn visas som tabeller, en per djurgrupp, en rad per tillagningsgrad.
  Detaljnamnet länkar till kortet med noter och säkerhet. Ugnstiden står under namnet.
- "Styckning" heter nu **Köttbitar** (`#/guide/kottbitar`), gamla adressen fungerar.
- De 17 delar som saknade etikett i bilden har streck + text utanför. `node test.js`
  failar om en del saknar text i bilden.
- Verifierat: tester gröna, Playwright 375 och 1280 px, ingen horisontell scroll.

## 2026-09-30: Guide, femte fliken

- Ny flik **Guide** (`#/guide/sousvide|ugn|styckning|matt`), publik, data i `guide.json`
  (72 kB, hämtas vid första besöket). 44 sous vide-rader, 43 ugnsrader, 44 styckdetaljer
  (nöt 18, gris 11, lamm 9, kyckling 6) med svenska, engelska och andra namn, samt
  omvandlare, 42 densiteter, gasugn och gamla svenska mått.
- Research mot Baldwin, Serious Eats, ChefSteps, Svenskt Kött och Livsmedelsverket, med
  Patriks länkade crowdsourcade ark som utgångspunkt. Avvikelser från arket, t.ex.
  picanha = rostlock (inte rostas), short ribs = revbensstek, hamburgare 70 °C enligt
  Livsmedelsverket, står i `docs/guide-research/SOURCES.md`. Råsocker och panko uteslöts
  eftersom källa saknades.
- Styckningsschemat är schematiskt: polygoner klippta mot en siluett, vald del via URL
  (`location.replace`, så bakåtknappen inte stegar genom varje del). Delkortet visar tider
  för sous vide och ugn direkt.
- Verifierat: `node test.js` (omvandling och datakontroll), `node test-ui.cjs` (guiderutter),
  Playwright 375, 720 och 1280 px, utan horisontell scroll i någon vy.

## 2026-09-30: inloggning max 400 px på dator

- `#view` breddas till 920 px från 1000 px (receptgriden), vilket drog ut Google-knappen och
  e-postfälten. Nu wrappas `loginForms` i `.login{max-width:400px}` och `.invite-actions` har
  samma tak. Mobil oförändrad. Verifierat i Playwright 375 och 1280 px, live på buildapp.se.

## 2026-09-25: Att testa och egna kategorier

- **Att testa** är en sjätte fast kategori (`course: 'testa'`) i `COURSES` i `app.js`,
  `worker/worker.js` och `worker/reindex-all.js`. AI-importprompten nämner den inte med
  avsikt: modellen ska gissa rättens riktiga kategori.
- **Egna kategorier**: fältet `tags` (max 10, 30 tecken, unika oavsett skiftläge, `normTags`).
  Fri text i redigeraren, kommaseparerad, med dina befintliga som ledtråd. Ett recept kan stå
  i flera. Visas som egna avsnitt efter de fasta under Mina recept, sökbara. Privata:
  `sanitizeIndexed` stryker `tags`, så de når aldrig Allas, Vänner eller profilsidor.
  Workern deployades före frontend av samma skäl (version `cf1d531b`).
- Val tagna åt Patrik: egna kategorier och taggar är samma fält, inte två system. Egna
  avsnitt ser ut som de fasta, ingen markering.
- **Cachefälla**: hämta aldrig `app.js?v=NY` innan Pages har publicerat, edgen cachar då
  gamla filen under nya nyckeln i timmar. Polla `buildapp.se/grammat/?nc=<slump>` tills
  nya versionen syns, hämta app.js först därefter. Hände i dag, löst med ny versionsnyckel.
- Loggans träffyta var redan 44 px (fixad 2026-09-16), backlogpunkten var inaktuell.
- **Senare samma kväll**: Att testa står först i `COURSES`. Egna recept får en rullista för
  kategorin direkt i receptvyn (`data-course-pick`). **Publika taggar** i fältet `labels`: fast
  lista `LABELS` (kost, snabbt, tillfälle, kök), valt efter ICA:s och Köket.se:s filter som båda
  är kuraterade. Kryssrutor i redigeraren, knappar i receptvyn som söker på taggen, sökbara i
  alla listor. Workern vitlistar mot samma lista (hålls i synk för hand i `app.js` och
  `worker/worker.js`). AI-importen sätter taggar. Egna kategorier visas i receptvyn med
  streckad ram. Worker `fc7ca378`, frontend `labels-20260925`, verifierat live.

## 2026-09-17: AP8, listorna som innehållsförteckning från 700 px

Mockup H och arbetspaket AP8 ur Claude Design-projektet
`c84b2c87-41f3-4778-9843-cb3370ee625d`. Från 700 px ritas Mina recept, Allas recept,
Vänner och användarsidan som numrerade rader (serif 24 px, 68 px höga) med klistrad
vänsterspalt: rubrik 44 px, antal, sök, register. Sidhuvudet blir en rad: logga, flikarna,
"+ Nytt recept" och kontoinitial. Under 700 px är AP1 till AP7 orörda.

Hur: `desk = matchMedia('(min-width:700px)')` i `app.js` väljer `tocLayout()` i de fyra
vyerna och ritar om när brytpunkten passeras. Knapparna är de befintliga (`listBtn`,
`saveBtn`, utbrutna ur kortet och raden), så toast och ångra följer med. Löpnumren är en
CSS-räknare, inte text i DOM. Registret är knappar, inte `#`-länkar: hashen är appens
router och ett ankare hade bytt vy. Sidhuvudet görs med `display:contents` på
`.brand-row`, ingen ny markup utom ` recept` i "+ Nytt" (visas från 860 px).
Versionsfrågan `app.js?v=ap8-20260917`.

Val tagna åt Patrik:
- Recept i listan står bara under "I listan", som på mobilen (AP3). Mockupens antal
  (2+18+3=23) tyder på dubblering, men då får samma recept två löpnummer.
- Registret: Mina recept rullar till avsnittet, Allas filtrerar (enligt AP8), Vänner har
  en rad per vän (följer AP6:s gruppering) plus Förfrågningar i burgundy och Dina vänner.
- Mellan 700 och 859 px hamnar metaraden under titeln. Vid 700 px rann långa titlar annars
  in i den, mätt.
- "Klistra in från AI" nås som förut via "+ Nytt". "+ Nytt" visas som förut bara på
  Mina recept, inte i alla vyer som mockupens sidhuvud antyder.
- Inte byggt: "… 13 till". AP8-texten nämner det inte, registret sköter navigeringen.
- Övriga vyer (recept, lista, konto) behåller bredden 640 px, 920 px från 1000 px.

Verifierat: `node --check app.js`, `node test.js`, `node test-friends.cjs` och
`node test-ui.cjs`, som nu har en desktopkörning (jsdom saknar `matchMedia`, testet
sätter den): Vänner per vän, filtret i Allas, I listan utan dubblett. Lokalt i Chrome:
mått mot AP8 (960 px innehåll, 220 px spalt, 48 px lucka, rad 68 px, knapp 44×44),
sex bredder 375 till 1280 i Mina och Allas utan överlapp, sidscroll eller ytor under
44 px, sök med bibehållet fokus, ingen rad byter höjd vid hovring, inga konsolfel.
**Inte verifierat:** Vänner och användarsidan inloggat i riktig webbläsare (bara jsdom).

**Fynd, rättat samma dag på Patriks order:** ✓ i Allas och Vänner (`data-remove-allas` i
`bind()`) tog bort det sparade receptet med ett klick, utan ångra, och en redigerad kopia
var då borta. Nu: toast "Borttaget ur mina recept" med Ångra i 4 s, som lägger tillbaka
receptet på sin plats med listval och strukna rader. Sparräknaren på servern (`unsave`)
rörs först när ångra-fönstret gått ut. Prövat i `test-ui.cjs`. Versionsfrågan
`app.js?v=angra-20260917`. Bra att veta: ett sparat recept är en fullständig kopia i ens
egen state, det finns kvar även om ägaren tar bort originalet eller sitt konto.

**Fälla:** sessionen började på en lokal `main` som låg tio commits efter fjärren, och
AP8 byggdes först mot koden före AP1 till AP7. Kör `git fetch` innan arbete i det här
repot, grenar slås ihop på GitHub från andra sessioner. Det kasserade försöket
(`4fd28b4`, grenen `ap8-stale`) raderades av Patrik samma dag, det nådde aldrig GitHub.

## 2026-09-16 kväll: designgenomlysningen AP1 till AP7 byggd på branchen `design-genomlysning`

Claude Designs genomlysning (15 fynd, sju arbetspaket, mockups A till G) är
implementerad som ett paket per commit i byggordningen AP1 → AP2 → AP3 → AP5 →
AP4 → AP7 → AP6. Allt under "Fungerar redan, lämnas ifred" är orört: gram med
styckmängd i parentes, avdelningarna i listan, siffran i fliken, summering,
sök, egna rader, kopiera listan, wake lock, timer med ljud, vänförfrågningar,
hemliga recept, stryk-på-tryck, timerchips, näringsrad, AI-import, backup,
paletten och logotypen. Inga ändringar i `worker/`.

**Avvikelser från underlaget, medvetna:**

- Underlaget antar Firestore (`enableIndexedDbPersistence`). Backend är D1 via
  workern, så synkpillen i Lista bygger på appens egen kö (localStorage först,
  `PUT /state` 800 ms senare), `navigator.onLine` och online/offline-händelser.
  Misslyckad skrivning görs om när nätet kommer tillbaka. Service worker för
  själva appskalet offline är fortfarande "kanske senare" i BACKLOG.
- Enheten "st" i ingrediensformuläret är inte med: datamodellen räknar i g/ml
  (lämnas ifred) och styckantal finns som tredje raden "Ungefär N st".
- Google Fonts-länken är borta (systemtypsnitt enligt AP1). `integritet.html`
  laddar dem fortfarande själv, så policytexten stämmer, men den sidan är inte
  omstylad.
- Källraden per vara i listan (vilka recept som bidrar) försvann när hela raden
  blev tryckyta. Summeringen finns kvar, bara inte uppdelningen.
- Google-knappen har appens ram (AP7) i stället för Googles vita branding.

Verifierat: `node --check app.js`, `node test.js`, `node test-ui.cjs` gröna
efter varje paket (DOM-testet uppdaterat för ny nav, Lista, sheet och
#/hej-sidan). Skärmbilder i Playwright 375 px av alla vyer mot stubbat API.
**Inte verifierat:** riktig telefon (vibration, wake lock-texten, svep i
köksläget, navigator.share), Firebase-inloggning via #/hej-sidan i produktion.

Versionsfrågan är `app.js?v=ap6-20260916`. Nästa steg: merge till main
(= deploy), öppna appen på mobilen, ta skärmbilder och skicka till Claude
Design för andra genomgången.

## 2026-09-16: manuella timrar ritas vid sitt fält

Manuella timrar (fältet under stegen) ritades av `timerBar()` högst upp i receptvyn,
ovanför Ingredienser, medan stegtimrar ritas i sitt steg. Patrik: ser konstigt ut.
`timerBar()` flyttad till raden ovanför `timerForm`; stegtimrarna stannar i steget
(beslut Brain, "avgör du"). Versionsfrågan `app.js?v=timer-20260916`. `node --check`,
`node test.js`, `node test-ui.cjs` gröna, mätt lokalt i Playwright på 375 px: brickan
55 px ovanför fältet, under stegen.

Skärmbilder för Claude Design-genomlysningen ligger i
`backups/design-review-20260916/` (11 vyer, 375 px, utan rullningslist). Vänner och
Konto inloggat saknas, kräver Patriks konto.

## 2026-09-16: tryckytor 44 px

Loggan (31 px) och sidfotens Integritetspolicy (15 px) fick `min-height: 44px`
i `390c807`, pushad till main (Pages), mätt live med ux-checks: 0 ytor under
44 px. `node test.js` grönt.

## 2026-09-16: vänskapsmigrationen och workern publicerade, kontonamnet ur mejlen borta

Extern granskning av policytexter: `createFirebaseUser` tog mejlens lokaldel som
publikt kontonamn när Google-namn saknades. Nu bara Google-namnet, annars `kock`
med siffra; namnet byts under Inställningar (`PUT /name`). Policyn 1.3 säger det,
plus GitHub Pages som webbhotell och Firebase-koden från Googles CDN. Commit
`2b9f3ed`, pushad, policyn verifierad live.

**Publicerat samma eftermiddag på ägarens order** ("gör deploy på grammat"):
`wrangler d1 migrations apply recept --remote` (0001_friendships.sql, rent
additiv, `IF NOT EXISTS`) och `wrangler deploy`, version
`05baaae3-97bb-4bdd-ac07-e6d586631fbf`. Verifierat: `GET /friends` svarar 401
(fanns inte i den gamla workern, gav 404). **Ingen D1-export togs**: den
nekades 2026-09-11 och migrationen är additiv; D1 Time Travel är
återställningsvägen om något ändå gått fel. Konton som redan skapats med
mejlens lokaldel som namn rättas inte automatiskt; ägaren avgör om de ska ses
över för hand.

**Fynd på vägen:** frontend med vänner (`app.js?v=recept-konto-20260911`) var
live sedan tidigare mot ett API utan vänendpoints, trots att grinden sa
"pusha frontend sist". Stängt av deployen ovan.

## 2026-09-11: lokalt verifierat, publicerat 2026-09-16

Användarens beställning: rätta egna recept i Allas, flytta Logga ut direkt under
identiteten, ta bort namn/PIN-formulären från inloggning och Konto, förklara
JSON-backupen, döp Lista till Handla och ersätt grupper med ömsesidiga vänförfrågningar.
Allt är implementerat. Befintliga PIN-sessioner och serverns återställningsmöjlighet
finns kvar; användaren accepterar manuell hjälp för pappa vid behov.

Vänskapens beslut och datamodell finns i `docs/adr/0001-vanner.md`. Inga gamla
grupper omvandlas automatiskt till vänner. Inga produktionskonton har använts för
tester och inga riktiga vänförfrågningar har skickats.

Verifierat: `node --check app.js`, `node test.js`, `node test-friends.cjs`,
`node test-ui.cjs`, samt `npx --yes wrangler@4.108.0 deploy --dry-run`.
DOM-testet använder jsdom 29.1.1 i ignorerade `backups/test-deps`; installationen
står i testfilen. Verklig webbläsare och visuell mobil-QA saknas, CUA gav tom
webbläsarlista även efter återinitialisering.

**Publiceringsgrind:** D1-export till `backups/recept-before-friends-20260911.sql`
nekades av automatisk godkännandegranskning. Filen är inte en verifierad backup.
Be om uttryckligt tillstånd till den privata lokala exporten innan nytt försök.
Sedan, från `worker/`: export, `npx --yes wrangler@4.108.0 d1 migrations apply recept --remote`,
`npx --yes wrangler@4.108.0 deploy`, därefter git push och live-verifiering.
Frontend kräver nya Worker-API:t, så pusha den sist. Versionsquery är
`app.js?v=recept-konto-20260911`. Uppdatera status här och ADR efter publicering.

Tidigare driftanteckningar nedan beskriver den publicerade versionen före denna ändring.

## Läget just nu, tillägg samma kväll

**2026-09-08 kväll: timern larmar på iPhone, och nedräkningen sitter vid sitt steg.**

- **Ljudet på iPhone.** Safari är helt tyst så fort ringklockan står på ljudlöst, om
  sidan inte sätter `navigator.audioSession.type = 'playback'`. Det görs nu i samma
  knapptryck som skapar `AudioContext` (iOS 17+). `alarm()` väcker dessutom en
  suspenderad kontext innan tonerna spelas, annars blir larmet tyst efter en stund i
  bakgrunden. Chrome saknar `audioSession`, koden hoppar över den utan fel.
  **Vibration går inte att rädda:** Safari har ingen `navigator.vibrate` alls, en
  iPhone får ljudet och den röda brickan.
- **Nedräkningen ritas i steget** den startades från, i stället för i en klump under
  portionsraden. Varje steg-timer får en nyckel `receptId|stegindex|minuter`, och medan
  den går ersätter chippet knappen på raden. Stoppar man den kommer knappen tillbaka.
  Timers startade i det fria fältet saknar nyckel och ligger kvar i toppraden.
- **Minutfältet är förifyllt** med receptets första tid, i stället för att vara tomt.
- Versionsquery `app.js?v=timer-steg-20260908`. `node test.js` grönt, verifierat i
  Chrome: fältet visar 20 för köttfärssåsen, chippet hamnar på rätt rad, egen timer
  hamnar i toppraden, stopp återställer knappen, larmet går till "Klar!".

Läget för nästa session (människa eller agent). Arkitektur i `docs/PROJECT.md`, v2-planen i `docs/ARKITEKTUR.md`, historiken i `docs/TODO.md`. Öppna punkter står i `BACKLOG.md`.

## Läget just nu

**2026-09-08: sök, timer, Google-knapp. Pushat till main, ingen worker-ändring.**

- **Sökfält** överst i Mina recept, Allas recept och Vänners recept. Filtrerar på titel och ingrediensnamn medan man skriver (`matchesQuery` i app.js, ren funktion, testad). Söktexten delas mellan flikarna och överlever omrendering; tomma kursrubriker döljs, noll träffar ger "Inget recept matchar". Hela vyn ritas om per tangenttryck och fokus återställs, så tangentbordet på mobil tappas inte.
- **Timer i receptvyn.** Steg som nämner tid ("20 min", "1 tim", `stepTimers` i app.js) får en ⏱-knapp, plus ett eget fält "minuter" under stegen. Aktiva timers visas som chips under portionsraden, räknar ner varje sekund, blir röda med "Klar!" och kan tas bort med ✕. Vid noll: `navigator.vibrate` och tre toner via Web Audio (AudioContext skapas i själva trycket, annars vägrar mobilen ljud). Timers lever i minnet, inte i state: synkas inte, överlever inte omladdning. Känd gräns: i bakgrundsflik kan larmet dröja och vibration utebli.
- **Google-knappen** följer nu Googles branding-riktlinjer (ljust tema): vit, 1 px `#747775`, den färgade G-loggan som inline-SVG, Roboto 500 14 px (tillagd i Google Fonts-länken). Tidigare var det en röd lingonknapp med bara text, vilket såg oseriöst ut. "Koppla Google-inloggning" under Konto är oförändrad ghost-knapp, den är ingen inloggning.
- **`worker/package.json` med `"type": "module"`** tillagd: `node test.js` importerar `worker/worker.js` som ES-modul och Node 24 kräver deklarationen. Testet hade fallit tyst sedan Node uppgraderades. wrangler bryr sig inte om filen.
- Versionsquery höjd till `app.js?v=sok-timer-20260908`. Verifierat lokalt i Chrome (mobilbredd, alla tre flikar, timer till "Klar!", inga konsolfel utöver väntad 401 på `/friends-feed` utloggad). **Ej verifierat:** ljud och vibration på riktig telefon, headless Chrome saknar båda.

**Sedan 2026-08-27:** `integritet.html` (informationsplikt, länk i sidfoten) och Cloudflare Web Analytics på zonen. **Sedan 2026-08-05:** `authDomain` är `auth.buildapp.se`, prodtestad Google-inloggning. Detaljer och dead ends i `docs/TODO.md`.

## Nästa steg
1. **Patrik:** OAuth-branding (appnamn "Grammat", supportmail) på `https://console.cloud.google.com/auth/branding?project=grammat-78450&authuser=patz.lofgren@gmail.com`. Sista steget för consentskärmen.
2. **Patrik, på telefonen:** starta en timer på 1 min, lås inte skärmen, kontrollera ljud och vibration. Prova sökfältet med tangentbordet uppe.
3. **Patrik, inloggat:** bekräfta att Vänners recept bara visar julias "abc". Samtidigt: andra ägare i Allas, spara/ta bort, hemlig-toggle, kopiera-ikon, ta bort grupp.
4. Julia loggar in på delade kontot ("Skapa lösenord" under Konto), sen hans. Först då kan legacy-PIN rensas.
5. Julia tar bort "abc" i appen. Patrik rättar utkastsstegen (salsiccia, räkpasta, chili con carne, gazpacho) och kör om seeden, se `BACKLOG.md`.
6. Mobilverifiering i butik: logga in, wake lock, bocka ingredienser, ladda om mitt i, synk på andra enheten.

## Bra att veta
- **Agentrutin**: D1-export till `backups/` FÖRE riskabla ändringar/D1-migreringar/worker-deploy (kommando i `docs/PROJECT.md`). Senast 2026-08-04 21:22 (`recept-2026-08-04-212213.sql`).
- **Push = frontend-deploy** (GH Pages, ca 30 s). Privat krets (Patrik, Julia, hans), så pusha verifierat arbete utan att fråga, enligt regel 1 i `C:\dev\CLAUDE.md`. Worker-deploy är ett separat steg och kräver backup först.
- **Cloudflare-edgecache**: `max-age=14400`, `app.js` kan serveras gammal upp till 4 h efter push. Höj `app.js?v=...` i `index.html` vid varje frontend-ändring i app.js (`index.html` cachas 10 min). Alternativt purge exakt URL `https://buildapp.se/grammat/app.js` i Cloudflare.
- **Lokal verifiering**: `python -m http.server 8123 --bind 127.0.0.1` i repo-roten, öppna `http://127.0.0.1:8123/#/allas` i Chrome DevTools MCP. `/feed` går mot prod-API:t utan inloggning, så Allas fungerar direkt; Mina recept fylls genom "Lägg till i mina recept". Worker lokalt: `cd worker && npx wrangler@4.108.0 dev --port 8787` + peka om `const API` tillfälligt (återställ före commit).
- **Kontroller**: `node --check app.js`, `node test.js` (kräver `worker/package.json`, se ovan).
- **Två allowlists för authDomain**: Authorized redirect URIs på OAuth-klienten `266950913438-cvl3in8ropsic8hp6sf07e466df3i63j` i Cloud Console, och Authorized domains i Firebase Auth. Båda har `auth.buildapp.se` sedan 2026-08-05. Revert vid problem: `authDomain: 'grammat-78450.firebaseapp.com'` i `index.html`.
- **Certifikatet för `auth.buildapp.se`** går ut 2026-11-02, Firebase förnyar själv. CN är en främmande domän (delat certifikat), vår ligger i SAN-listan, det är normalt.
- **PowerShell 5.1**: citattecken i `git commit -m` mangalas, använd Bash-verktyget eller `-F fil`. `app.js` och `index.html` är CRLF på disk, `test.js` LF.
- **wrangler 4.107.1 är trasig på den här maskinen** (workerd kraschar med `std::terminate`). Pinna `npx wrangler@4.108.0`.
- **Dataobservation 2026-07-08**: julia/hans state krympte (12→0 resp. 11→1 recept), troligen avsiktligt. Återställning: `backups/recept-2026-07-07-145724.sql`.

## Granskning 2026-09-16

Cross-project audit run from elwyn-dash (session 5 in the daily note). Results written to `## Audits` in CONTEXT.md, findings appended to BACKLOG.md under `## Granskning 2026-09-16`. Headers on buildapp.se and the TLS grade are zone-level and are fixed once in Cloudflare, not here.

## Automated audit batch, 2026-10-06

Cross-project run from elwyn-dash with aifabriken `tools/audit-suite.ts` (headers, npm audit, secrets, Actions, markup, axe at one mobile viewport; TLS and Lighthouse not run). Results are the `(automated)` lines under `## Audits` in CONTEXT.md, findings under `## Granskning 2026-10-06` in BACKLOG.md. Markup pass and axe clean on the start page (manual review outstanding); npm audit blocked (no lockfile in `worker/`). `.gitleaksignore` gained the worktree fingerprint of the already reviewed public Firebase apiKey; secrets now pass. Headers fail is the shared buildapp.se CSP without `script-src` (zone Transform Rule, owned by elwyn-dash `docs/security.md` §Open 11), not something this repository can fix. No application code or deployment changed. `reviewedAt` was left alone: the goal and next action above were not reviewed.

## Session 2026-12-23: genomläsning av hela koden (klar, väntar på Patriks ja)

Gren `kvot3/2026-12-23` från origin/main, worktree `C:\dev\_wt\grammat-1223e`. Inget är pushat, mergat eller deployat, ingen produktionsdata är rörd. Fynden med commit står i BACKLOG under samma datum.

- **Vid deploy:** ta D1-export, deploya workern och pusha sedan frontend. Ingen migrering behövs, gammal och ny del fungerar med varandra. `app.js?v=dataskydd-20261223`.
- **Lokala `main` har en egen opushad commit** (b44f61c, osäkra värden i guiden). Grenen utgår från origin/main, så det blir konflikt när båda ska in (prövat med `git merge-tree`): exportraden i `app.js` (behåll `isUnverified` och `mergeStates`), slutet av `test.js` och HANDOFF (behåll båda) och versionsraden i `index.html` (ny nyckel).
- **Indexet** skrivs nu bara om när recepten ändrats. Redan indexerade rader får den nya kontrollen först då, eller med `worker/reindex-all.js`.
- **Namnen patrik och julia** kan inte tas, inte heller tillbaka efter ett eget namnbyte. Det görs i så fall i D1.
- **Tester:** `node test-flows.cjs` är ny (jsdom, samma installation som `test-ui.cjs`). Alla fem testfilerna gröna. Chrome headless mot lokal server med låtsas-API, 393 och 1280 px: inga sidfel, ingen sidscroll, oförändrad radhöjd.
- **Inte provat:** riktig Firebase-inloggning, riktig telefon, produktion, `wrangler deploy --dry-run`. Diffen är granskad av samma session, inte av en fristående granskare.

## Session 2026-12-23, omgång 5: oberoende granskning av dagens ändringar (klar, väntar på Patriks ja)

`reviewedAt` 2026-12-23. Gren `kvot5/2026-12-23` från `kvot3/2026-12-23`, worktree `C:\dev\_wt\grammat-1223j`. Ta in den här grenen i stället för kvot3, den innehåller allt. Inget är pushat eller deployat.

- **Läst:** hela diffen mot origin/main i `app.js`, `index.html`, `worker/` och testerna, med omgivande kod. Åtta fel från dagens ändringar och ett äldre rättade, se BACKLOG. Inget återställt.
- **Tester:** alla fem testfilerna gröna, `test-flows.cjs` har sju nya fall. `wrangler deploy --dry-run` går igenom. Chrome headless med låtsas-API på 393 och 1280 px (recept, lista, redigera, konto): inga sidfel, ingen sidscroll, tappat svar följt av ångrad bock blir rätt.
- **Live, bara läst:** `index.html` och `app.js` på buildapp.se/grammat är identiska med origin/main (ed3685e), inga konsolfel. Dagens rättningar är alltså inte live.
- **Krock med lokala `main` (b44f61c):** samma fyra filer som sessionen ovan anger. Deployordningen ovan gäller.
- **Inte provat:** riktig Firebase-inloggning, riktig telefon, workern i produktion.

## Session 2026-12-26, omgång 6: felinjicering (klar, väntar på Patriks ja)

`reviewedAt` 2026-12-26. Gren `kvot/2026-12-26` från `kvot5/2026-12-23`, worktree `C:\dev\_wt\grammat-1226c`. Ta in den här grenen, den innehåller kvot3 och kvot5. Den ligger bara i det privata repot `buildapp-se/grammat-vantar` (`git push https://github.com/buildapp-se/grammat-vantar.git kvot/2026-12-26`, kontrollera först med `gh repo view` att det är privat). Aldrig till `origin` före ett ja: det är publikt och grenen beskriver fel som finns live.

**Var det användaren skriver finns, och när det är bekräftat**

| Skrivning | Sanningen | Bekräftad när | Obekräftat |
|---|---|---|---|
| Recept, val, bockar, egna rader (inloggad) | `users.state` i D1 | `PUT /state` svarat, `sync:dirty` borta | i localStorage, slås ihop vid nästa hämtning |
| Samma, utan konto | localStorage | direkt | läggs till i kontot vid inloggning |
| Allas recept | `recipes_index`, härlett | samma batch som state | följer alltid state |
| Vänner, kontonamn, sparräknare | D1 | svaret | vänner och namn visar felet, räknaren räknas om |
| ICA-listan | ICA | svaret | felet visas, inget sparas hos oss |
| Timer, halvskrivet recept | minnet | aldrig | försvinner vid omladdning, med avsikt |

**Vad ett ja lägger ut**
1. Allt i BACKLOG under Genomläsning 2026-12-23, Oberoende granskning 2026-12-23 och Felinjicering 2026-12-26.
2. Workern: `rev` och 409, indexet skrivs bara när recepten ändrats, felformade recept indexeras inte, patrik och julia går inte att ta som namn.
3. `reindex-all.js` körs inte av sig själv.

**Deployordning**
1. Slå ihop med lokala `main` (b44f61c, egen fråga om den ska med). Konflikt i `app.js` (exportraden), `test.js`, `index.html` (versionsraden, behåll `tvaenheter-20261226` eller nyare) och `HANDOFF.md`. Kör alla fem testfilerna.
2. D1-export till `backups/`. Ingen migrering.
3. Workern (`npx --yes wrangler@4.108.0 deploy` i `worker/`). Skriv upp föregående version från `wrangler deployments list` först.
4. Pusha `main`, det är frontend-deployen. Polla `index.html` tills nya versionsfrågan syns innan `app.js` hämtas.

Workern först: gammal klient fungerar mot ny worker. Ny klient mot gammal worker fungerar också, men utan skyddet mot två enheter.

**Backa**
- Frontend: `git revert -m 1 <merge>`, höj versionsfrågan, pusha. Gamla koden har kvar felet att ett recept utan namn eller ingredienser tömmer den lokala kopian, så backa bara vid något värre.
- Workern: `npx --yes wrangler@4.108.0 rollback <version>`. Databasens form är oförändrad. De två delarna kan backas var för sig.

**Verifierat:** alla fem testfilerna gröna (`test-flows.cjs` har 16 nya fall). `wrangler deploy --dry-run`. Riktig worker med lokal D1 och Chrome på 393 och 1280 px: två enheter bockar samtidigt och båda finns kvar, två flikar följer varandra, 409, texten vid för stor data, inga sidfel, ingen sidscroll. 500 varv synlig flik och vybyte: 46 lyssnare och 229 noder före och efter, minnet 2,8 till 3,0 MB.

**Inte provat:** riktig Firebase-inloggning, riktig telefon, workern i produktion.

## Session 2026-11-04: granskad märkning i guiden

Osäkra uppgifter får märkning även när en post har en blandning av källor. 14 poster får unverified och äggets alternativ 70 grader får egen flagga. Oberoende genomgång jämförde samtliga datafält: inga tider, temperaturer, säkerhetstexter, källor eller styckningsdata ändrade. Den ursprungliga kandidatens luckor i grönsakernas översikt, styckningsvyn och äggalternativets tabellcell är rättade. Båda cacheversionerna höjda till 20261104.

node --check app.js, node test.js och node test-ui.cjs godkända. Riktig Edge utan externa anrop visar märkning i grönsaksöversikt, viltkort, styckningsvy och endast den osäkra äggcellen; verifierad entrecôte är omärkt och inga sidfel uppstod. Oberoende andra granskare fann äggluckan och inga andra blockerande fynd. Källvärdena är fortsatt overifierade, de har bara märkts tydligt. Ingen Worker/D1-ändring, push eller deploy.
