# Icares Dashboard: Organisaties en verbruik — ontwerp

Datum: 2026-12-02

## Doel

Een medewerker ziet per organisatie in Icares Professional hoeveel er gebruikt wordt: hoeveel nieuwe cliënten en
hoeveel professionals, en of dat meer of minder is dan de periode ervoor. Daarnaast ziet hij welke instrumenten
gebruikt zijn en hoe vaak. Ook ziet hij hoeveel cliënten een organisatie **boven het afgenomen aantal** zit, en welk
bedrag daarvoor extra gefactureerd moet worden.

Vandaag gebeurt dit met losse Excel-overzichten (bijv. `09 Klanten algemeen\Aantal_clienten_per_active_IPorganisatie_2025.xlsx`),
waarin de onderwijsorganisaties met de hand geel gemaakt zijn.

Het dashboard **maakt geen facturen** voor extra verbruik. Het toont alleen het bedrag. Een conceptfactuur in WeFact
kan later, als die functie uit "Offertes & licenties" klaar is.

## Rechten en menu

- Nieuw onderdeel in `MODULES` (`src/shared/scripts.ts`): `{ id: 'organisaties', title: 'Organisaties', summary: 'Verbruik per organisatie en extra verbruik boven het afgenomen aantal cliënten.' }`.
  De super admin heeft het altijd. Anderen krijgen het via **Beheer → gebruiker → Onderdelen**.
- In de zijbalk komt de knop **Organisaties**, alleen zichtbaar met het recht. Het hoofdproces controleert het recht
  bij elke aanvraag (`needOrganisaties()`).
- Wie het recht heeft, mag ook correcties opslaan (product en afgenomen aantal).

## Begrippen en rekenregels

### Cliënt

Een **cliënt** is elk cliëntaccount (`users.role = 'client'`) dat in Icares Professional bij de organisatie is
aangemaakt. Het telt mee in de periode waarin het account is aangemaakt (`users.created_at`). Het maakt niet uit
welke instrumenten de cliënt daarna maakt.

- Zacht verwijderde accounts (`users.deleted_at` gevuld, als die kolom bestaat) tellen ook mee, want ze zijn wél
  aangemaakt.
- Accounts die helemaal uit de database zijn gewist, kan het dashboard niet zien. Dat staat als uitleg onder het
  detailscherm.

### Professionals

Het aantal **professionalaccounts** (`users.role = 'professional'`) op de einddatum van de periode:
aangemaakt vóór de einddatum en toen nog niet (zacht) verwijderd. Organisatiemanagers tellen niet mee. De status
(actief, in afwachting, non-actief) telt niet mee, omdat het platform alleen de huidige status bewaart.
Ligt de einddatum in de toekomst, dan telt de stand van vandaag.

### Periode

Bovenaan het scherm kies je de periode:

- **Licentiejaar** (standaard). Per organisatie is dat het licentiejaar waarin vandaag valt. Het begint op de
  laatste verjaardag van `organizations.license_start_date` die op of vóór vandaag ligt, en duurt 12 maanden.
  De **vorige periode** is het licentiejaar ervoor. Is er geen startdatum, dan gelden het huidige en het vorige kalenderjaar. Begint een licentie op
  29 februari, dan is de verjaardag in andere jaren 28 februari. Ligt de startdatum in de toekomst, dan rekent
  het dashboard terug met hele jaren, zodat het "huidige licentiejaar" toch vandaag bevat.
- **Van … tot …** (beide datums inclusief), voor alle organisaties hetzelfde. De **vorige periode** ligt direct
  ervoor en is even lang. Bij hele maanden is dat evenveel maanden: "heel 2025" wordt vergeleken met "heel 2024",
  en een kwartaal met het kwartaal ervoor. Anders is het evenveel dagen.

Elke periode staat in het scherm met een korte naam: "2026" bij precies een kalenderjaar, "aug 2025 – jul 2026"
of "jan – mrt 2026" bij hele maanden, anders de datums ("10-1-2026 t/m 19-1-2026"). In het detailscherm staan de
precieze datums er ook bij.

Het detailscherm heeft een **eigen periodekeuze**. Die begint met wat in de lijst gekozen was; zo bekijk je per
organisatie het licentiejaar of een eigen periode, zonder dat de lijst verandert. Bij "Van … tot …" staan de datums
klaar op de periode die je op dat moment ziet.

### Stijging en daling

Per getal: het verschil met de vorige periode, in aantallen en in procenten (afgerond op hele procenten), altijd
met waartegen vergeleken is ("▲ +50 (28%) t.o.v. 2025"). Stijging staat met ▲ in groen, daling met ▼ in rood,
gelijk met "gelijk". Was het vorige aantal 0 en het huidige niet, dan staat er "nieuw".

### Product (voorstel en correctie)

Per organisatie moet het dashboard het product weten. Daaruit volgen het tabje (onderwijs of professional), het
voorstel voor het afgenomen aantal en de prijs voor extra verbruik.

Mogelijke producten: IP Standaard, IP Light, IP Onderwijs, IP MEE, IP Solo, IP Vijf, IPI, Skills Match en
**Intern/demo** (telt niet mee). Daarnaast is er de toestand **Nog indelen**, als er geen voorstel mogelijk is.

**Voorstel**, in deze volgorde:

0. **Eigen organisaties van Icares, demo's, tests en opschoonbakken**: de naam bevat "Icares", "demo",
   "geblokkeerd" of "opgeschoond", of het losse woord "test" (bijv. "Icares Marktscan", "Rudie … Test",
   "1GEBLOKKEERDE EN OPGESCHOONDE CLIENTEN en Profs"), of het is organisatie-id 1 → **Intern/demo**, wat het
   licentietype ook is. Deze staan standaard niet in de lijst (zie Schermen). Een andere organisatie verberg je
   door bij Aanpassen het product Intern/demo te kiezen.
1. **Licentietype uit het platform** (`organizations.license_type`, hoofdletters maken niet uit; bekende waarden
   uit 2019: `normal`, `ZZP`, `solo`):
   - bevat `solo` of `zzp` → IP Solo
   - bevat `vijf` of `five` → IP Vijf
   - bevat `light` → IP Light
   - bevat `mee` → IP MEE
   - bevat `educ`, `onderwijs` of `school` → IP Onderwijs
   - bevat `ipi` of `individual` → IPI
   - bevat `skills` → Skills Match
   - bevat `demo`, `intern` of `test` → Intern/demo
   - `normal`, `standard`, `standaard` of leeg → ga naar stap 2
   - elke andere waarde → **Nog indelen**
2. **Hints** (alleen bij `normal`, standaard of leeg):
   - de notities hebben een `<IPIPrice>` → IPI
   - de naam bevat het woord "MEE" (als los woord, hoofdletters maken niet uit) → IP MEE
   - de naam past bij een klantmap in `01 Klanten\Icares Professional\02 Onderwijsversie` → IP Onderwijs
     (vergelijken zonder spaties, leestekens en hoofdletters; de ene naam bevat de andere; minimaal 5 tekens)
   - anders → IP Standaard

**Correctie**: in het detailscherm klik je op **Aanpassen**. Je kiest het product en vult eventueel het afgenomen
aantal in. Je ziet daarbij wat het voorstel was. Met **Terug naar voorstel** haal je je correctie weer weg.

### Afgenomen aantal cliënten (voorstel en correctie)

Het **voorstel** gebruikt het aantal professionalaccounts van vandaag:

| Product | Voorstel afgenomen aantal |
|---|---|
| IP Standaard, IP Onderwijs, IP MEE | professionals × 100 |
| IP Light | professionals × 10 |
| IP Vijf | 5 |
| IP Solo | geen voorstel; zelf invullen (12, 25 of 50) |
| IPI, Skills Match, Intern/demo, Nog indelen | niet van toepassing |

Bij **Aanpassen** kun je het aantal invullen zoals het in de licentie staat. Een leeg veld betekent: gebruik het
voorstel.

### Extra verbruik

Alleen bij **IP Standaard, IP Light, IP Onderwijs en IP MEE**:

- te veel = nieuwe cliënten in de periode − afgenomen aantal (minimaal 0)
- aantal keer = elke **begonnen** 100 te veel: `ceil(te veel / 100)` (30 te veel = 1 keer, 130 te veel = 2 keer)
- bedrag = aantal keer × prijs voor 100 extra cliënten (excl. btw)

De prijs komt uit de prijstabel van het dashboard (`extra100`; bij IP Onderwijs van de variant "bestaand", anders
"nieuw"). Het dashboard kiest het jaar waarin de periode begint. Staat dat jaar niet in de prijstabel, dan neemt
het het dichtstbijzijnde eerdere jaar, en anders het eerste jaar dat er wel is. Ontbreekt `extra100`, dan gebruikt het
dashboard € 250 (Standaard, Light) of € 150 (Onderwijs, MEE) en meldt het dat erbij.

Bij IP Solo en IP Vijf toont het detailscherm alleen het aantal cliënten te veel, met de tekst "Voor dit product
staat geen prijs voor extra verbruik in de prijstabel". Bij IPI, Skills Match, Intern/demo en Nog indelen staat er
"niet van toepassing".

Kies je zelf een periode die geen licentiejaar is, dan rekent het dashboard het extra verbruik over die periode
uit. Er staat dan bij: "Het afgenomen aantal geldt per licentiejaar; dit bedrag is alleen een indicatie."

### Instrumenten

In het detailscherm staat per instrument het aantal **afnames door cliënten** van de organisatie
(`users_tests` + `tests`, via `users.organization_id` en `users.role = 'client'`):

- **gestart** = afnames met `started_at` in de periode
- **afgerond** = afnames met `finished_at` in de periode

Dat geldt voor deze periode en de vorige periode. Instrumenten met alleen nullen worden niet getoond.

Vertaling van de technische namen (`tests.type`). Bekend uit de database van 2018:

| `tests.type` | Naam in het dashboard | Groep |
|---|---|---|
| `career_choice_test` | Beroepentest | Begeleidingsinstrumenten |
| `capaz_study_test` | CAPAZ-Studie | Begeleidingsinstrumenten |
| `capaz_work_test` | CAPAZ-Werk | Begeleidingsinstrumenten |
| `cube8_photo_test` | CUBE8 Fotoalbum | Begeleidingsinstrumenten |
| `cube8_blackboard_test` | CUBE8 Schoolbord | Begeleidingsinstrumenten |
| `cube8_notice_board_test` | CUBE8 Prikbord | Begeleidingsinstrumenten |
| `oasez_test` | OASE-Z | Begeleidingsinstrumenten |
| `professional_aspects_test` | Beroepsaspecten | Begeleidingsinstrumenten |
| `physical_criteria_test` | Functionele Beperkingen Lijst | Begeleidingsinstrumenten |
| `handicaps` | Functionele beperkingen (handicaps) | Begeleidingsinstrumenten |
| `taco_test` | TaCo’s | Begeleidingsinstrumenten |
| `education_choice_test` | Studiekeuzetest | Overig |

Nieuwere instrumenten (zoals Enneagram en Loopbaanwaarden) hebben een type dat we nog niet kennen. Elk onbekend
type staat onder **Overig**, met de technische naam erbij, zodat er niets verdwijnt. Na de eerste controle met de
echte database voegen we die types toe aan de lijst.

## Schermen

### Lijst

- **Tabjes** met het aantal organisaties erbij:
  - **Onderwijs**: IP Onderwijs
  - **Professional**: Standaard, Light, MEE, Solo, Vijf, IPI en Skills Match
  - **Overig**: Nog indelen (en Intern/demo, als dat vinkje aan staat). Dit tabje staat er alleen als er zulke
    organisaties zijn.
- **Zoekbalk**: zoekt in de naam (hoofdletters maken niet uit) en op het exacte platform-id.
- **Periode**: Licentiejaar, of Van … tot … met twee datumvelden.
- Vinkje **Ook niet-actieve organisaties**. Standaard zie je alleen organisaties met status `active`. Heeft de
  database geen statuskolom, dan zie je alles.
- Vinkje **Ook Icares en demo's**. Standaard staan Intern/demo-organisaties niet in de lijst; met het vinkje zie
  je ze onder Overig, zodat je een verkeerde indeling kunt terugdraaien.
- **Sortering**: A–Z op naam (Nederlandse sortering).
- **Kolommen**:
  - naam, met klein eronder het platform-id en (bij Licentiejaar) het licentiejaar;
  - product (met "voorstel" of "aangepast");
  - nieuwe cliënten dit licentiejaar (bij een eigen periode: met de naam van de periode in de kop);
  - nieuwe cliënten vorig licentiejaar;
  - verschil, met "t.o.v. …";
  - **Mag gebruiken**: het afgenomen aantal cliënten;
  - professionals;
  - extra verbruik: "30 te veel → € 150,00", "nog 80 over", "afgenomen onbekend" of "n.v.t.".
- **Altijd actueel**: de cijfers komen telkens rechtstreeks uit de database. Het scherm haalt ze opnieuw op bij
  openen, bij terugkomen uit het detailscherm en vanzelf elke 5 minuten. Er staat "Bijgewerkt om …" bij, met de knop
  **Vernieuwen**.

### Detail (klik op een organisatie)

- **Kop**: naam, platform-id, licentietype en status uit het platform. Daaronder:
  - het product;
  - **Mag gebruiken (afgenomen)**: "200 cliënten per licentiejaar", met de herkomst ("voorstel: 2 professionals ×
    100" of "aangepast door …");
  - **Licentiejaar** (of Periode), bijv. "2026 (1-1-2026 t/m 31-12-2026)";
  - **Vergeleken met**: de vorige periode.

  Daarnaast de knoppen **Aanpassen**, **Terug naar de lijst** en **Vernieuwen** (met "Bijgewerkt om …"; ook
  hier vanzelf elke 5 minuten).
- **Pakket**: "Basis: CUBE8, OASE-Z (Beroepentest zit er altijd in)", "Groot: alle instrumenten en modules",
  "Compleet: alle instrumenten en modules, en Skills Match" of "nog niet ingevuld". Je vult het in bij Aanpassen.
  In de lijst staat het pakket achter het product ("IP Onderwijs · Basis").
- **Vier tegels**, elk met de periode in de titel, van links naar rechts:
  - "Nieuwe cliënten in 2026" (met "▲ … t.o.v. 2025");
  - "Professionals op 2-12-2026 (vandaag)" (met de vergelijking);
  - "Professionals op 31-12-2025";
  - "Nieuwe cliënten in 2025" (helemaal rechts).
- **Extra verbruik in 2026**, als stapsgewijze berekening:

  | | |
  |---|---|
  | Nieuwe cliënten in 2026 | 230 |
  | Mag gebruiken (afgenomen) — voorstel: 2 professionals × 100 | − 200 |
  | Boven het afgenomen aantal | 30 cliënten te veel |
  | Blokken van 100 extra cliënten (elke begonnen 100 telt) | 1 × € 150,00 |
  | **Extra te factureren** | **€ 150,00** excl. btw |

  Daaronder staat de uitleg van de prijs ("IP Onderwijs: € 150,00 per begonnen 100 cliënten …, prijstabel 2026").
  Zit de organisatie niet boven het afgenomen aantal, dan staat er: "Geen extra verbruik: 180 van de 200 cliënten
  gebruikt (nog 20 over)."
- **Instrumenten**: tabel met de kolommen "Aantal keer gestart" en "Aantal keer afgerond", elk met een kolom per
  periode (bijv. 2026 en 2025). Eerst de begeleidingsinstrumenten, daaronder Overig. Is het pakket ingevuld en is er
  in deze periode een begeleidingsinstrument gestart dat niet in het pakket zit, dan staat erboven: "Gebruikt in
  2026, maar niet in het pakket: CUBE8 (3×). Klopt het pakket, dan is dit mogelijk extra te factureren." De
  Beroepentest telt daarbij niet mee (die zit altijd in het pakket); de CUBE8-varianten tellen samen.
- **Organisatiemanagers en professionals**: twee lijsten met naam, e-mail, status, aantal gekoppelde cliënten,
  aangemaakt en laatst ingelogd (als de database dat bijhoudt). Standaard alleen de actieve (status `active`); met
  het vinkje **Ook niet-actieve** zie je iedereen. In de kop staat hoeveel er actief en niet actief zijn. Verwijderde
  accounts staan er niet in.
- **Aanpassen** (venster):
  - product (keuzelijst; eerste keuze "Voorstel: …");
  - pakket (Nog niet ingevuld, Basis, Groot, Compleet); bij Basis vink je de instrumenten en modules aan (de lijst
    uit de prijscatalogus, plus Skills Match);
  - mag gebruiken (getal, leeg = voorstel, met de uitleg "Solo: 12, 25 of 50");
  - **licentiejaar begint op** (datum; leeg = de startdatum uit het platform, die erbij staat). Het licentiejaar
    rekent dan met deze datum; in het detailscherm staat "aangepast" achter het licentiejaar;
  - het voorstel ter vergelijking, en wie het het laatst heeft aangepast en wanneer.

  Knoppen: **Opslaan**, **Alles terug naar voorstel** en **Annuleren**. Wat op "voorstel" of "niet ingevuld" staat,
  wordt niet opgeslagen; staat alles zo, dan verdwijnt de organisatie uit het correctiebestand.

### Verplaatsen tussen Onderwijs en Professional

In de lijst (onder het product) en in het detailscherm (naast Aanpassen) staat een knop **Naar Professional** of
**Naar Onderwijs**. Die zet het product om (naar Onderwijs: IP Onderwijs; naar Professional: het voorgestelde
professional-product, anders IP Standaard) en laat de andere aanpassingen (pakket, mag gebruiken, licentiestart)
staan. Is het nieuwe product gelijk aan het voorstel, dan wordt alleen de productcorrectie weggehaald.

### Meldingen

- Is de tunnel nog niet open, dan opent het dashboard hem zelf (zoals bij Personen beheren). Lukt dat niet, dan
  komt de bekende melding uit de kluis- of tunnelcontrole.
- Kan het correctiebestand niet gelezen worden, dan werkt het scherm met alleen voorstellen. Bovenaan staat dan een
  waarschuwing.
- Bij opslaan zonder gesynchroniseerde map: "De map … is niet gevonden. Staat SharePoint gesynchroniseerd? Stel de
  map in bij Deze pc."

## Gedeeld correctiebestand

`<salesRoot>\01 Klanten\Icares Professional\dashboard-organisaties.json`. Hierin staat `salesRoot` = de map
"01 Marketing - Sales - Klanten", die al bij Deze pc is ingesteld.

```json
{
  "organisaties": {
    "79": { "product": "ip-onderwijs", "afgenomen": 900, "door": "Naam", "op": "2026-12-02T10:00:00.000Z" },
    "10": { "pakket": "basis", "instrumenten": ["CUBE8", "OASE-Z"], "door": "Naam", "op": "2026-12-02T11:00:00.000Z" }
  }
}
```

Elk veld is optioneel; wat ontbreekt, volgt het voorstel (of is "niet ingevuld").

- `product`: een van `ip-standaard`, `ip-light`, `ip-onderwijs`, `ip-mee`, `ip-solo`, `ip-vijf`, `ipi`,
  `skills-match`, `intern`.
- `afgenomen`: een geheel getal ≥ 0.
- `pakket`: `basis`, `groot` of `compleet`.
- `instrumenten`: alleen bij `basis`; namen uit de prijscatalogus (`INSTRUMENTEN`, `IP_MODULES`) en "Skills Match".
- `licentieStart`: begindatum van de licentie (`YYYY-MM-DD`), als die in het platform niet klopt.
- Je slaat **per organisatie** op. Het dashboard leest het bestand opnieuw, werkt alleen die ene organisatie bij en
  schrijft het geheel weg via een tijdelijk bestand, met een `.bak` van de vorige versie.
- **Conflict**: het scherm stuurt de `op` mee van de correctie zoals die bij het openen was (of `null`). Is die in
  het bestand intussen anders, dan weigert het dashboard met de melding: "Een collega heeft deze organisatie
  intussen aangepast. Vernieuw en probeer het opnieuw."

## Opbouw

### Rekenwerk zonder database: `src/shared/organisaties/`

- `types.ts`: de types voor het hele onderdeel. Dus productsoort, periodekeuze, ruwe rijen, overzicht, detail en
  correctie.
- `periode.ts`: licentiejaar, eigen periode, vorige periode, datum-helpers. Alle datums zijn `YYYY-MM-DD`. Het
  einde van een periode telt niet mee.
- `instrumenten.ts`: de vertaaltabel `tests.type` → naam en groep.
- `voorstel.ts`: het voorstel voor product en afgenomen aantal, de klantmap-vergelijking en het samenvoegen met
  correcties.
- `verbruik.ts`: tellen per periode, stijging en daling, extra verbruik en het opzoeken van de prijs in de
  prijstabel.

### Hoofdproces: `src/main/organisaties/`

- `bron.ts`: de interface `OrgBron`, met de methodes `organisaties()`, `nieuweClienten(van, tot)`,
  `professionals()` en `afnames(orgId, van, tot)`.
  - `mysqlBron(conn)`: kijkt eerst via `information_schema.columns` welke kolommen er zijn (`license_type`,
    `status`, `deleted_at`, `license_start_date`) en past de query's daarop aan. Alles is alleen-lezen. De query's
    geven ruwe rijen (cliënten per organisatie per dag, en professionals en afnames als losse rijen); het rekenen
    gebeurt in `shared`.
  - `fixtureBron(bestand)`: leest dezelfde gegevens uit een JSON-bestand. Wordt gebruikt als `ICARES_ORG_FIXTURE`
    is gezet (tests en demo), net als `ICARES_WEFACT_URL` bij WeFact.
- `opslag.ts`: het correctiebestand lezen en per organisatie opslaan, met conflictcontrole.
- `klantmappen.ts`: de namen van de mappen in `02 Onderwijsversie` lezen (leeg als de map ontbreekt).
- `service.ts`: verbindt kluis, tunnel, bron, opslag, prijstabel (`laadPrijzen`) en rekenwerk tot `overzicht()`,
  `detail()` en `aanpassen()`.

### IPC (alleen toevoegingen)

- `src/shared/ipc.ts`:
  - `orgOverzicht(periode)`
  - `orgDetail(orgId, periode)`
  - `orgAanpassen(orgId, correctie | null, vorigeOp)`
- `src/preload/index.ts`: de drie namen achteraan in `METHODS`.
- `src/main/index.ts`: de handlers met `wrap()` en `needOrganisaties()`.

### Scherm

- `src/renderer/src/Organisaties.tsx`: lijst, detail en het venster Aanpassen. Het gebruikt de bestaande stijl
  (`styles.css`, `ui.tsx`).
- `src/renderer/src/App.tsx`: `canOrganisaties` en de menuknop, op dezelfde manier als Offertes.

## Testen

- **Unit-tests (vitest)**:
  - `organisaties-periode.test.ts`: licentiejaar (gewoon, 29 februari, startdatum in de toekomst, geen
    startdatum), eigen periode met vorige periode.
  - `organisaties-voorstel.test.ts`: licentietypes, hints, klantmap-vergelijking, voorstel afgenomen aantal,
    samenvoegen met correcties.
  - `organisaties-verbruik.test.ts`: tellen per periode, professionals op einddatum (met verwijderd),
    stijging/daling/nieuw, extra verbruik (0, 30 en 130 te veel), prijs uit de prijstabel, de
    standaardprijs-terugval en het kiezen van het jaar.
  - `organisaties-bron.test.ts`: `mysqlBron` met een nep-verbinding (kolommen wel en niet aanwezig, omzetten van
    rijen).
  - `organisaties-opslag.test.ts`: lezen zonder bestand, opslaan, terug naar voorstel, conflict, ontbrekende map.
- **E2e** `tests/e2e-organisaties.mjs` (script `npm run e2e:organisaties`): een tijdelijke kluis met een gebruiker
  met en zonder het recht, `ICARES_USERDATA`, `ICARES_SETTINGS` met een tijdelijke salesRoot en
  `ICARES_ORG_FIXTURE` met testgegevens. Het controleert:
  - dat het menu zichtbaar is (en onzichtbaar zonder het recht);
  - de tabjes met aantallen, A–Z, en het zoeken;
  - de periode "Van … tot …";
  - het detailscherm: tegels, instrumenten, en het bedrag van het extra verbruik;
  - dat een correctie opslaan het bedrag verandert en in het gedeelde bestand terechtkomt.
- **Controle met de echte database** (door de gebruiker, na de bouw), met in het dev-dashboard Organisaties open:
  - kloppen de aantallen grofweg met het overzicht van 2025?
  - welke licentietypes en instrumenttypes staan onder Nog indelen of Overig?

  Die vullen we daarna aan in `voorstel.ts` en `instrumenten.ts`.

## Niet in deze versie

- Een conceptfactuur in WeFact maken voor het extra verbruik.
- Een export naar Excel.
- Een historie van de status van professionals (het platform bewaart alleen de huidige status).
