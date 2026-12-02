# Bouwplan: Organisaties en verbruik

Ontwerp: [`docs/superpowers/specs/2026-12-02-organisaties-verbruik-design.md`](../specs/2026-12-02-organisaties-verbruik-design.md)

**Doel:** menu "Organisaties" (eigen recht) met:

- een lijst A–Z, tabjes Onderwijs/Professional(/Overig), een zoekbalk en een periodekeuze;
- een detailscherm met cliënten en professionals tegenover de vorige periode, het instrumentgebruik en het extra
  verbruik boven het afgenomen aantal cliënten;
- correcties van product en afgenomen aantal in een gedeeld bestand.

**Architectuur:**

- Al het rekenwerk is zuivere code in `src/shared/organisaties/` (geen database of bestanden, goed te testen).
- Het hoofdproces (`src/main/organisaties/`) haalt ruwe rijen op uit MySQL, of uit een testbestand
  (`ICARES_ORG_FIXTURE`). Het leest de klantmappen en het correctiebestand, en geeft alles aan het rekenwerk.
- Het scherm `Organisaties.tsx` praat via drie nieuwe IPC-methodes.

**Afspraken**

- Teksten, meldingen en commentaar in het Nederlands, B1.
- Datums intern als `YYYY-MM-DD`. Een `Periode` is `{ van, tot }` met `tot` **exclusief**. In het scherm is "tot"
  inclusief; de omzetting zit op één plek (`eigenPeriode`).
- Bedragen in centen.
- In gedeelde bestanden (`ipc.ts`, `preload/index.ts`, `main/index.ts`, `App.tsx`, `scripts.ts`) alleen
  toevoegen, zodat samenvoegen met `feature/offertes-licenties` eenvoudig blijft.
- Elke handler: `wrap(async () => …needOrganisaties()…)`.
- Na elke taak: `npm test` en `npm run typecheck` groen, dan een commit met een Nederlandse boodschap (en de
  Co-Authored-By-regel).
- Niet pushen zonder akkoord van de gebruiker.

---

## Fase 0 — Voorbereiding

### Taak 0.1: Worktree klaarzetten

- [x] Worktree `C:\Users\Trainingsruimteicare\icares-worktrees\organisaties-verbruik`, branch
      `feature/organisaties-verbruik` vanaf `feature/offertes-licenties` (7aa56bb).
- [x] Ontwerp gecommit.
- [x] `node_modules`: een koppeling (junction) naar `node_modules` van de hoofdmap, zodat er niets dubbel
      geïnstalleerd wordt.
- [x] Beginsituatie vastleggen: `npm test` en `npm run typecheck` in de worktree.
- [x] Dit plan committen: `Organisaties: bouwplan`.

---

## Fase 1 — Rekenwerk (`src/shared/organisaties/`)

### Taak 1.1: Typen en periodes

**Bestanden:** `src/shared/organisaties/types.ts`, `src/shared/organisaties/periode.ts`; test
`tests/organisaties-periode.test.ts`.

- [x] Typen (kern):

```ts
export type OrgProduct = 'ip-standaard' | 'ip-light' | 'ip-onderwijs' | 'ip-mee' | 'ip-solo' | 'ip-vijf' | 'ipi' | 'skills-match' | 'intern'
export type OrgGroep = 'onderwijs' | 'professional' | 'overig'
export type PeriodeKeuze = { soort: 'licentiejaar' } | { soort: 'eigen'; van: string; tot: string } // tot inclusief
export interface Periode { van: string; tot: string } // tot exclusief
// ruwe rijen uit de bron
export interface OrgRij { id: number; naam: string; status: string | null; licentietype: string | null; licentieStart: string | null; ipiPrijs: boolean }
export interface ClientDag { orgId: number; dag: string; aantal: number }
export interface ProfRij { orgId: number; aangemaakt: string; verwijderd: string | null }
export interface AfnameRij { type: string; gestart: string | null; afgerond: string | null }
export interface BronInfo { heeftStatus: boolean; heeftLicentietype: boolean; heeftVerwijderd: boolean }
// correcties
export interface OrgCorrectie { product: OrgProduct; afgenomen?: number; door: string; op: string }
// uitkomst
export interface Telling { nu: number; vorig: number }
export type ExtraVerbruik =
  | { soort: 'bedrag'; clienten: number; afgenomen: number; teVeel: number; keer: number; prijsCenten: number; bedragCenten: number; prijsUitleg: string }
  | { soort: 'geen-prijs'; teVeel: number }            // Solo / Vijf
  | { soort: 'geen-afgenomen' }                        // Solo zonder ingevuld aantal
  | { soort: 'nvt' }                                   // IPI, Skills Match, Intern, Nog indelen
export interface OrgRegel {
  id: number; naam: string; status: string | null; licentietype: string | null; licentieStart: string | null
  product: OrgProduct | null; productAangepast: boolean; groep: OrgGroep
  periode: Periode; vorige: Periode
  clienten: Telling; professionals: Telling
  afgenomen: number | null; afgenomenAangepast: boolean
  voorstel: { product: OrgProduct | null; afgenomen: number | null }
  correctie: OrgCorrectie | null
  extra: ExtraVerbruik
}
export interface InstrumentTelling { type: string; naam: string; begeleiding: boolean; gestart: Telling; afgerond: Telling }
export interface OrgOverzicht { regels: OrgRegel[]; bron: BronInfo; waarschuwingen: string[] }
export interface OrgDetail { regel: OrgRegel; instrumenten: InstrumentTelling[]; eigenPeriode: boolean; waarschuwingen: string[] }
export const PRODUCT_NAMEN: Record<OrgProduct, string>   // 'IP Standaard', …, 'Intern/demo'
```

- [x] `periode.ts`:
  - `plusDagen(dag, n)` en `plusMaanden(dag, n)` (UTC-rekenwerk op `YYYY-MM-DD`);
  - `verjaardag(start, jaar)` (29-2 → 28-2 in een niet-schrikkeljaar);
  - `licentiejaar(start | null, vandaag) → { nu, vorig }`, zonder start het kalenderjaar;
  - `eigenPeriode(van, totInclusief) → { nu, vorig }` (fout bij een ongeldige datum of van > tot);
  - `periodesVoor(keuze, org, vandaag)`;
  - `isDag(s)`.
- [x] Tests:
  - start 2019-03-01, vandaag 2026-12-02 → nu 2026-03-01..2027-03-01, vorig 2025-03-01..2026-03-01;
  - vandaag precies op de verjaardag;
  - start 2020-02-29, vandaag 2027-02-28 → nu begint 2027-02-28;
  - start in de toekomst (2027-06-01, vandaag 2026-12-02) → nu 2026-06-01..2027-06-01;
  - geen start → kalenderjaar;
  - eigen 2026-01-01 t/m 2026-01-31 → nu 2026-01-01..2026-02-01, vorig 2025-12-01..2026-01-01;
  - van > tot → fout.
- [x] Commit `Organisaties: typen en periodes`.

### Taak 1.2: Instrumenten en voorstel

**Bestanden:** `src/shared/organisaties/instrumenten.ts`, `src/shared/organisaties/voorstel.ts`; test
`tests/organisaties-voorstel.test.ts`.

- [x] `instrumenten.ts`:
  - `INSTRUMENT_TYPES: Record<string, { naam: string; begeleiding: boolean }>` volgens de tabel in het ontwerp;
  - `instrumentInfo(type)`: onbekend → `{ naam: type, begeleiding: false }`.
- [x] `voorstel.ts`:
  - `productUitLicentietype(type: string | null): OrgProduct | null | 'hints'` volgens het ontwerp;
  - `compact(s)`: kleine letters, alleen letters en cijfers, zonder accenten;
  - `pastBijKlantmap(naam, mappen)`;
  - `voorstelProduct(org, onderwijsMappen)`;
  - `voorstelAfgenomen(product, professionals)`;
  - `groepVan(product | null)`.
- [x] Tests:
  - `solo`, `ZZP` → ip-solo; `Normal` + "MEE Noord" → ip-mee; `normal` + IPI-prijs → ipi; `normal` + klantmap
    "Liemerscollege" bij "Liemers College Zevenaar" → ip-onderwijs;
  - "Hogeschool Inholland" ↔ map "Inholland" → ja; map "Argo" (4 tekens) → nee;
  - id 1 / "Demo …" → intern; `normal` zonder hint → ip-standaard; `xyz` → null;
  - het woord "MEE" telt niet in "Meerkat";
  - voorstel aantal: Standaard 3 professionals → 300, Light 3 → 30, Vijf → 5, Solo → null, IPI → null;
  - `education_choice_test` is geen begeleiding, `career_choice_test` → Beroepentest, onbekend type blijft staan.
- [x] Commit `Organisaties: instrumentnamen en voorstel voor product en afgenomen aantal`.

### Taak 1.3: Verbruik en extra verbruik

**Bestanden:** `src/shared/organisaties/verbruik.ts`; test `tests/organisaties-verbruik.test.ts`.

- [x] Functies:
  - `telClienten(dagen: ClientDag[], p)`, voor één organisatie;
  - `telProfessionals(rijen: ProfRij[], p, vandaag)`, met peildatum min(p.tot, vandaag + 1);
  - `verandering(t: Telling) → { verschil, procent | null, soort: 'stijging' | 'daling' | 'gelijk' | 'nieuw' }`;
  - `prijsExtra100(tabel: Prijstabel, product, jaar) → { centen, uitleg } | null`: zoekt `extra100` (onderwijs:
    variant `bestaand`, anders `nieuw`). Het jaar is het opgegeven jaar, anders het dichtstbijzijnde eerdere jaar,
    anders het eerste jaar. Zonder `extra100` geldt de standaardprijs (25000 / 15000) met de uitleg "standaardprijs".
    Bij andere producten `null`;
  - `extraVerbruik(product, clienten, afgenomen, prijs)`;
  - `telAfnames(rijen: AfnameRij[], nu, vorig) → InstrumentTelling[]`: begeleiding eerst, dan op naam; rijen met
    alleen nullen vallen weg.
- [x] Tests:
  - tellen op de grens (van telt mee, tot niet);
  - professionals: verwijderd vóór de peildatum telt niet, op de peildatum wel; einde in de toekomst → vandaag;
  - verandering: 10→12 (+2, 20%, stijging), 5→0 (daling, -100%), 0→3 (nieuw), 0→0 (gelijk);
  - extra: 330/300 → 1 × 25000; 430/300 → 2 ×; 300/300 → 0 keer, bedrag 0; Onderwijs 2026 → 15000 uit de
    prijstabel; jaar 2025 → prijs van 2026 (eerste jaar); Solo → geen-prijs; IPI → nvt; Solo zonder aantal →
    geen-afgenomen;
  - prijstabel zonder `extra100` → standaardprijs met uitleg;
  - telAfnames: groepering en volgorde.
- [x] Commit `Organisaties: verbruik, stijging/daling en extra verbruik`.

### Taak 1.4: Samenstellen van lijst en detail

**Bestanden:** `src/shared/organisaties/samenstellen.ts`; test erbij in `tests/organisaties-verbruik.test.ts`.

- [x] `benodigdBereik(orgs, keuze, vandaag) → Periode`: het kleinste bereik dat alle `vorig.van` .. `nu.tot`
      omvat (voor de cliëntenquery).
- [x] `maakRegels({ orgs, clienten, professionals, correcties, onderwijsMappen, tabel, keuze, vandaag }) → OrgRegel[]`:
  - het voorstel en de correctie samenvoegen;
  - een correctie zonder `afgenomen` → voorstel aantal;
  - het voorstel voor het aantal gebruikt het aantal professionals van vandaag;
  - de prijs komt uit het jaar van `periode.van`;
  - de regels staan A–Z (`localeCompare(…, 'nl')`).
- [x] `maakDetail(regel, afnames, keuze) → OrgDetail`, met de waarschuwing bij een eigen periode.
- [x] Tests:
  - twee organisaties met correctie en zonder;
  - de sortering;
  - het bereik bij het licentiejaar en bij een eigen periode;
  - extra verbruik met een gecorrigeerd afgenomen aantal.
- [x] Commit `Organisaties: lijst en detail samenstellen`.

---

## Fase 2 — Hoofdproces (`src/main/organisaties/`)

### Taak 2.1: Correctiebestand en klantmappen

**Bestanden:** `src/main/organisaties/opslag.ts`, `src/main/organisaties/klantmappen.ts`; test
`tests/organisaties-opslag.test.ts`.

- [x] `correctieBestand(salesRoot)` = `<salesRoot>\01 Klanten\Icares Professional\dashboard-organisaties.json`.
- [x] `laadCorrecties(salesRoot) → { correcties: Record<number, OrgCorrectie>, waarschuwing? }`: geen bestand →
      leeg; onleesbaar → leeg met waarschuwing; ongeldige regels overslaan.
- [x] `slaCorrectieOp(salesRoot, orgId, nieuw: { product, afgenomen? } | null, vorigeOp: string | null, door) → OrgCorrectie | null`:
  - de map moet bestaan;
  - het product moet geldig zijn;
  - `afgenomen` moet een geheel getal tussen 0 en 1.000.000 zijn;
  - bij een conflict een fout;
  - `null` haalt de correctie weg;
  - schrijven via `.tmp` en daarna `rename`, met een `.bak`.
- [x] `onderwijsMappen(salesRoot) → string[]`: de submappen van `02 Onderwijsversie`; leeg als die ontbreekt.
- [x] Tests (tijdelijke map):
  - zonder bestand;
  - opslaan en opnieuw lezen;
  - terug naar voorstel;
  - een conflict (de `op` van een ander);
  - een ontbrekende map;
  - een ongeldig product of aantal;
  - een kapot JSON-bestand → waarschuwing;
  - klantmappen lezen.
- [x] Commit `Organisaties: gedeeld correctiebestand en klantmappen`.

### Taak 2.2: Gegevensbron (MySQL en testbestand)

**Bestanden:** `src/main/organisaties/bron.ts`; test `tests/organisaties-bron.test.ts`.

- [x] `interface OrgBron` met de methodes:
  - `info(): Promise<BronInfo>`
  - `organisaties(): Promise<OrgRij[]>`
  - `nieuweClienten(bereik: Periode): Promise<ClientDag[]>`
  - `professionals(): Promise<ProfRij[]>`
  - `afnames(orgId, bereik): Promise<AfnameRij[]>`
- [x] `mysqlBron(conn: Pick<mysql.Connection, 'query'>)`, alleen-lezen. Eerst `information_schema.columns`
      voor `organizations` en `users`; de query's passen zich aan:
  - organisaties: `id, name, status?, license_type?, license_start_date?`, en `notes REGEXP '<IPIPrice>[^<]+</IPIPrice>'`;
  - cliënten: `role = 'client'`, `created_at` in het bereik, `group by organization_id, date(created_at)`;
  - professionals: `role = 'professional'`, `date(created_at)` en `date(deleted_at)?`;
  - afnames: `users_tests` ⋈ `tests` ⋈ `users` (cliënten van de organisatie); gestart of afgerond in het bereik.
- [x] `fixtureBron(bestand)`: leest `{ organisaties, clienten, professionals, afnames: (AfnameRij & { orgId })[], info? }`
      en filtert in het geheugen.
- [x] Tests met een nep-verbinding die de SQL vastlegt en vaste rijen teruggeeft:
  - met alle kolommen;
  - zonder `license_type`/`status`/`deleted_at` (de SQL bevat ze dan niet en de velden zijn `null`);
  - getallen en datums worden goed omgezet (Buffer/bigint/datetime → `YYYY-MM-DD`);
  - een parameter-query voor de afnames;
  - een fixtureBron met een tijdelijk bestand.
- [x] Commit `Organisaties: gegevensbron voor MySQL en testbestand`.

### Taak 2.3: Service, recht en IPC

**Bestanden:**

- nieuw: `src/main/organisaties/service.ts`;
- toevoegingen in `src/shared/scripts.ts` (MODULES), `src/shared/ipc.ts`, `src/preload/index.ts` en
  `src/main/index.ts`.

- [x] `service.ts`:
  - `kiesBron(s)`: met `ICARES_ORG_FIXTURE` → fixtureBron; anders `ensureOpen` + `connect` +
    `SET SESSION TRANSACTION READ ONLY` → mysqlBron, en de verbinding daarna altijd sluiten;
  - `overzicht(s, keuze)`;
  - `detail(s, orgId, keuze)`;
  - `aanpassen(s, orgId, correctie, vorigeOp)`.

  Prijzen komen via `laadPrijzen(salesRoot).tabel`. `vandaag` is de lokale datum.
- [x] `MODULES`: `{ id: 'organisaties', title: 'Organisaties', summary: 'Verbruik per organisatie en extra verbruik boven het afgenomen aantal cliënten.' }`.
- [x] `ipc.ts`:
  - `orgOverzicht(periode: PeriodeKeuze): Promise<Result<OrgOverzicht>>`
  - `orgDetail(orgId: number, periode: PeriodeKeuze): Promise<Result<OrgDetail>>`
  - `orgAanpassen(orgId: number, correctie: { product: OrgProduct; afgenomen?: number } | null, vorigeOp: string | null): Promise<Result<OrgCorrectie | null>>`
- [x] `preload`: de drie namen achteraan in `METHODS`.
- [x] `main/index.ts`:
  - `needOrganisaties()` met de melding "Je hebt geen toegang tot Organisaties.";
  - de drie handlers met `wrap()`;
  - de periode en de id controleren (`Number.isInteger`, en een `PeriodeKeuze` met geldige datums).
- [x] `npm run typecheck`, `npm test` → commit `Organisaties: recht, service en IPC`.

---

## Fase 3 — Scherm

### Taak 3.1: Lijst en menu

**Bestanden:** nieuw `src/renderer/src/Organisaties.tsx`; toevoegingen in `src/renderer/src/App.tsx` (en
eventueel `styles.css`).

- [x] App: `'organisaties'` als `Page`, `canOrganisaties`, en de menuknop **Organisaties** (icoon `users`) na
      Offertes.
- [x] Lijst:
  - de kop "Organisaties" met de knop **Vernieuwen**;
  - de periodekeuze (Licentiejaar / Van … tot …, met datumvelden en de knop **Toepassen**);
  - de tabjes met aantallen;
  - de zoekbalk;
  - het vinkje **Ook niet-actieve organisaties**;
  - de tabel met de kolommen uit het ontwerp, het label **Extra € …** en ▲/▼ met kleur;
  - laden en fouten via `useAction`/melding, zoals op andere schermen.
- [x] Commit `Organisaties: lijst met tabjes, zoeken en periode`.

### Taak 3.2: Detail en Aanpassen

- [x] Het detailscherm:
  - de kop;
  - vier tegels met stijging en daling;
  - het blok **Extra verbruik** (met een uitleg per soort);
  - de tabel met instrumenten (begeleiding, en daaronder Overig);
  - de uitleg over gewiste accounts;
  - de knop **Terug naar de lijst**.
- [x] Het venster **Aanpassen** (`Modal`):
  - een keuzelijst voor het product en een veld voor het afgenomen aantal (leeg = voorstel);
  - het voorstel en "Laatst aangepast door … op …";
  - de knoppen **Opslaan**, **Terug naar voorstel** en **Annuleren**;
  - na het opslaan worden de lijst en het detail opnieuw geladen.
- [x] Commit `Organisaties: detailscherm en aanpassen`.

### Taak 3.3: End-to-end-test

**Bestanden:**

- nieuw: `tests/e2e-organisaties.mjs` en `tests/helpers/test-vault-gebruikers.ts`;
- een script in `package.json`: `"e2e:organisaties": "electron-vite build && node tests/e2e-organisaties.mjs"`.

- [x] Het hulpje maakt een kluis met een super admin en twee admins: "Zonder organisaties" (geen onderdelen) en
      "Met organisaties" (`scriptIds: ['organisaties']`).
- [x] De e2e-test maakt bij het starten een fixture met datums **ten opzichte van vandaag**:
  - "Albeda" (onderwijs via klantmap): licentiestart 1 jan, 2 professionals, 230 nieuwe cliënten dit jaar
    → 30 te veel → € 150;
  - "MEE Noord" (MEE via de naam);
  - "Zorg BV" (normal → Standaard): 150 nieuwe cliënten, 1 professional → € 250;
  - "Coach Solo" (solo);
  - "Icares" (id 1, intern);
  - een niet-actieve organisatie;
  - afnames: Beroepentest, CUBE8 Fotoalbum, studiekeuzetest en een onbekend type.

  Daarnaast komen er een tijdelijke salesRoot met `01 Klanten\Icares Professional\02 Onderwijsversie\Albeda College`
  en `ICARES_SETTINGS`/`ICARES_USERDATA`/`ICARES_VAULT`/`ICARES_ORG_FIXTURE`.
- [x] Controles:
  - "Zonder organisaties" ziet geen menuknop;
  - "Met organisaties" ziet de knop, Onderwijs 1, Professional 3, Overig 1, en A–Z;
  - zoeken op "mee" → alleen MEE Noord;
  - het vinkje voor niet-actief → +1;
  - detail Albeda: tegels, de instrumenten (Beroepentest bij begeleiding, Studiekeuzetest en het onbekende type
    bij Overig) en extra € 150,00;
  - Aanpassen: afgenomen 300 → er is geen extra verbruik meer, en het bestand `dashboard-organisaties.json`
    bevat de correctie; Terug naar voorstel → weer € 150,00;
  - de periode "Van … tot …" → de getallen veranderen, met de indicatie-waarschuwing;
  - schermafbeeldingen in `test-output/`.
- [x] Commit `Organisaties: end-to-end-test`.

---

## Fase 4 — Afronden

- [x] `npm run typecheck`, `npm test`, `npm run e2e:organisaties` en `npm run e2e:offertes` (om te zien dat er
      niets stuk is) groen.
- [x] Een overdrachtsnotitie in de gedeelde notitiemap: branch, wat er gedeeld is aangepast, en de stappen voor de
      controle met de echte database.
- [ ] **Controle met de echte database door de gebruiker** (dev-dashboard op deze branch): lijkt het overzicht op
      `Aantal_clienten_per_active_IPorganisatie_2025.xlsx`? Welke licentietypes staan onder Nog indelen en welke
      instrumenttypes onder Overig? Die daarna aanvullen in `voorstel.ts` en `instrumenten.ts` (een aparte commit).
- [x] Niet pushen zonder akkoord.
