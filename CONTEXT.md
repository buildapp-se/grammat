# Project context

## Product intent

Grammat är en receptsajt för privat bruk som också har ett publikt flöde. Den ska
göra det lätt att laga efter ett recept i köket och att handla efter det i butiken,
inte att vara en fullödig matportal.

## Architecture

- Statisk `index.html` med inline CSS och `app.js`, inget byggsteg. Serveras via
  GitHub Pages bakom Cloudflare på `buildapp.se/grammat/`.
- `worker/` är en Cloudflare Worker med D1 som backend. Den håller konton, state,
  publikt receptindex, sparningar, grupper och inbjudningar.
- Autentisering är Firebase ID-token som verifieras i workern mot Googles JWKS.
  En äldre PIN-inloggning finns kvar under avveckling.
- Hela användarens tillstånd sparas som en blob per konto. `recipes_index` är ett
  härlett index för det publika flödet och byggs om vid behov.

- Guiden (`#/guide`: sous vide, ugn, köttbitar, mått) är ren statisk data i `guide.json`,
  hämtad första gången fliken öppnas. Publik, rör inte workern. `guide.json` redigeras
  direkt, utom `cuts.animals[].svg` som skrivs av `docs/guide-art/geometry.py`. Köttbitarna
  är Codex-genererade illustrationer (`guide-img/*.webp`, prompt och original i
  `docs/guide-art/`); `prepare.py` gör WebP och spårar konturen, `geometry.py` har snitten
  i bildpixlar. Snitten klipps mot konturen. Varje del har text i bilden: `labels` inuti,
  eller `callouts` (streck + text utanför) där texten inte ryms. Handskriven SVG av djuren
  prövades först och blev för ful (beslut 2026-10-02). Råresearchen med källor per
  rad och avvikelser från det crowdsourcade arket ligger i `docs/guide-research/`.
  `node test.js` kontrollerar datan (svensk decimal, inga tankstreck, kopplingar
  tider ↔ delar, enheter). Höj `GUIDE_V` i `app.js` när `guide.json` ändras.
  Receptvyn hämtar också `guide.json`: ingredienser vars namn finns i `matt.density` (`sv` utan
  parentes, eller `aka`) länkas till omräknaren (`#/guide/matt/<mängd><g|ml>/<id>`). Exakt
  namn, aldrig delsträng; nya stavningar läggs i `aka`.

Full arkitektur står i `docs/PROJECT.md`, v2-planen i `docs/ARKITEKTUR.md`.

```mermaid
graph LR
  USER[Webbläsare]

  subgraph WEB["buildapp.se/grammat/"]
    PAGE[index.html och app.js]
    GUIDE[guide.json]
  end

  subgraph AUTH["Firebase"]
    FB[Firebase Auth]
    AH[auth.buildapp.se authDomain]
  end

  subgraph CF["Cloudflare"]
    W[Worker recept-api]
    D1[(D1 recept)]
  end

  JWKS[Googles JWKS]
  ICA[ICA-appens API]

  USER --> PAGE
  PAGE --> GUIDE
  PAGE --> FB
  FB --> AH
  PAGE -->|ID-token| W
  W --> JWKS
  W --> D1
  W -->|/ica| ICA
```

## Stack

- Inloggning: Firebase Auth med Google och lösenord, ID-token verifieras i workern; äldre PIN under avveckling
- Backend: Cloudflare Worker `recept-api` (`worker/worker.js`) på recept-api.buildapp.se
- Databas: Cloudflare D1 `recept` (en state-blob per konto plus härlett receptindex)
- Frontend: statisk `index.html` och `app.js`, inget ramverk och inget byggsteg
- Kod: JavaScript
- Tester: `node test.js` och `test-*.cjs`
- Hosting: GitHub Pages bakom Cloudflare, buildapp.se/grammat/

## Constraints

- Två enheter på samma konto får inte skriva över varandra (förslag 1e9c48f37b7555fa, ja 2026-12-02,
  ersätter "sista skrivning vinner"). `GET` och `PUT /state` ger `rev`, en hash av det sparade. Klienten
  skickar den som `PUT /state?rev=`, workern svarar 409 om någon annan hunnit före, och klienten hämtar,
  slår ihop post för post (`mergeStates` i `app.js`) och försöker igen. Ingen migrering. Har samma recept
  ändrats på båda hållen gäller den enhet som sparar sist. Klienter utan `rev` skriver över som förut.
- Inget skrivs till servern förrän kontots state är hämtad. Appen hämtar också när fliken blir synlig,
  och flikar i samma webbläsare följer varandra via `storage`. `sync:acct`, `sync:base`, `sync:sent` och
  `sync:dirty` i localStorage bär läget.
- Summering av ingredienser kräver identisk stavning mellan recept.
- Ingen e-post och ingen självservice för återställning av PIN.
- Cloudflares edgecache har lång `max-age`, så `app.js` kan serveras gammal i upp till
  fyra timmar. Höj alltid versionsfrågan i `index.html` vid frontend-deploy.

## Important decisions

- Inget hushållsbegrepp. Ett par delar konto, och Firebase kontolänkning ger både
  Google och lösenord på samma konto.
- Sex fasta kategorier (`COURSES`), varav "Att testa" är en. Varje recept har exakt en.
  Egna kategorier (`tags`) läggs ovanpå, är privata och strykes serverside ur allt publikt
  (beslut 2026-09-25). Publika taggar (`labels`) är en fast lista, inte fri text, så de stavas
  lika och kan vitlistas serverside; ändras listan måste `app.js` och `worker/worker.js` följas åt.
- Inga bilder på recept, och blob-modellen behålls i stället för normaliserade tabeller.
- Servern är förtroendegränsen. Allt som renderas för andra användare saneras
  serverside, inte bara i klienten.
- **Lanseringen är för en privat krets** (beslut 2026-08-04). Det publika flödet
  finns kvar, men sajten sprids inte utåt. Därför krävs inte moderationspaketet
  (rapportera-knapp, `hidden`-flagga, användarvillkor) som `docs/ARKITEKTUR.md`
  ställer som minimum före lansering utåt. Ändras beslutet till publik spridning
  blir den moderationen ett krav igen innan sajten marknadsförs.

## Environments and operations

Produktionen är en Worker plus D1-databasen `recept`. Ta alltid D1-export till
`backups/` före riskabla ändringar, migreringar och deploy. `backups/` är
git-ignorerad och får aldrig pushas. Den längre arbetsanteckningen med allt
avklarat står i `docs/TODO.md`.

`auth.buildapp.se` är sedan 2026-08-05 projektets `authDomain`: en custom domain på
Firebase Hosting (CNAME till `grammat-78450.web.app`, DNS only i Cloudflare, giltigt
certifikat), prodtestad med riktig Google-inloggning. Byte av `authDomain` kräver att
den nya domänens handler-URL står i **två skilda allowlists**: Authorized redirect URIs
på OAuth 2.0-klienten i Google Cloud Console, och authorized domains i Firebase Auth.
Saknas den första svarar Google `400 redirect_uri_mismatch` och ingen kan logga in.

## Audits
Read by the cockpit Audits tab. One `- Label: YYYY-MM-DD, result` per check; conventions in elwyn-dash `docs/security.md`.

- OWASP Top 10: 2026-12-23, warn, code read of client and worker plus local tests, no live probe; checked A01 access control, A03 injection, A04 design, A07 authentication, A08 data integrity; 4 medium found and fixed on local branch kvot3/2026-12-23 (upload to wrong account, malformed recipe breaks the public feed, ICA account name claimable, account recreated after deletion), not deployed; open: no script-src in the zone CSP
- Headers: 2026-09-16, pass, 6 of 6 on buildapp.se via a host-scoped Transform Rule on the zone, measured after the change
- Search Console: 2026-09-15, warn, unknown to Google, noindex removed and added to submitted sitemap
- TLS: 2026-09-16, pass, SSL Labs A+ on buildapp.se, TLS 1.2 minimum and HSTS since today
- Lighthouse: 2026-09-16, pass, a11y 100, best practices 100, SEO 100 (mobile, no perf)
- Markup: 2026-09-16, warn, W3C 3 CSS errors on ::view-transition rules the validator does not know, 0 broken links
- UX: 2026-09-16, pass, 0 targets under 44 px after the fix (logo and footer link), 5 of 6 script checks pass, no --interact
- npm audit: 2026-10-27, n/a, no package.json
- Secrets: 2026-09-24, pass, gitleaks 0 findings in 106 commits, 1 reviewed as public in .gitleaksignore
- Actions: 2026-09-24, n/a, no GitHub Actions workflows
- WCAG 2.2 AA: 2026-09-24, warn, axe 4.13.0 0 violations on buildapp.se/grammat (mobile, one page); manual keyboard pass not done
- Headers (automated): 2026-10-27, pass, 6 of 6 on buildapp.se/grammat, Observatory B+ on buildapp.se
- Secrets (automated): 2026-10-06, pass, 2 targets; 0 failed, 0 blocked; evidence C:/dev/aifabriken/.runs/audits/2026-10-06-batch-s/recept.json
- Actions (automated): 2026-10-06, n/a, no GitHub Actions workflows; evidence C:/dev/aifabriken/.runs/audits/2026-10-06-batch-a/recept.json
- Markup (automated): 2026-10-06, pass, 1 targets; 0 failed, 0 blocked; evidence C:/dev/aifabriken/.runs/audits/2026-10-06-batch-a4/recept.json
- WCAG 2.2 AA (automated): 2026-10-06, needs-review, 1 targets; 0 failed, 0 blocked; manual WCAG review outstanding; evidence C:/dev/aifabriken/.runs/audits/2026-10-06-batch-a2/recept.json
- OG image: 2026-10-25, pass, 1200x630 PNG, https://buildapp.se/grammat/og.png
- Database: 2026-10-25, CF D1, `recept`
- ZAP baseline: 2026-10-27, n/a, static site on GitHub Pages with no server, cookies or forms; headers, TLS and markup are covered by their own columns, so a passive ZAP scan would repeat them
- Dependabot: 2026-10-29, pass, 0 open alerts
- WCAG 2.2 AA (local): 2026-11-04, pass, axe-core 4.11.0 0 violations (20 before) on 13 pages × 390/1280 px × logged in/out with a local Worker on SQLite; manual keyboard pass not done
- Mutation: 2026-11-04, Stryker 92,49 % (57,55 % before) on the pure functions in app.js lines 1-447, 89 survivors reviewed: equivalent or display text
