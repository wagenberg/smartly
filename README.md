# Smartly — Raptor QS Backtest Lab

En modulær, 100 % lokal og offline-klar backtest- og analyseplattform for taktisk aktivaallokering (TAA), bygget med full bakoverkompatibilitet mot `raptor_qs_backtest_data.json`.

Originalfilen på skrivebordet (`Untitled-1.html`) er **ikke endret** — en urørt sikkerhetskopi ligger i `legacy/Untitled-1.original.html`.

---

## Kom i gang

1. **Dobbeltklikk `index.html`** (fungerer direkte via `file://`, ingen server nødvendig fordi alle moduler bruker klassiske `<script defer>`).
2. **Eller start lokal server:**
   ```bash
   python serve.py
   ```
3. **Eller bygg én enkelt frittstående HTML-fil:**
   ```bash
   python build_standalone.py
   # Resultat: dist/smartly-standalone.html
   ```

Klikk **«Last eksempeldata»** på forsiden for å teste hele dashbordet umiddelbart uten å måtte laste opp en JSON-fil først.

---

## Mappestruktur

| Fil / mappe | Beskrivelse |
| --- | --- |
| `index.html` | Hovedside (fungerer på både `file://` og `http://`) |
| `css/styles.css` | Komplett designsystem (onyx/gull/safir) og responsiv layout |
| `vendor/chart.umd.min.js` | Chart.js v4.4.4 (lokal offline-kopi trukket ut fra originalen) |
| `vendor/chartjs-adapter-date-fns.bundle.min.js` | Dato-adapter v3.0.0 for tidsakser |
| `js/store.js` | IndexedDB-lagring med automatisk fallback til `localStorage` |
| `js/utils.js` | XSS-sikker HTML-escaping, formatering, CSV-eksport (UTF-8 BOM), utklippstavle og toast-varsler |
| `js/metrics.js` | Kvantitativ beregningsmotor: CAGR, vol, Sharpe, Sortino (Sortino & Price 1994), Calmar, UPI, topp 5 drawdowns, rullerende CAGR, proxy-dekning, Meta-Portefølje og optimalisering |
| `js/charts.js` | Alle 6 Chart.js v4-grafer med ytelsesoptimalisering og fikset tooltip/stacked area |
| `js/tables.js` | Sorterbare tabeller (`data-sort`), varmekart, eksponerings- og drawdown-tabeller, transaksjonslogg med porteføljekalkulator og CSV-eksport |
| `js/meta-builder.js` | Interaktiv Meta-Portefølje Bygger (slider-vekter, Likevekt, Invers vol, Maks Calmar, aggregert ETF-allokering og handleliste) |
| `js/demo-data.js` | Syntetisk, deterministisk TAA-datasett (1995–2026) for demo og testing |
| `js/app.js` | Applikasjonskontroller, tidsperiode-/krise-velger, Drive/URL-håndtering og diagnoserapport |
| `legacy/Untitled-1.original.html` | Urørt sikkerhetskopi av originalfilen |
| `build_standalone.py` | Pakker hele prosjektet til `dist/smartly-standalone.html` |
| `serve.py` | Lokal HTTP-server |

---

## Feil som ble funnet og fikset fra originalfilen

1. **Allokeringsgrafen (stacked area) var feil konfigurert for Chart.js v4:**
   - Originalen satte `fill: true` + `scales.x.stacked: true` på en `time`-akse. I Chart.js v4 gir det feil/overlappende arealer.
   - Fikset med `fill: 'stack'` (`'origin'` på nederste lag), `stepped: 'after'`, `scales.x.stacked: false` og `scales.y.stacked: true`.
2. **Custom tooltip ignorerte `callbacks.label` og kunne klippes av skjermen:**
   - Originalen leste `dp.formattedValue` i stedet for `tooltip.body`, og clampet bare høyre kant (ikke venstre/topp/bunn).
   - Fikset slik at formatert tekst fra callbacks vises, alt escapes mot XSS, og tooltip alltid holder seg innenfor viewport.
3. **Tabellsortering hadde flere feil:**
   - Brukte `replace(/[^0-9.+-]/g, '')` på formatert tekst (feilet på datoer, mellomrom, `%`, `—`, `N/A`), la til dupliserte klikk-lyttere ved ny filinnlasting, og `#tx-full-table` mistet sortering ved fanebytte/filtrering.
   - Fikset med `data-sort`-attributter, tomme/NaN-verdier alltid nederst, `dataset.sortBound`-sjekk og automatisk re-sortering ved filtrering.
4. **Destruktive empty-states i DOM:**
   - `renderRollingRank()` og `renderDecadeTable()` overskrev `.card.innerHTML`, slik at `<table id="...">` forsvant permanent ved ny filinnlasting.
   - Fikset med separate `.empty-notice`-søskenelementer.
5. **Ufullstendig state-reset i `ingestData()`:**
   - `STATE.activeStrategies`, `STATE.colorMap` og gamle Chart-instanser ble ikke alltid ryddet skikkelig ved lasting av nytt datasett.
6. **Google Drive-innstillinger og URL-prioritering:**
   - Hardkodet Apps Script URL kjørte alltid *før* brukerens lagrede `drive_url`.
   - `fetchDriveUrl()` satte knappen tilbake til feil tekst (`'Hent JSON'` i stedet for `'Lagre og hent'`), og rå `drive.google.com/file/d/...`-lenker ble konvertert til `uc?export=download` som uansett blokkeres av CORS.
   - Fikset slik at brukerlagret URL prioriteres først, knappetekst stemmer, og modalen gir tydelig CORS-advarsel på rå Drive-lenker.
7. **Sikkerhet & hygiene:**
   - Lagt til `escapeHtml()` på all dynamisk JSON-tekst før `innerHTML` (XSS-beskyttelse).
   - Fjernet duplisert `window.__chartJsReady`-scriptblokk og død/duplisert proxy-kode (`getProxyChain`/`proxyChainHTML`).
   - Fikset `renderMonthlyHeatmap` null-sjekk på `Total`, `axisMoney` på log-aksen (`10k`, `100k`, `1M` i stedet for `1000k`), og død dobbel-scroll i `rank-strip`.

---

## Nye funksjoner (Allocate Smartly-nivå)

- **Periode- og krisetest-velger:** Alt, 10 år, 5 år, 3 år, YTD, Dot-Com (2000–02), Finanskrisen (2007–09), COVID-19 (2020), Rentesjokket (2022) — re-normaliserer grafer og nøkkeltall live.
- **Meta-Portefølje Bygger (seksjon 08):** Kombiner strategier med egne vekter, optimaliser med Likevekt / Invers volatilitet / Maks Calmar, se aggregert ETF-allokering (donut + handleliste) og legg porteføljen rett inn i hovedgrafene.
- **Klikkbare ensemble-kort:** Klikk et 50/50- eller 33/33/33-ensemble i seksjon 07 for å laste det rett inn i byggeren.
- **Risiko vs. Avkastning scatter-plot** (toggle mellom Volatilitet og Max DD).
- **Topp 5 verste drawdowns** (topp, bunn, innhenting, dybde, varighet).
- **Rullerende CAGR vs. Benchmark** (1Y / 3Y / 5Y med grønn/rød overskuddsfarge).
- **Eksponerings- og proxy-dekning** (andelen vekt-tid som brukte proxy vs. original ETF).
- **Porteføljekalkulator (NOK/USD) og CSV-eksport** (UTF-8 BOM for norsk Excel) i både transaksjonsloggen og meta-porteføljen.
- **Refresh-knapp (`↻`)** i headeren for rask oppdatering fra Drive/URL.
- **Full SPY-referanseindikator & risikofri rente (Rf):**
  - Egen **SPY ref**-knapp viser/skjuler SPY i Equity Curve, Drawdown, Scatter, Samlet oversikt og Tiår-tabellen, pluss fast `REF · SPY`-pill i toppstripen.
  - **Verdi / Relativ vs SPY**-toggle på Equity Curve (indeks = 100 med referanselinje).
  - **Beta**, **Korrelasjon mot SPY**, **vs SPY (meravkastning)**, **Jensen's Alpha**, **Up-/Down-Capture** og **Information Ratio** i samlet oversikt og dybdeanalyse.
  - **Risikofri rente (`Rf`)**-velger (0%–5%) + valgfri **Rentelinje** i Equity Curve og Rf-punkt i Scatter-plottet.

---

## Daglig automatisk oppdatering

Prosjektet inkluderer to ferdige maler i `automation/`:

1. **Anbefalt (100 % gratis i skyen, PC trenger ikke stå på): GitHub Actions + GitHub Pages**
   - Bruk malen `automation/github-actions-daily.yml` (kopier til `.github/workflows/daily-update.yml` i repoet ditt).
   - Kjører man–fre kl. 21:30 UTC (rett etter NYSE-slutt), oppdaterer `data/raptor_qs_backtest_data.json`, og publiserer siden automatisk.
   - `js/app.js` laster automatisk `./data/raptor_qs_backtest_data.json` når siden kjøres via `http://` eller `https://`.
2. **Enklest hvis alt skal ligge lokalt på Windows: Oppgaveplanlegger + Google Drive**
   - Kjør `automation/schedule_windows.ps1` i PowerShell for å kjøre ditt Python-script man–fre kl. 22:45 og kopiere den nye JSON-filen rett inn i Google Drive for Desktop-mappen (så din eksisterende Apps Script `/exec`-URL alltid serverer ferske tall).
