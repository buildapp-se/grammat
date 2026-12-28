# Backlog

Kort lista över det som faktiskt är öppet. Den fullständiga historiken och alla
avklarade punkter står i `docs/TODO.md`, som är den längre arbetsanteckningen.

## Före lansering

- [ ] Patrik bekräftar inloggat i webbläsaren att Vänners recept bara visar skapade
  recept. Ska visa exakt ett recept från julia ("abc"). Data- och API-nivån är
  verifierad 2026-08-04.
- [ ] OAuth-branding i Google Cloud Console (appnamn "Grammat" m.m.). **Blockerad för
  agent:** konsolen kräver lösenordsinloggning och hoppade till fel Google-konto.
  Måste göras av Patrik som `patz.lofgren@gmail.com`, länk i `HANDOFF.md`.
- [ ] Rensa legacy-PIN när sista kontot är kopplat till Firebase. Kontrollera med
  `SELECT name FROM users WHERE firebase_uid IS NULL`; systemkontot räknas inte.
  Läget 2026-08-04: julia och hans saknar fortfarande `firebase_uid`.
- [ ] Julia tar bort testreceptet "abc", det ligger i det publika flödet. Görs i appen
  av henne, inte med SQL: indexet skrivs tillbaka vid hennes nästa sparning.

## Innehåll

- [ ] Guiden: värden som bara stöds av det crowdsourcade arket (vilt sous vide, julskinka,
  lammlägg, rabarber, omelett, ägg 70 °C) och ugnstider för grönsaker utom rotfrukter är
  overifierade. Lista i `docs/guide-research/SOURCES.md` under "uncertain".
- [x] Guiden: länka från ingredienser i recept till måttomvandlingen (dl ↔ g). Byggt 2026-10-06:
  varor som finns i densitetstabellen får "↔ dl" eller "↔ g" på raden, omräknaren öppnas förifylld.

- [ ] Rätta utkastsstegen (salsiccia, räkpasta, chili con carne, gazpacho, utkast
  skrivna 2026-08-04) så de stämmer med hur ni faktiskt lagar rätterna, och radera
  utkastraden längst ner i vart och ett. Kör om
  `node worker/seed-grammat.js > worker/seed-grammat.sql` + execute mot remote
  efteråt, annars ändras bara den utloggade vyn.

## Verifiering

- [x] iPhone-fixen verifierad och committad 2026-09-08. `navigator.audioSession.type =
  'playback'` sätts vid start (annars är Safari helt tyst när ringklockan står på
  ljudlöst) och `alarm()` väcker en suspenderad AudioContext före tonerna. Chrome saknar
  `audioSession`, koden hoppar över den utan fel, och timern larmar som förut.
  Vibration går inte att rädda, Safari saknar `navigator.vibrate` helt.
- [ ] Timer på riktig telefon (byggd 2026-09-08): ljud vid noll, med skärmen på, och
  med telefonen på ljudlöst. Headless Chrome kan inte testa det.
- [x] Riktig mobilverifiering i butik: logga in, wake lock, bocka ingredienser,
  ladda om mitt i och kontrollera synk på andra enheten. **Struket som väntande 2026-12-28 efter Patriks ja: inte provat, Patrik hör av sig vid fel.**

## Kanske senare

- [ ] Service worker för offline, bara om täckningen i butiken visar sig vara dålig.
- [ ] Fler recept ur `recept 2.mht`. Pausad på begäran.
- [x] (rättad 2026-10-30) Timer i bakgrundsflik: larmet kan dröja och vibration utebli när fliken inte
  är aktiv. Notification API via service worker om det visar sig störa i köket.

## Granskning 2026-09-16

Fynd från cockpitens granskningskolumner (Lighthouse mobil, W3C, UX-skript, headers, TLS, OWASP). Mätvärdena står under `## Audits` i CONTEXT.md.

- [x] `[P3]` UX, Fitts: logotyplänken "grammat." är 44 px (fixad 2026-09-16, mätt 2026-09-25).

## Kategorier och taggar

- [x] `[P3]` Byta namn på eller ta bort en egen kategori i alla recept på en gång. Byggt
  2026-10-06: "Ändra" vid kategorins rubrik i Mina recept, med Ångra.
- [x] Publika taggar, fast lista, sökbara (2026-09-25).
- [x] (rättad 2026-10-30) `[P3]` Taggknappar som filter överst i Allas recept, om sökningen inte räcker.

## Granskning 2026-10-06

Fynd från den automatiska sviten (aifabriken `tools/audit-suite.ts`: headers, npm audit, secrets, Actions, markup, axe). Mätvärdena står som `(automated)`-rader under `## Audits` i CONTEXT.md.

- [x] `[P3]` npm audit kan inte köras: `worker/` saknar `package-lock.json`. Låsfil incheckad 2026-10-06, `npm audit` i `worker/` ger 0 sårbarheter (inga beroenden).

## OWASP 2026-10-30 (Mistral Large, lästa mot koden av Claude)

- [x] (rättad 2026-10-30) P1 `GET /allas-recept` (`worker/worker.js:244-255`) skickar `tags` från alla konton, trots beslutet att egna kategorier är privata. Stryk fälten eller ta bort endpointen och klientens fallback.
- [x] (rättad 2026-10-30) P2 `recipe.source` valideras inte på servern (`sanitizeIndexed`). Klienten är rättad, servern bör också köra `safeUrl`.
- [x] (rättad 2026-10-31) P2 CORS `*` på alla API-svar och ingen `Cache-Control: no-store` på `/state`; ingen `script-src` i zonens CSP.

## Genomläsning 2026-12-23 (grenen `kvot3/2026-12-23`, inte pushad eller deployad)

Alla rättade punkter återskapades först med ett test eller en mätning mot gamla koden.

- [x] P0 Ett recept med bara blanksteg som namn tömde hela kontot vid nästa laddning (35dc1f0).
- [x] P0 Bockar och ändringar gjorda utan nät försvann vid omladdning. En misslyckad hämtning följd av nät skrev föregående kontos recept över det inloggade kontots, och ett nytt konto i samma webbläsare fick föregåendes recept (39707f2).
- [x] P1 Ändra och spara ett recept tappade gruppnamn, "köps inte" (vatten) och styckenhet (klyftor blev st) (23bebbf).
- [x] P1 "Radera kontot" med inloggning äldre än fem minuter raderade serverdatan men inte inloggningen, så kontot återskapades (31f479c).
- [x] P1 worker: ett felformat recept via rå PUT kraschade Allas recept för alla. `/allas-recept` skickade osanerade recept och sparade kopior (d9d85ff).
- [x] P2 Bocken i Allas gjorde inget på recept sparade utan konto (56d18b3). Inbjudningslänk skickade vänförfrågan åt redan inloggade (bb493bf). Halvskrivet recept tömdes när inloggningen laddat klart (7731194). Direktlänk till publikt recept gav "finns inte" (2332222).
- [x] P2 worker: ett ledigt `patrik` eller `julia` gick att ta och gav tillgång till ICA-listan (4a7446c). `reindex-all.js` gick inte att köra och hade släppt egna kategorier och kopior (0b204de).
- [x] P3 "2 hönsägg" blev en timer på två timmar, "1/2 timme" också (8639cc0). Nollmängd fällde hela ICA-sändningen (9377e56). Ingredienser gick inte att stryka med tangentbord, fokus tappades vid varje bock (6535c01). Backupens datum var UTC (8195593).
- [x] P3 fart: en bock i listan skriver 1 rad i D1 i stället för hela receptindexet (21 till 40 rader med 20 recept, index oräknade) (59cf8a9). Första vyn 668 till 355 ms med 300 ms per fil (6d49687).
- [x] (rättad 2026-12-26) P3 En flik som stått öppen länge hämtar inte serverns state innan den sparar, så den kan skriva över en annan enhets ändring. Följer beslutet "sista skrivning vinner". Förslag: hämta när fliken blir synlig.
- [ ] P3 En avbockad vara ligger kvar som avbockad om receptet tas ur listan och ett annat recept senare behöver samma vara. Den hamnar då direkt i vagnen tills listan töms. Smaksak, Patrik avgör.

## Oberoende granskning 2026-12-23 (grenen `kvot5/2026-12-23`, ovanpå `kvot3/2026-12-23`, inte pushad)

Fel som genomläsningens egna ändringar förde in. Vart och ett återskapades med ett test som föll före rättningen.

- [x] P1 Försvann svaret på en sparning som ändå nått servern kom ångrade bockar tillbaka, och ett nytt recept som ändrats blev en dubblett (76b05c3).
- [x] P1 En oläslig lokal kopia med osparat-märke tolkades som att allt raderats och tömde kontot (76b05c3).
- [x] P2 Ett försenat svar på hämtningen skrev över det som redan sparats (76b05c3).
- [x] P2 "Köps inte" följde med när vatten skrevs om till en annan vara, som då aldrig hamnade i listan (063a7d5).
- [x] P2 En orörd redigerare behöll den gamla lokala versionen och skrev den över serverns (063a7d5). Halvskriven egen rad försvann när nätet kom tillbaka (063a7d5).
- [x] P3 En backup med ett recept utan ingredienser gick att ladda ner men inte att läsa in (063a7d5). Startad timer flyttade fokus till samma tid i ett annat steg (063a7d5).
- [x] P3 Konto gick att rulla 77 px i sidled på 393 px, det dolda filfältet stack ut. Fanns före i dag (b0c6080).
- [x] (bekräftad med test och rättad 2026-12-26) P3 Två enheter som sparar i samma ögonblick kan lämna receptindexet i otakt med kontot (59cf8a9 hoppar över indexet när recepten är oförändrade). Rättas vid nästa receptändring.

## Felinjicering 2026-12-26 (grenen `kvot/2026-12-26`, ovanpå `kvot5/2026-12-23`, inte live)

Varje rättad punkt har ett test i `test-flows.cjs` som föll på koden före rättningen.

- [x] P0 En telefon som legat öppen raderade recept som partnern lagt till, så fort man bockade en vara. Två som bockade samtidigt tappade den enes bock. Nu 409 och hopslagning, hämtning när fliken blir synlig, och flikar i samma webbläsare följer varandra. Godkänt förslag 1e9c48f37b7555fa.
- [x] P0 (från grenen, ej live) Oläsbar lokal kopia plus en ny rad före inloggningen tömde hela kontot.
- [x] P1 PIN-konto (julia, hans): tappades nätet just när Google kopplades slängdes PIN-token och ett nytt tomt konto fylldes, som sedan spärrade kopplingen. Nu är man kvar i PIN-kontot och får veta varför.
- [x] P1 Recept skrivna utan konto försvann vid inloggning på ett konto som redan hade recept. Nu läggs de till.
- [x] P1 Ett konto raderat på en enhet laddades upp och publicerades igen av en annan enhet som var inloggad.
- [x] P2 Utloggning inom 0,8 s efter en ändring slängde den. Nu skickas den först, och går det inte kommer en fråga.
- [x] P2 Över 256 kB sa sidan "synkas sen" fast servern aldrig tar emot. Nu står det "Sparas bara här: För mycket data".
- [x] P2 Full lagring i webbläsaren: ändringen varken visades eller skickades, utan besked. Nu visas och skickas den, med varning.
- [x] P2 Tillfälligt serverfel gjordes inte om förrän nästa ändring. Nu nytt försök efter 60 s.
- [x] P3 Dubbeltryck på ICA-knappen skickade listan två gånger. Töm listan, ny rad, Ångra: listan kom tillbaka på skärmen men inte på servern.
- [ ] P3 När ett konto raderats skapar en annan inloggad enhet en tom rad i `users` (bara namnet) så länge dess inloggning gäller, högst en timme. Kräver en spärrlista i D1 (migrering). Ja eller nej?
- [ ] P3 `login_attempts` får en rad per namn någon provar på `/login`, även namn som inte finns, och städas aldrig. Försvinner när PIN-inloggningen tas bort.
- [ ] P3 Loggar man ut, skriver ett recept och loggar in på ett annat konto som redan har recept, följer receptet inte med.

## Förbättringsrunda 2026-11-04

- [ ] Deploya workern efter merge av PR #2 (`indexRows`/`sanitizeIndexed`), annars gäller bara frontenddelen.
- [ ] `[P3]` Länkarna i guidens tabeller är 17 px höga. Klarar WCAG 2.5.8 på avståndet men är under 44 px. Designfråga, inte ändrat.
- [x] (rättad 2026-11-04) `[P3]` Ingrediensnormaliseringen fanns i två nästan lika kopior (`normalizeState` och `importRecipe`, noterat vid mutationstestet). Nu en funktion, `normIngredient`; bara felmeddelandet skiljer.
