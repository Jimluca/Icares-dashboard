# Bouwplan: Offertes, licenties en conceptfacturen

Ontwerp: [`docs/superpowers/specs/2026-12-01-offertes-licenties-facturen-design.md`](../specs/2026-12-01-offertes-licenties-facturen-design.md)

**Doel:** menu "Offertes & licenties" met rekenhulp op basis van de prijslijsten, offertes en licenties uit de
Word-sjablonen (Word + PDF in de klantmap) en conceptfacturen in WeFact.

**Architectuur:** de rekenregels en prijzen zijn zuivere code in `src/shared/prijzen/` (zonder I/O, gedeeld door
scherm en hoofdproces). Het hoofdproces doet bestanden, Word en WeFact (`src/main/prijzen/`, `src/main/documenten/`,
`src/main/wefact/`). Het scherm (`Offertes.tsx`, `PrijzenBeheer.tsx`) praat via het bestaande IPC-contract
(`src/shared/ipc.ts` → `preload` `METHODS` → `handlers` in `src/main/index.ts`, elk met `wrap()` en een rechtencheck).

**Afspraken in deze codebase**

- Teksten, meldingen en commentaar in het Nederlands, B1-niveau.
- Elke handler: `wrap(() => { if (!need().canUseScript('offertes')) throw new Error('Je hebt geen toegang tot offertes en licenties.'); … })`.
  Prijzen opslaan en nieuw jaar: `needSuper()`.
- Bedragen intern in **centen** (gehele getallen) om afrondingsfouten te voorkomen; tonen met de bestaande `euro()`-stijl.
- Tests: `npm test` (vitest), `npm run typecheck`, `npm run build`. E2E: `npm run e2e:offertes` (nieuw).
- Na elke taak: tests groen, dan een commit met een Nederlandse boodschap.

---

## Fase 0 — Voorbereiding

### Taak 0.1: Branch en Git-identiteit

- [ ] `git config user.name` / `user.email` instellen voor deze repo (naam en e-mail van de gebruiker; eerst vragen).
- [ ] `git switch -c feature/offertes-licenties`
- [ ] Ontwerp en dit plan committen: `Ontwerp en bouwplan: offertes, licenties en conceptfacturen`.

### Taak 0.2: WeFact-productcodes verzamelen

- [ ] Lees het volledige blad "Producten" uit `02 Prijslijsten\Prijzen2027_alleproducten_18-11-2026.xlsx`
      (168 regels) met een los hulpscript in de scratchpad (niet in de repo).
- [ ] Maak per catalogusregel (zie taak 1.1) de koppeling jaar → WeFact-code. Codes die ontbreken of dubbel/verwisseld
      lijken (IPL-CP/IPL-CP27, IPL-GP dubbel) noteren in de PR-beschrijving; in de catalogus blijft de code dan leeg.

---

## Fase 1 — Prijstabel en rekenhulp

### Taak 1.1: Typen en ingebouwde catalogus

**Bestanden:** maak `src/shared/prijzen/types.ts`, `src/shared/prijzen/catalogus.ts`; test `tests/prijzen-catalogus.test.ts`.

- [ ] Typen (kern):

```ts
export type ProductId = 'ip-standaard' | 'ip-light' | 'ip-solo' | 'ip-vijf' | 'ipi' | 'ip-onderwijs' | 'ip-mee'
  | 'quest' | 'skills-match' | 'study' | 'training'
export type Btw = 21 | 0 // 0 = vrijgesteld (CRKBO)
export interface Prijs { centen: number; wefact?: string }       // één bedrag met optionele WeFact-code
export interface Jaarprijzen {                                     // per jaar, per product een eigen vorm
  jaar: number
  producten: Partial<Record<ProductId, ProductPrijzen>>           // ontbreekt = "nog geen prijs voor dit jaar"
}
export interface Prijstabel { jaren: Jaarprijzen[]; bijgewerkt?: { door: string; op: string } }
```

  `ProductPrijzen` is een gediscrimineerde unie per producttype (`soort: 'pakket' | 'solo' | 'vijf' | 'ipi' | 'quest'
  | 'bundel' | 'study' | 'training'`) met precies de velden uit de bijlage van het ontwerp (bijv. `pakket`:
  `basis`, `groot?`, `compleet`, `instrument`, `module`, `skillsMatch`, `extraProfessional`, `extra100?`,
  `beroepenset?`, `btw`, `basisSet?`; `ip-onderwijs` heeft twee varianten: `bestaand` en `nieuw?`).
- [ ] Lijsten met instrumenten en modules als constanten (`INSTRUMENTEN`, `MODULES_IP`), zodat scherm en sjablonen
      dezelfde namen gebruiken.
- [ ] `INGEBOUWDE_PRIJZEN: Prijstabel` met 2026 en 2027 exact volgens de bijlage van het ontwerp, plus de
      WeFact-codes uit taak 0.2.
- [ ] Test: elk product heeft 2026; 2027 ontbreekt precies voor Quest, Skills Match, Study en IPO "nieuw";
      steekproef van bedragen (IP Standaard 2027 Basis = 220000 centen, IPI 2026 +9 = 8500, Training 2027 km = 75).
- [ ] `npm test` groen → commit `Prijzen: typen en ingebouwde prijzen 2026 en 2027`.

### Taak 1.2: Rekenregels (`bereken`)

**Bestanden:** maak `src/shared/prijzen/bereken.ts`; test `tests/prijzen-bereken.test.ts`, fixture
`tests/fixtures/study-2026.json` (de 850 bedragen MBO/HBO/WO, gemaakt uit de CRKBO-tabellen).

- [ ] Eerst de tests schrijven (falen), daarna de code:

```ts
export interface Keuze { jaar: number; product: ProductId; btw?: Btw
  pakket?: 'basis' | 'groot' | 'compleet'; variant?: 'bestaand' | 'nieuw'; staffel?: 12 | 25 | 50
  instrumenten?: string[]; modules?: string[]; skillsMatch?: boolean
  extraProfessionals?: number; extra100?: number; beroepensets?: number
  opties?: number; clienten?: number                     // IPI
  leerlingen?: number; metIpo?: Keuze                    // Quest (+ IPO)
  bundel?: 'bundel' | 'mini' | 'combi' | 'combi-mini'    // Skills Match
  niveau?: 'MBO' | 'HBO' | 'WO'; opleidingen?: number    // Study
  training?: 'locatie' | 'icares'; km?: number; personen?: number }
export interface Regel { omschrijving: string; aantal: number; stukCenten: number; bedragCenten: number; wefact?: string; btw: Btw }
export interface Uitkomst { regels: Regel[]; subtotaal: number; btw: number; totaal: number; meldingen: string[]; fout?: string }
export function bereken(k: Keuze, t: Prijstabel): Uitkomst
```

- [ ] Gevallen in de tests (bedragen uit de prijslijsten):
  - IP Standaard 2026 Basis + 2 extra instrumenten + Skills Match + 1 extra professional = 2150 + 330 + 450 + 250.
  - Basis met 6 extra instrumenten en 3 modules → melding "Groot pakket is € … goedkoper"; keuze blijft Basis.
  - Compleet: extra's niet berekend.
  - IP Light extra professional = 30; extra 100 cliënten = 250.
  - Solo 25 Groot 2027 = 1625; Solo 50 extra module 2026 = 400.
  - IP Vijf Compleet 2027 = 445.
  - IPI 2026 +8 opties × 3 cliënten = 249; +9 = 85 per cliënt.
  - IPO bestaand 2027 Basis = 560, btw 0 standaard; btw kiesbaar 21.
  - Quest 30 leerlingen = 400; 50 = 400; 51 = 408; met IPO Compleet 2026 en 150 leerlingen → korting 10% op 2150;
    1001 leerlingen → IPO-pakket 0; extra beroepenset niet gekort.
  - Skills Match Combi Mini 2026 = 1000 + 1 extra instrument 165.
  - Study: alle 850 fixture-bedragen; MBO 251 → fout "maximaal 250 opleidingen".
  - Training 2027 op locatie 40 km = 575 + 30.
  - Jaar zonder prijs (Quest 2027) → `fout: 'Voor 2027 is nog geen prijs voor Quest ingevuld.'`.
  - BTW 21%: btw = afgerond(subtotaal × 0,21) op centen.
- [ ] Study-formule: `round1(index × basisstaffel(n))` met de staffel uit het ontwerp; index uit de prijstabel.
- [ ] Commit `Prijzen: rekenregels met tests per product`.

### Taak 1.3: Gedeelde prijstabel opslaan en laden

**Bestanden:** maak `src/shared/prijzen/jaar.ts` (`nieuwJaar(t, vanJaar, naarJaar, procent)`, zuiver) en
`src/main/prijzen/opslag.ts`; test `tests/prijzen-opslag.test.ts` (tijdelijke map).

- [ ] `laadPrijzen(salesRoot)`: leest `02 Prijslijsten\dashboard-prijzen.json` als dat bestaat, voegt samen met
      `INGEBOUWDE_PRIJZEN` (gedeeld wint per jaar + product), geeft ook `versie` (mtime + grootte) terug.
- [ ] `slaPrijzenOp(salesRoot, tabel, versie, door)`: weigert als de versie op schijf afwijkt
      ("De prijzen zijn intussen door iemand anders gewijzigd. Laad ze opnieuw."); schrijft via `.tmp` + rename,
      vorige als `.bak`; zet `bijgewerkt`.
- [ ] `nieuwJaar`: bedragen × (1 + procent/100), afgerond op hele euro's (`IPI`/`Training km` op hele centen),
      Study-index × (1 + procent/100); WeFact-codes leeg (nieuw jaar = nieuwe codes).
- [ ] Tests: samenvoegen, weigeren bij gewijzigde versie, `.bak`, nieuw jaar 3% (2200 → 2266).
- [ ] Commit `Prijzen: gedeelde prijstabel in SharePoint`.

### Taak 1.4: Instelling `salesRoot`, recht en IPC

**Bestanden:** wijzig `src/main/settings.ts`, `src/shared/ipc.ts`, `src/preload/index.ts`, `src/main/index.ts`,
`src/shared/scripts.ts`, `src/renderer/src/ThisPc.tsx`.

- [ ] `Settings.salesRoot` (standaard `%USERPROFILE%\Icares B.V\Personeel - Documenten\01 Marketing - Sales - Klanten`;
      in tests te overschrijven met `ICARES_SALES_ROOT`); in `SettingsView` met `salesRootExists`; veld + "Kiezen…"
      op Deze pc, zoals `adminRoot`.
- [ ] `MODULES` + `{ id: 'offertes', title: 'Offertes & licenties', summary: 'Rekenhulp, offertes, licenties en conceptfacturen in WeFact.' }`.
- [ ] IPC: `prijzenLaden(): Result<{ tabel: Prijstabel; versie: string; bron: 'ingebouwd' | 'gedeeld' }>`,
      `prijzenOpslaan(tabel, versie)` (super), `prijzenNieuwJaar(vanJaar, naarJaar, procent)` (super, geeft tabel terug
      zonder op te slaan). Toevoegen aan `Api`, preload `METHODS` en `handlers`.
- [ ] `npm run typecheck` groen → commit `Offertes: recht, instelling en IPC voor prijzen`.

### Taak 1.5: Scherm rekenhulp

**Bestanden:** maak `src/renderer/src/Offertes.tsx`; wijzig `src/renderer/src/App.tsx`, `src/renderer/src/styles.css`.

- [ ] In `App.tsx`: `Page` + `'offertes'`; `canOffertes = isSuper || session.scriptIds.includes('offertes')`;
      knop "Offertes & licenties" in de navigatie (icoon `doc`), de uitgeschakelde "Prijslijsten" en het kopje
      "Binnenkort" verwijderen.
- [ ] `Offertes.tsx`: links formulier (Jaar, Product, productafhankelijke velden, BTW), rechts overzicht (tabel
      regels + subtotaal/BTW/totaal + meldingen). Berekening live met `bereken()` in de renderer (geen IPC per toetsaanslag).
      Velden per product volgens het ontwerp; keuzevakjes instrumenten/modules uit bij Groot/Compleet; bij Basis 3
      inbegrepen instrumenten kiezen (of 2 + 1 module); Quest-schakelaar "gecombineerd met IP Onderwijs" toont de
      IPO-velden.
- [ ] Bron tonen: "Prijzen: gedeeld bestand, bijgewerkt 3-12-2026 door …" of "ingebouwde prijzen".
- [ ] Handmatig controleren in `npm run dev` (zie taak 1.7) → commit `Offertes: rekenhulp`.

### Taak 1.6: Beheer → Prijzen

**Bestanden:** maak `src/renderer/src/PrijzenBeheer.tsx`; wijzig `src/renderer/src/Admin.tsx`.

- [ ] Tabblad "Prijzen" in Beheer: jaarkeuze, per product een kaart met de bedragen (invoer in euro's, opslag in
      centen), BTW-standaard en WeFact-codes; knop "Nieuw jaar…" (van jaar, naar jaar, procent) → bewerken → "Opslaan".
- [ ] Meldingen bij weigeren (gewijzigd door iemand anders) met knop "Opnieuw laden".
- [ ] Commit `Offertes: prijzen beheren`.

### Taak 1.7: Controle fase 1

- [ ] `npm run typecheck`, `npm test`, `npm run build` groen.
- [ ] `npm run dev`: als super admin de rekenhulp doorlopen voor elk product en vergelijken met de prijslijst-PDF's;
      een admin zonder recht ziet het menu niet.

---

## Fase 2 — Offertes en licenties

### Taak 2.1: Sjabloon vullen

**Bestanden:** `npm i docxtemplater pizzip`; maak `src/main/documenten/vullen.ts`; test `tests/documenten-vullen.test.ts`.

- [ ] `vulSjabloon(sjabloon: Buffer, data: Record<string, unknown>): Buffer` met docxtemplater, scheidingstekens
      `«` `»`, `paragraphLoop: true`, `linebreaks: true`; onbekend veld → fout met de veldnaam (`nullGetter` gooit).
- [ ] Test met een in de test opgebouwd mini-`.docx` (pizzip): een veld verdeeld over twee `<w:r>`-stukjes, een veld in
      een tekstvak (`w:txbxContent`), een voorwaarde `«#sm»…«/sm»` en een herhaling `«#regels»…«/regels»`.
- [ ] Commit `Documenten: Word-sjabloon vullen`.

### Taak 2.2: Klantmap en bestandsnaam

**Bestanden:** maak `src/main/documenten/klantmap.ts`; test `tests/documenten-klantmap.test.ts`.

- [ ] `productMap(product)` volgens de tabel in het ontwerp; `zoekKlantmap(basis, klant)` (hoofdletters/spaties
      negeren); `veiligeNaam(s)`; `bestandsnaam(soort, productcode, klant, datum)` →
      `Licentieovk_IPStandaard_Arbotaal_1-12-2026.docx`; `vrijeNaam(map, naam)` → ` (2)`, ` (3)`.
- [ ] Commit `Documenten: klantmap en bestandsnaam`.

### Taak 2.3: PDF via Word

**Bestanden:** maak `resources/word-naar-pdf.ps1`, `src/main/documenten/pdf.ts`; test `tests/documenten-pdf.test.ts`.

- [ ] PowerShell-script: eigen `Word.Application` (onzichtbaar, `DisplayAlerts = 0`), `Documents.Open(pad, ReadOnly)`,
      `ExportAsFixedFormat(pdf, 17)`, altijd `Close(0)` + `Quit()` in `finally`; exitcode ≠ 0 bij fout.
- [ ] `naarPdf(docx): Promise<{ ok: true; pdf: string } | { ok: false; reden: string }>` met `execFile` en 60 s timeout;
      Word ontbreekt (geen `HKCR\Word.Application`) → `ok: false`.
- [ ] Test met `it.skipIf(!heeftWord)`: een gevuld test-sjabloon wordt een PDF > 0 bytes.
- [ ] Commit `Documenten: PDF maken met Word`.

### Taak 2.4: Documentgegevens en sjabloonkeuze

**Bestanden:** maak `src/shared/prijzen/document.ts`; test `tests/documenten-data.test.ts`.

- [ ] `SJABLONEN`: lijst `{ product, soort: 'offerte' | 'licentie', bestand }` (namen in `Dashboard-sjablonen`), met
      `algemeen-offerte.docx` als terugval voor offertes; Study alleen offerte.
- [ ] `documentData(keuze, uitkomst, klant, datums)`: alle velden uit het ontwerp (`Klant`, `Aan`, …, `regels`,
      `Totaal_excl`, `BTW_tekst` = "21% BTW" of "Vrijgesteld van BTW i.v.m. CRKBO-registratie", keuzevakjes
      `Kies_<instrument>` = ☒/☐, productspecifieke velden).
- [ ] Test: velden voor IP Standaard Basis, Quest met IPO en Study.
- [ ] Commit `Documenten: gegevens voor de sjablonen`.

### Taak 2.5: Sjablonen voorbereiden (eenmalig, in SharePoint)

> Dit schrijft in de gedeelde map `04 Offertes en contracten\Dashboard-sjablonen\`. Eerst akkoord vragen.

- [ ] Hulpscript (scratchpad, niet in de repo) dat per "Format …"-bestand een kopie maakt en vaste teksten vervangt
      door velden (bijv. `€2150` → `«Prijs_Basispakket»`, `Aan:` → `Aan: «Aan»`, `.... X €250,-` →
      `«Aantal_extra_accounts» X «Prijs_Extra_account»`, regels Skills Match tussen `«#skillsmatch»`…`«/skillsmatch»`).
      Let op: tekstvakken staan dubbel in de XML (`mc:Choice` en `mc:Fallback`); beide vervangen.
- [ ] Per sjabloon: vullen met voorbeeldgegevens, PDF maken en naast het origineel bekijken (opmaak gelijk).
- [ ] `algemeen-offerte.docx` maken op basis van "O3 Format Offerte IPSolo 2026" met een regeltabel.
- [ ] `LEESMIJ - velden.docx`: alle velden en hoe je een sjabloon aanpast.
- [ ] Geen commit (staat niet in de repo); in de PR-beschrijving vermelden welke sjablonen klaar zijn.

### Taak 2.6: WeFact-debiteuren zoeken

**Bestanden:** maak `src/main/wefact/client.ts`; test `tests/wefact-client.test.ts`.

- [ ] `WeFact`-klasse: `POST` (form-data: `api_key`, `controller`, `action`, parameters) naar
      `process.env.ICARES_WEFACT_URL ?? 'https://api.mijnwefact.nl/v2/'`; alleen toegestane acties
      (`debtor:list`, `product:list`, `invoice:add`), anders fout. Fouten vertalen (IP-whitelist, uurlimiet, ongeldige sleutel).
- [ ] `zoekDebiteuren(tekst)`: `debtor list` met `searchfor`; geeft `DebtorCode`, `CompanyName`, contactpersoon, adres, e-mail.
- [ ] Test met een nep-`fetch`: juiste formuliervelden, geweigerde actie, foutvertaling.
- [ ] Commit `WeFact: debiteuren zoeken`.

### Taak 2.7: Maken vanuit het scherm

**Bestanden:** maak `src/main/documenten/service.ts`; wijzig `ipc.ts`, preload, `index.ts`, `Offertes.tsx`.

- [ ] IPC: `wefactDebiteuren(tekst)`, `documentMaken(soort, keuze, klant, datums): Result<{ docx; pdf?; waarschuwing? }>`,
      `openBestand(pad)`, `openMap(pad)` (alleen paden onder `salesRoot`).
- [ ] Service: prijzen laden → `bereken` (in het hoofdproces opnieuw, niet vertrouwen op het scherm) → sjabloon zoeken →
      vullen → klantmap/naam → schrijven → `naarPdf` → `audit(naam, 'offerte gemaakt'/'licentie gemaakt', 0, pad)`.
      Bestaat `salesRoot` of de sjabloonmap niet, dan de melding uit het ontwerp ("…niet gevonden. Staat SharePoint
      gesynchroniseerd? Stel de map in bij Deze pc.") en niets schrijven. Test hiervoor in `tests/documenten-service.test.ts`
      (tijdelijke map zonder `salesRoot`).
- [ ] Scherm: blok "Klant" (zoeken in WeFact of handmatig: naam, t.a.v., adres, postcode, plaats, e-mail), datum en
      ingangsdatum, knoppen "Offerte maken" / "Licentie maken" (uitgeschakeld met reden), na afloop melding met
      "PDF openen", "Word openen", "Map openen".
- [ ] Commit `Offertes: offerte en licentie maken`.

### Taak 2.8: E2E en controle fase 2

**Bestanden:** maak `tests/e2e-offertes.mjs`, `tests/fake-wefact.mjs`; wijzig `package.json` (`"e2e:offertes"`).

- [ ] Tijdelijke `salesRoot` met `04 Offertes en contracten\Dashboard-sjablonen\` (test-sjablonen uit taak 2.1),
      testkluis met "WeFact API"-vermelding, nep-WeFact met twee debiteuren.
- [ ] Doorklikken: IP Standaard Basis + Skills Match, klant zoeken, licentie maken → `.docx` staat in
      `01 Klanten\Icares Professional\01 Marktgerichte versie\<Klant>\`; tweede keer → ` (2)`; schermafbeeldingen in `test-output/`.
- [ ] `npm run typecheck`, `npm test`, `npm run e2e:offertes` groen → commit `Offertes: end-to-end-test`.

---

## Fase 3 — Conceptfactuur in WeFact

### Taak 3.1: Producten, controle en factuurregels

**Bestanden:** wijzig `src/main/wefact/client.ts`; maak `src/shared/prijzen/factuur.ts`; test `tests/wefact-factuur.test.ts`.

- [ ] `client.producten()` (`product list`, alle pagina's).
- [ ] `controleer(uitkomst, producten): Waarschuwing[]` — code bestaat niet; WeFact-prijs ≠ prijstabel; regel zonder code.
- [ ] `factuurregels(uitkomst): InvoiceLine[]` — `ProductCode` (als bekend), `Description`, `Number`, `PriceExcl`
      (euro's), `TaxPercentage` (21 of 0).
- [ ] Tests: IPL-CP-afwijking geeft waarschuwing; regel zonder code; BTW 0 bij CRKBO.
- [ ] Commit `WeFact: controle en factuurregels`.

### Taak 3.2: Concept aanmaken

**Bestanden:** wijzig `client.ts`, `ipc.ts`, preload, `index.ts`, `Offertes.tsx`.

- [ ] `client.conceptFactuur(debiteurCode, regels)`: `invoice add` (maakt een concept; geen verzendactie).
- [ ] IPC: `wefactControle(keuze, debiteur): Result<{ regels; totaal; waarschuwingen }>` en
      `wefactConcept(keuze, debiteur, bevestigdeWaarschuwingen: string[]): Result<{ code: string }>` — het hoofdproces
      berekent opnieuw en weigert als er waarschuwingen zijn die niet bevestigd zijn.
- [ ] Scherm: knop "Conceptfactuur in WeFact" (alleen met debiteur uit WeFact en sleutel in de kluis) → controlescherm
      (modal) met regels, totaal en waarschuwingen (aanvinken) → "Bevestigen" → melding met conceptcode.
- [ ] `audit(naam, 'conceptfactuur WeFact', 0, '<debiteur> <code> <totaal>')`.
- [ ] Commit `Offertes: conceptfactuur in WeFact`.

### Taak 3.3: E2E, documentatie en afronding

- [ ] `tests/fake-wefact.mjs` uitbreiden met `product list` en `invoice add` (onthoudt de aanvragen); e2e: controlescherm
      toont de afwijking, bevestigen, nep-WeFact kreeg precies één `invoice add` met de juiste regels en geen andere schrijfactie.
- [ ] `README.md`: sectie "Offertes, licenties en conceptfacturen" (wat het doet, waar prijzen en sjablonen staan,
      `npm run e2e:offertes`); "Nog te doen": Prijslijsten weghalen.
- [ ] Versie `0.6.0` in `package.json`.
- [ ] `npm run typecheck`, `npm test`, `npm run build`, `npm run e2e`, `npm run e2e:documenten`, `npm run e2e:offertes` groen.
- [ ] Commit `Icares Dashboard 0.6.0: offertes, licenties en conceptfacturen`; pushen en PR alleen na akkoord.
