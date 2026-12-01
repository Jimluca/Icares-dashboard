# Icares Dashboard: Offertes, licenties en conceptfacturen — ontwerp

Datum: 2026-12-01

## Doel

Een medewerker stelt in het dashboard met keuzelijsten samen wat een klant afneemt (product, pakket, aantal
cliënten, professionals, extra's, BTW) en ziet direct de prijs volgens de prijslijsten. Met één klik maakt het
dashboard daarvan:

1. een **offerte** of **licentieovereenkomst** in de bestaande Word-opmaak (Word + PDF, in de klantmap), en
2. een **conceptfactuur in WeFact** met de juiste productcodes.

Vandaag gebeurt dit met de hand: een "Format …"-sjabloon kopiëren, prijzen overtikken uit de prijslijst-PDF en de
factuur los in WeFact maken. De prijslijsten zelf maakt het dashboard **niet**; die zijn alleen de prijsbron.

Bouwvolgorde: **1. prijstabel en rekenhulp → 2. offertes en licenties → 3. conceptfactuur in WeFact.** Elk deel is
los bruikbaar en wordt apart opgeleverd en getest.

## Rechten en menu

- Nieuw onderdeel in `MODULES` (`src/shared/scripts.ts`): `{ id: 'offertes', title: 'Offertes & licenties' }`.
  De super admin heeft het altijd; anderen krijgen het via **Beheer → gebruiker → Onderdelen**, net als
  "Administratie (WeFact)".
- In de zijbalk vervalt de uitgeschakelde knop "Prijslijsten" onder "Binnenkort". In de plaats komt
  **Offertes & licenties** (alleen zichtbaar met het recht). Het hoofdproces controleert het recht bij elke aanvraag.
- **Beheer → Prijzen** (nieuw tabblad, alleen super admin) voor het onderhoud van de prijstabel.

## Deel 1 — Prijstabel en rekenhulp

### Producten en wat je kiest

| Product | Keuzes | Prijsopbouw | BTW (standaard) |
|---|---|---|---|
| IP Standaard | pakket (Basis/Groot/Compleet), extra instrumenten, extra modules, Skills Match, extra professionals | pakket + extra's; extra professional (incl. 100 cliënten) | 21% |
| IP Light | als Standaard | als Standaard; extra professional (10 cliënten) of extra 100 cliënten | 21% |
| IP Solo | staffel 12/25/50 cliënten, pakket, extra instrumenten/modules, Skills Match | alle prijzen per staffel | 21% |
| IP Vijf | Enkel / Basis / Compleet | vaste prijs (5 cliënten, max. 5 jaar) | 21% |
| IPI | aantal opties (0–9), aantal cliënten | prijs per cliënt × aantal | 21% |
| IP Onderwijs | variant (bestaande klant / nieuwe klant), pakket, extra's, extra professionals, extra beroepenset | als Standaard | vrijgesteld (CRKBO), te wijzigen naar 21% |
| IP MEE | pakket, extra's, extra professionals | als Onderwijs | 21% |
| Quest | aantal leerlingen, optioneel "gecombineerd met IP Onderwijs" | €400 tot 50 leerlingen, daarboven €8 per leerling; korting op IPO-pakketprijs (zie hieronder) | vrijgesteld (CRKBO) |
| Skills Match | Bundel (100) / Mini (20) / Combi Bundel / Combi Mini, extra instrumenten en modules | vaste bundelprijs + extra's | 21% |
| Study (Gouden licentie) | niveau MBO/HBO/WO, aantal gekoppelde opleidingen | staffelformule (zie hieronder) | vrijgesteld (CRKBO) |
| Training | op locatie (km) / bij Icares (aantal personen) | vast bedrag + km-vergoeding, of prijs per persoon | 21% |

Regels die het scherm afdwingt:

- Bij Groot en Compleet zijn alle instrumenten en modules inbegrepen; de keuzevakjes voor extra's staan dan uit.
  Bij Compleet ook Skills Match.
- Bij Basis (IP Standaard, Light, Solo en Vijf) zitten 3 instrumenten, of 2 instrumenten en 1 module, in het
  pakket. Het scherm laat die 3 kiezen
  (zodat ze in de licentie komen); alleen wat dáárboven gekozen wordt, kost extra. Bij IP Onderwijs en MEE zit
  een vaste set in Basis (Beroepentest, CUBE8, CAPAZ-Studie; MEE: CAPAZ-Studie óf -Werk).
- Kiest iemand bij Basis zoveel extra's dat Groot of Compleet goedkoper is, dan toont het scherm dat ("Compleet is
  €… goedkoper"), maar het verandert de keuze niet zelf.
- Quest-korting op de IPO-pakketprijs bij combinatie: 101–200 leerlingen 10%, elke volgende 100 leerlingen 10% meer,
  tot 90% bij 901–1000; boven 1000 leerlingen is het IPO-pakket gratis. Extra beroepensets vallen niet onder de
  korting. Staat "gecombineerd met IP Onderwijs" aan, dan verschijnen in de Quest-berekening ook de IPO-velden
  (variant, pakket, extra's, professionals); het overzicht bevat dan de Quest-regel, de IPO-regels en de
  kortingsregel. Zonder combinatie bestaat de berekening alleen uit de Quest-regel.
- Study: `prijs(n) = afgerond op €0,10 (index × basisstaffel(n))`, met `basisstaffel(1) = 300` en per extra
  opleiding: 2–3: 150 (MBO: 100), 4–8: 90, 9–10: 80, 11–20: 50, 21–29: 30, 30–88: 25, 89–149: 20, 150–219: 15,
  vanaf 220: 10. Voor 2026 is `index = 1,03`; dit geeft exact alle 850 bedragen uit de CRKBO-tabellen MBO/HBO/WO
  2026 (gecontroleerd). Maximaal aantal: MBO 250, HBO en WO 300. Per jaar stelt de super admin de index (of een
  nieuwe staffel) in.
- IPI: prijs per cliënt volgens de tabel "Beroepentest + n opties" (niet per optie optellen: +9 is goedkoper dan
  +8 plus één optie).

### Wat je ziet

- Links het formulier: **Jaar** (2026, 2027, …), **Product**, daarna alleen de velden die bij dat product horen,
  en **BTW** (21% / vrijgesteld CRKBO), vooringevuld volgens het product.
- Rechts live het overzicht: regels (omschrijving, aantal, stukprijs, bedrag, WeFact-code), subtotaal, BTW, totaal.
  Een jaar zonder prijs voor het gekozen product geeft de melding "Voor 2027 is nog geen prijs voor … ingevuld"
  en geen bedrag.
- Onder het overzicht de klant en de knoppen voor deel 2 en 3.

### Prijsgegevens

- **Ingebouwd**: alle prijzen uit de prijslijsten 2026 en de 2027-lijsten die er al zijn (zie bijlage), met per
  regel de WeFact-productcode (overgenomen uit het WeFact-productoverzicht; ontbrekende codes blijven leeg).
- **Gedeeld bestand**: wijzigingen van de super admin komen in
  `%USERPROFILE%\Icares B.V\Personeel - Documenten\01 Marketing - Sales - Klanten\02 Prijslijsten\dashboard-prijzen.json`
  (gesynchroniseerd via SharePoint). Bij het laden geldt: gedeeld bestand vóór ingebouwd, per jaar en product.
  De map is in te stellen bij **Deze pc** (instelling `salesRoot`, standaard
  `%USERPROFILE%\Icares B.V\Personeel - Documenten\01 Marketing - Sales - Klanten`).
- Opslaan gaat via een tijdelijk bestand en hernoemen, met de vorige versie als `dashboard-prijzen.json.bak`. In het
  bestand staat wie het wanneer heeft bijgewerkt. Is het bestand sinds het openen door iemand anders gewijzigd, dan
  weigert het dashboard op te slaan en vraagt het om opnieuw te laden.
- **Beheer → Prijzen**: per jaar en product de bedragen, BTW-standaard en WeFact-codes wijzigen; een nieuw jaar
  aanmaken als kopie van het vorige, met een percentage (bijv. CPI 3%) dat op hele euro's wordt afgerond (Study: de
  index wordt vermenigvuldigd).

### Techniek

- `src/shared/prijzen/catalogus.ts` — typen (`Product`, `Variant`, `Prijsregel`, `Jaarprijzen`) en de ingebouwde
  prijzen 2026/2027.
- `src/shared/prijzen/bereken.ts` — één zuivere functie `bereken(keuze, prijzen): Uitkomst` met de regels, totalen en
  meldingen. Geen I/O; gebruikt door scherm, documenten en WeFact.
- `src/main/prijzen/opslag.ts` — gedeeld bestand lezen, samenvoegen met de ingebouwde prijzen, veilig wegschrijven.
- `src/renderer/src/Offertes.tsx` (rekenhulp + klant + knoppen) en `src/renderer/src/PrijzenBeheer.tsx`.
- IPC-kanalen in `src/shared/ipc.ts` volgens het bestaande patroon (`Result<T>` met Nederlandse foutmeldingen).

## Deel 2 — Offertes en licenties

### Sjablonen

- Van elk bestaand "Format …"-sjabloon in `04 Offertes en contracten` maak ik eenmalig een kopie met invulvelden
  tussen `«` en `»`. Opmaak, logo, tekstvakken en teksten blijven gelijk; alleen de in te vullen plekken worden een
  veld. Optionele regels (Skills Match, extra instrumenten, extra accounts) krijgen een voorwaarde
  (`«#skillsmatch»…«/skillsmatch»`), lijsten een herhaling (`«#regels»…«/regels»`).
- De kopieën staan in `04 Offertes en contracten\Dashboard-sjablonen\`, met daarin `LEESMIJ - velden.docx`: welke
  velden er zijn en hoe je een sjabloon aanpast. Marketing kan de sjablonen zo zelf in Word bijwerken.
- Velden (alle sjablonen): `Klant`, `Aan`, `Adres`, `Postcode`, `Plaats`, `Datum`, `Betreft`, `Ingangsdatum`,
  `Jaar`, `Product`, `Pakket`, `Clienten`, `Professionals`, `Totaal_excl`, `BTW_tekst`, `BTW_bedrag`,
  `Totaal_incl`, en de regels (`Omschrijving`, `Aantal`, `Stukprijs`, `Bedrag`). Productspecifieke velden
  (bijv. `Prijs_Basispakket`, `Prijs_Extra_account`, `Aantal_extra_accounts`, `Leerlingen`, `Opleidingen`,
  `Niveau`) staan in de LEESMIJ. Keuzevakjes voor instrumenten worden `☒`/`☐` waar het sjabloon ze heeft.
- Sjablonen:
  - Licentie: IPI, IPVijf, IPSolo, IPSolo-uitbreiding (12→25→50), IPLight, IPStandaard, IPOnderwijs, IPMEE,
    Skills Match, Combi Mini (ISM + Beroepentest), Quest.
  - Offerte: IPSolo, IPLight, Skills Match, SM-BT, Training.
  - Nieuw: één **algemeen offertesjabloon** in dezelfde huisstijl (gebaseerd op O3 IPSolo) met een regeltabel, voor
    producten zonder eigen offerte (IP Standaard, Onderwijs, MEE, IPI, IPVijf, Quest, Study).
  - Study heeft (nog) geen licentiesjabloon: voor Study maakt het dashboard alleen de algemene offerte.

### Maken

1. De medewerker kiest de **klant**: zoeken in WeFact (debiteuren; naam, adres en contactpersoon worden
   overgenomen) of handmatig invullen (nieuwe klant). Daarnaast: datum (standaard vandaag) en ingangsdatum.
2. **Offerte maken** of **Licentie maken**. Het dashboard kiest het sjabloon bij product en soort; ontbreekt dat,
   dan is de knop uitgeschakeld met de reden erbij.
3. Het dashboard vult het sjabloon en slaat het op in de klantmap onder `salesRoot\01 Klanten\`:

   | Product | Map |
   |---|---|
   | IP Standaard, Light, Solo, MEE, Training | `Icares Professional\01 Marktgerichte versie\<Klant>` |
   | IP Onderwijs | `Icares Professional\02 Onderwijsversie\<Klant>` |
   | IP Vijf | `Icares Professional\03 Vijf IP\<Klant>` |
   | IPI | `Icares Professional\04 IPIndividual\<Klant>` |
   | Skills Match | `Icares Professional\05 Icares Skills Match\<Klant>` |
   | Quest | `Icares Quest\<Klant>` |
   | Study | `Icares Study\01 Gouden organisaties algemeen\<Klant>` |

   Bestaat de klantmap al (ook met iets andere schrijfwijze: hoofdletters en spaties tellen niet), dan die; anders
   wordt hij aangemaakt. Tekens die niet in een bestandsnaam mogen, worden weggelaten.
4. Bestandsnaam zoals nu gebruikelijk: `Offerte_<Product>_<Klant>_<d-m-jjjj>.docx` of
   `Licentieovk_<Product>_<Klant>_<d-m-jjjj>.docx` (bijv. `Licentieovk_IPStandaard_Arbotaal_1-12-2026.docx`).
   Bestaat de naam al, dan komt er ` (2)`, ` (3)` … achter. Er wordt nooit iets overschreven.
5. **Word** zet er een PDF naast (onzichtbaar, via PowerShell en `ExportAsFixedFormat`, maximaal 60 seconden).
   Daarna opent het dashboard de PDF en biedt "Map openen" en "Word-bestand openen".
6. Elke aanmaak komt in het auditlog (wie, wat, welk bestand).

### Fouten

- Geen Word op de pc of Word reageert niet: het Word-bestand staat er wel; melding "PDF maken lukte niet (Word niet
  gevonden). Open het Word-bestand en sla het op als PDF."
- Sjabloon met een onbekend of kapot veld: melding met de veldnaam en het sjabloon; er wordt niets opgeslagen.
- Klantmap niet bereikbaar (SharePoint niet gesynchroniseerd): melding met de verwachte map en de tip om
  `salesRoot` bij Deze pc in te stellen.

### Techniek

- Nieuwe npm-pakketten: `docxtemplater` en `pizzip` (vullen van de `.docx`, ook als Word een veld over meerdere
  stukjes tekst heeft verdeeld, en in tekstvakken).
- `src/main/documenten/sjablonen.ts` (sjabloon zoeken bij product/soort, vullen), `src/main/documenten/pdf.ts`
  (Word-export), `src/main/documenten/klantmap.ts` (map en bestandsnaam).

## Deel 3 — Conceptfactuur in WeFact

- Knop **Conceptfactuur in WeFact**, actief zodra er een berekening is en een klant uit WeFact is gekozen.
- Eerst een **controlescherm**: debiteur (code en naam), de regels (WeFact-code, omschrijving, aantal, stukprijs
  excl. BTW, BTW-percentage) en het totaal. Pas na **Bevestigen** maakt het dashboard de concept.
- Het dashboard maakt **alleen een concept** (`invoice add`). Het verstuurt, nummert of boekt niets; dat gebeurt in
  WeFact. Na het aanmaken toont het de conceptcode en de melding dat hij in WeFact klaarstaat.
- **Controle vooraf**: het dashboard haalt de WeFact-producten op en waarschuwt als een code niet bestaat of als de
  WeFact-prijs afwijkt van de prijstabel (bijv. IPL-CP en IPL-CP27, die in WeFact verwisseld lijken). De concept
  wordt gemaakt met de prijs uit de prijstabel; bij een afwijking moet de medewerker die eerst bevestigen.
  Regels zonder WeFact-code gaan als vrije regel mee (omschrijving + prijs) en staan in de waarschuwing.
- BTW per regel: 21% of 0% (vrijgesteld), volgens de keuze in de rekenhulp.
- Elke aanmaak komt in het auditlog.

### Techniek

- `src/main/wefact/client.ts`: POST (form-data) met `api_key`, `controller`, `action` naar de WeFact-API
  (`https://api.mijnwefact.nl/v2/`, te overschrijven met `ICARES_WEFACT_URL` voor tests). Alleen deze acties zijn
  toegestaan: `debtor list`, `product list`, `invoice add`; elke andere actie geeft een fout.
- De API-sleutel komt uit de kluis (bestaande vermelding "WeFact API"); zonder sleutel is de knop uitgeschakeld
  met de reden erbij.
- Foutmeldingen in het Nederlands, o.a. "Dit IP-adres staat niet op de WeFact-whitelist (WeFact > Instellingen >
  API > Whitelist)" en de uurlimiet van de API.

## Testen

- **Eenheidstests** (`vitest`):
  - `bereken`: per product een of meer gevallen met de bedragen uit de prijslijsten; Study tegen alle 850
    tabelbedragen 2026; Quest-korting op de grenzen (100/101, 1000/1001); IPI +8/+9; "Compleet is goedkoper".
  - Prijsopslag: samenvoegen ingebouwd/gedeeld, nieuw jaar met percentage, weigeren bij gewijzigd bestand.
  - Klantmap en bestandsnaam: bestaande map met andere schrijfwijze, verboden tekens, ` (2)`.
  - Sjablonen: een klein test-sjabloon met tekstvak, voorwaarde en herhaling wordt correct gevuld.
  - WeFact: alleen toegestane acties; juiste velden voor `invoice add`; foutvertaling.
- **E2E** (`npm run e2e:offertes`): echt programma met testkluis, een tijdelijke `salesRoot` met test-sjablonen en
  een nagebootste WeFact-server (`tests/fake-wefact.mjs`). Klikt: product kiezen, extra's, klant zoeken, offerte en
  licentie maken (Word-bestand aanwezig; PDF alleen als Word er is), conceptfactuur met controlescherm. Raakt de
  echte WeFact, SharePoint en kluis niet.

## Buiten dit ontwerp

- Prijslijst-PDF's maken of bijwerken.
- Offertes of facturen e-mailen vanuit het dashboard.
- Study Internationaal en Bronzen licenties (prijzen staan in andere bestanden; kan later als product erbij).
- Facturen nummeren of versturen (blijft in WeFact).

## Open punten (te bevestigen door de super admin in Beheer → Prijzen)

- IP Onderwijs 2026 kent twee lijsten: bestaande klant (€540 / €165) en nieuwe klant vanaf april (€600 / €175,
  zonder Groot pakket). Voor 2027 is er alleen "bestaande klant" (€560 / €170). Voor "nieuwe klant 2027" staat
  niets ingevuld tot het bekend is.
- Voor Quest, Skills Match en Study bestaat nog geen 2027-lijst: 2027 staat leeg tot het is ingevuld.
- In WeFact lijken enkele codes of prijzen niet te kloppen (o.a. IPL-CP/IPL-CP27, IPL-GP dubbel). Het dashboard
  waarschuwt; corrigeren gebeurt in WeFact.

## Bijlage — ingebouwde prijzen (excl. BTW, tenzij vrijgesteld)

| Product / onderdeel | 2026 | 2027 |
|---|---|---|
| **IP Standaard** Basis / Groot / Compleet | 2150 / 3350 / 3600 | 2200 / 3450 / 3450 |
| extra instrument / module / Skills Match | 165 / 300 / 450 | 170 / 300 / 250 |
| extra professional (100 cliënten) | 250 | 250 |
| **IP Light** Basis / Groot / Compleet | 2150 / 3350 / 3600 | 2200 / 3450 / 3450 |
| extra instrument / module / Skills Match | 165 / 300 / 450 | 170 / 300 / 250 |
| extra professional (10 cliënten) / extra 100 cliënten | 30 / 250 | 30 / 250 |
| **IP Solo** Basis 12 / 25 / 50 | 490 / 850 / 1450 | 505 / 875 / 1495 |
| Groot 12 / 25 / 50 | 960 / 1575 / 2435 | 990 / 1625 / 2515 |
| Compleet 12 / 25 / 50 | 1050 / 1800 / 2700 | 1025 / 1700 / 2600 |
| extra instrument 12 / 25 / 50 | 100 / 150 / 200 | 100 / 150 / 200 |
| extra module 12 / 25 / 50 | 200 / 300 / 400 | 200 / 300 / 400 |
| Skills Match 12 / 25 / 50 | 300 / 450 / 600 | 200 / 300 / 400 |
| **IP Vijf** Enkel / Basis / Compleet | 185 / 285 / 430 | 190 / 295 / 445 |
| **IPI** per cliënt, +0 … +9 opties | 43, 48, 53, 58, 63, 68, 73, 78, 83, 85 | 44, 49, 54, 59, 65, 70, 75, 80, 85, 86 |
| **IP Onderwijs, bestaande klant** Basis / Groot / Compleet | 540 / 1950 / 2150 | 560 / 2000 / 2000 |
| extra instrument / module / Skills Match | 165 / 300 / 450 | 170 / 300 / 250 |
| extra professional / extra beroepenset | 150 / 300 | 150 / 300 |
| **IP Onderwijs, nieuwe klant** (vanaf april 2026) Basis / Compleet | 600 / 2150 | — |
| extra instrument / module / Skills Match | 175 / 300 / 450 | — |
| extra professional / extra beroepenset | 150 / 300 | — |
| **IP MEE** Basis / Groot / Compleet | 540 / 1950 / 2150 | 560 / 2000 / 2000 |
| extra instrument / module / Skills Match | 165 / 300 / 450 | 170 / 300 / 250 |
| extra professional | 150 | 150 |
| **Quest** startbedrag (0–50) / per leerling (vanaf 50) | 400 / 8 | — |
| **Skills Match** Bundel 100 / Mini 20 | 1500 / 500 | — |
| Combi Bundel 100 / Combi Mini 20 | 3000 / 1000 | — |
| extra instrument / module (bij Combi) | 165 / 300 | — |
| **Study** index op basisstaffel | 1,03 | — |
| **Training** op locatie + per km / bij Icares per persoon | 560 + 0,50 / 195 | 575 + 0,75 / 200 |
