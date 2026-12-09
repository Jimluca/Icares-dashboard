# Icares Dashboard

Intern Windows-programma van Icares: **Documenten** en **Wie is wie** uit Microsoft 365, **CRM Icares** (klanten, contacten, taken en verstuurde mails, met de gegevens uit Highrise), **Mails** via Combell, en de overdracht van Robert: een versleutelde wachtwoordkluis (met 2FA-codes) en zijn scripts. Inloggen gaat met een wachtwoord, met twee rollen: **super admin** en **admin**.

> Status: lokale ontwikkelversie. Er is nog geen installer, en er is nog geen update-bestand om de kluis naar collega's te sturen.

## Starten

Dubbelklik op `Dashboard starten.cmd`, of:

```powershell
npm run start
```

De tijdelijke inlogwachtwoorden staan in `dev-credentials.local.txt`. Die worden niet gedeeld en staan in `.gitignore`.

## Waar staat wat

| | Plek |
|---|---|
| Kluis (versleuteld) | `%APPDATA%\IcaresDashboard\vault.json`, met de vorige versie als `vault.json.bak` |
| Instellingen per pc | `%APPDATA%\IcaresDashboard\settings.json` (ook de Microsoft 365-ID's, bibliotheken en favorieten) |
| Microsoft 365-koppeling (versleuteld met Windows) | `%APPDATA%\IcaresDashboard\m365-cache.bin` |
| Highrise-gegevens (versleuteld, alleen deze Windows-gebruiker) | `%LOCALAPPDATA%\IcaresDashboard\highrise` |
| Foto's van collega's (7 dagen) | `%LOCALAPPDATA%\IcaresDashboard\fotos` |
| Scripts | SharePoint `MT - Documents\Scripts`, standaard `%USERPROFILE%\Icares B.V\MT - Documents\Scripts` |
| Python-omgeving linkchecker | `%LOCALAPPDATA%\IcaresDashboard\venvs\linkchecker`, per pc en niet in SharePoint |

## Ontwerp in het kort

- **Kluis** (`src/main/vault`)
  - Elke wachtwoordgroep heeft een eigen AES-256-GCM-sleutel.
  - Elke gebruiker heeft een X25519-sleutelpaar. De privésleutel is versleuteld met het wachtwoord (scrypt).
  - De super admin "verzegelt" groepssleutels voor een admin. Een admin zonder sleutel van een groep kan die groep dus echt niet openen, ook niet door met bestanden te knutselen.
- **Rechten**
  - Per groep en per script.
  - Het hoofdproces controleert elke aanvraag, dus de schermen alleen verbergen is niet genoeg om iets te openen.
- **Veiligheid tijdens gebruik**
  - Na 10 minuten zonder activiteit vergrendelt het programma automatisch.
  - Het klembord wordt 30 seconden na kopiëren gewist.
  - Na herhaalde foute pogingen moet je even wachten voordat je opnieuw kunt inloggen.
- **Scripts** (`src/shared/scripts.ts`)
  - Er is een catalogus met per script de stappen uit de overdracht.
  - **Start** opent een terminalvenster in de scriptmap.
  - Het dashboard kan een database-tunnel openen met Windows-ssh, als vervanging van Babun.
  - De pagina "Deze pc" controleert wat er geïnstalleerd is en installeert ontbrekende onderdelen.

## Homescreen

Na het inloggen opent **Home**: *Welkom, <voornaam>* met drie blokken (`src/renderer/src/Home.tsx`).

- **Mijn taken**: de open taken die in CRM Icares aan jou gegeven zijn, ook die je zelf maakte. Je naam in de takenlijst (Jim, Hans, Karin, Jordy of Enzo) komt uit je naam in het dashboard (ook "Jim-Luca"); lukt dat niet, dan vraagt Home één keer wie je bent (`home.json`). Het getal bij **Home** in het menu telt je open taken en blijft tot je zelf op **Klaar** klikt (een herhalende taak telt pas weer als hij aan de beurt is). Een taak van iemand anders krijgt de markering *nieuw*. Bij elke nieuwe taak voor jou komt er een melding van Windows en in het dashboard; klikken opent Home.
- **Support-mail**: elke nieuwe mail op support@ (vanaf het moment dat iemand met CRM Icares ingelogd is en support@ in de kluis staat) wordt een taak, nog niet verdeeld. Kies voor wie hij is, klik **Ik pak hem op**, open de mail of klik **Klaar**. In de mail zelf (Mails → Support of Facturen) staat **Toewijzen aan**: dat maakt de taak (als die er nog niet was) en geeft hem aan iemand; in de inbox staat per mail hoe ver hij is (*Taak: Karin*, *Klaar*). Eén taak per mail, ook als meer pc's hem tegelijk zien.
- **Mijn to-do**: je eigen lijstje per dag (‹ › of een datum; toevoegen met Enter). Klik op een punt om hem door te strepen, nog eens klikken zet hem terug. Bij vandaag staat ook wat er van eerdere dagen nog open is. Alleen jij ziet het; het staat in dezelfde SharePoint-map, dus het is er op elke pc.

Het homescreen kijkt elke 20 seconden of er iets nieuws is; dat telt niet als activiteit (de automatische vergrendeling na 10 minuten blijft werken).

## Documenten en Wie is wie (Microsoft 365)

- **Documenten** zoekt in naam én inhoud van de bestanden in de SharePoint-sites **Company**, **MT** en **Personeel**, laat de mappen zien, en toont *Mijn recente bestanden*, *Pas gewijzigd in de mappen* en de map **Favorieten** (documenten met een ster). Zoeken werkt al tijdens het typen: het laatste woord telt ook als begin van een woord ("offe" vindt "offerte"); resultaten die alleen in de tekst staan krijgen het label *in de tekst*. Staat een bestand gesynchroniseerd op de pc (`%USERPROFILE%\Icares B.V\…`), dan opent het in Word/Excel; anders in de browser.
- **Wie is wie** toont alle collega's uit Microsoft 365 met functie, afdeling en foto, met mailen, bellen en Teams-chat.
- Iedereen ziet alleen wat hij of zij in SharePoint ook mag zien. Het dashboard heeft alleen **leesrechten**.
- Elke medewerker koppelt één keer met zijn werkaccount (knop op de pagina); dat gebeurt in de eigen browser, het dashboard ziet het Microsoft-wachtwoord nooit.
- Extra sites (bijv. Directie) voeg je toe bij **Deze pc → Microsoft 365**.

### Eenmalig instellen in Microsoft Entra (beheerder)

Dit is gedaan: de ID's van de registratie staan als standaard in `src/shared/m365.ts` (`ICARES_M365`), dus medewerkers hoeven alleen op **Koppelen** te klikken. Het stappenplan hieronder is voor als de registratie ooit opnieuw moet.

1. **entra.microsoft.com → Applicaties → App-registraties → Nieuwe registratie**
   - Naam: `Icares Dashboard`
   - Ondersteunde accounttypen: *Alleen accounts in deze organisatiemap (Icares B.V.)*
   - Omleidings-URI: *Openbare client/systeemeigen (mobiel en desktop)* → `http://localhost`
2. Noteer op **Overzicht** de *Toepassings-id (client)* en de *Map-id (tenant)*.
3. **Verificatie** → *Openbare clientstromen toestaan* → **Ja**.
4. **API-machtigingen → Een machtiging toevoegen → Microsoft Graph → Gedelegeerde machtigingen**: `Files.Read.All`, `Sites.Read.All`, `User.Read.All`, `offline_access` (`User.Read` staat er al).
5. **Beheerderstoestemming verlenen voor Icares B.V.**
6. Zet de twee ID's in `ICARES_M365` in `src/shared/m365.ts` (of vul ze per pc in bij **Deze pc → Microsoft 365**). Er is geen clientgeheim nodig.

## CRM Icares (met de gegevens uit Highrise)

Het menu **CRM Icares** werkt zoals Highrise: links een menu met **Laatste activiteit**, **Contacten** en **Taken**, en daaronder **Recent bekeken**. Rechts staat wat je kiest. Een organisatie toont bovenaan een vak voor een nieuwe notitie, daaronder de tabbladen *Activiteit* (de notities, e-mails en taken van de organisatie en haar personen, nieuwste eerst) en *personen*, en rechts de taken, contactgegevens, achtergrond en overige velden. Alleen zichtbaar met het recht "Highrise (klantgegevens)" (de super admin ziet het altijd).

- **Laatste activiteit**: de nieuwste notities en e-mails van iedereen (tot 500 uit de export, plus de notities uit het dashboard).
- **Contacten**: alle organisaties en personen, met zoekbalk, filters op soort en tag, en "ook zoeken in notities".
- **Recent bekeken**: wat je het laatst geopend hebt staat bovenaan (hooguit 10). Per gebruiker, op deze pc (`%LOCALAPPDATA%\IcaresDashboard\highrise-recent.json`). Een beginlijst kan in dat bestand onder `start`.
- **Notities** maak je op de pagina van een organisatie of persoon (Ctrl+Enter voegt toe). Alleen je eigen notities kun je verwijderen.
- **Taken** gaan altijd over een organisatie (en eventueel een persoon) en zijn voor Jim, Hans, Karin, Jordy of Enzo, met een datum als dat nodig is. Afvinken, iemand anders toewijzen en verwijderen kan in *Taken* en op de pagina van de organisatie. *Taken* toont standaard je eigen taken; "te laat" staat in het menu.
- **Gedeeld met collega's**: nieuwe notities en taken staan in de submap **Highrise - notities en taken** van dezelfde SharePoint-map, als één klein JSON-bestand per wijziging. Zo passen twee pc's nooit hetzelfde bestand aan (dan maakt OneDrive conflictkopieën). Het dashboard leest nieuwe bestanden van collega's vanzelf. Ze komen **niet** in Highrise zelf. Is de map even niet bereikbaar, dan blijft zichtbaar wat er al was; toevoegen kan dan niet.

- **Geen import nodig**: het dashboard haalt de export (`contacts.csv` met `highrise-export-….zip` ernaast) zelf uit de SharePoint-map **01 Marketing - Sales - Klanten** in de bibliotheek Personeel, via OneDrive gesynchroniseerd als `%USERPROFILE%\Icares B.V\Personeel - Documents\01 Marketing - Sales - Klanten` (of `Personeel - Documenten`; anders de "Map sales" uit *Deze pc*). Een submap daarvan mag ook. Zo werkt het op elke pc waar die map gesynchroniseerd is. Direct na het inloggen wordt de export op de achtergrond klaargezet: zo'n 15 seconden, alleen de eerste keer op een pc. Daarna opent Highrise meteen.
- **De map is de bron**: staat er een andere export in de map (andere grootte of datum), dan wordt die vanzelf klaargezet zodra iemand inlogt of het menu opent. Dezelfde export op een andere plek wordt niet opnieuw klaargezet. Is de map even niet bereikbaar, dan blijft de laatst klaargezette versie open. Een CSV zonder kolom "Highrise ID" wordt genegeerd.
- **Niet gevonden?** Dan toont de pagina waar gezocht is, met *Opnieuw zoeken*.
- **Opslag**: alleen op deze pc, versleuteld (AES-256-GCM). De sleutel is met Windows versleuteld, dus alleen dezelfde Windows-gebruiker kan de gegevens openen; voor een andere gebruiker wordt alles opnieuw klaargezet. Niets gaat naar SharePoint of git.
- **Zoeken** op naam, organisatie, e-mail, plaats of tag; met het vinkje ook in notities, taken en e-mailonderwerpen. Zonder accenten ("sanchez" vindt "Sánchez").
- De export is Ruby-YAML met eigenaardigheden (inspringgetallen vanaf de linkerkant, meerdere adressen in één CSV-cel); `src/main/highrise/parse.ts` vangt die op.

### Live bijwerken via de Highrise-API

De export is de basis; wat daarna in Highrise verandert, haalt het dashboard op via de [Highrise-API](https://github.com/basecamp/highrise-api) (`src/main/highrise/live.ts`). Zo is Highrise in het dashboard bij, ook als iemand iets direct in Highrise toevoegt.

- **Elke 5 minuten**, zolang iemand met het recht Highrise ingelogd is (en meteen na het inloggen), vraagt het dashboard wat er sinds de vorige keer veranderd is: personen en organisaties, deals, notities, e-mails, reacties en wat er verwijderd is. Highrise kan zelf geen seintje geven, dus het dashboard vraagt. *Over deze gegevens* toont wanneer het laatst gelukt is, met **Nu bijwerken**; het menu toont "Bijgewerkt 10:32".
- **Sleutel**: een vermelding **Highrise API** bij *Wachtwoorden* met in het wachtwoordveld de API-token uit Highrise (rechtsboven je naam → *My Info* → *Integrations*), in een groep waar de collega's met Highrise bij kunnen. Het adres van het account (standaard `https://icares.highrisehq.com`) mag in het URL-veld; alleen https op `highrisehq.com` wordt gebruikt.
- **Alleen lezen**: het dashboard schrijft niets in Highrise. Het ziet wat de Highrise-gebruiker van die token ziet. Notities en taken uit het dashboard blijven in de SharePoint-map (zie hierboven).
- **Opslag**: wat binnenkomt staat naast de export als `live.bin`, versleuteld met dezelfde sleutel. Een nieuwe export begint weer vanaf die export (twee dagen marge, dubbele vallen weg).
- **Vergrendeld** (na 10 minuten niets doen of met de knop): dan wordt er niet bijgewerkt; na het inloggen haalt het dashboard in wat er intussen veranderd is.
- Highrise staat 10 vragen per 10 seconden toe voor notities; het dashboard houdt daar rekening mee en wacht bij `503` zo lang als Highrise vraagt. Een inhaalslag na een oude export kan daardoor een paar minuten duren (op de achtergrond).
- Nog niet: taken uit Highrise zelf. De taken in het dashboard zijn de eigen taken (SharePoint-map).
- De API-documentatie staat (lokaal, niet in git) in `docs/highrise-api`: `git clone https://github.com/basecamp/highrise-api docs/highrise-api`.

### Contacten en organisaties

- **Toevoegen**: bij *Contacten* met **+ Persoon** of **+ Organisatie**; op een organisatie met **+ Persoon** (die hoort dan meteen bij die organisatie). Bij een persoon kies je een bestaande organisatie of typ je een nieuwe naam (*+ Nieuwe organisatie "…"*).
- **Gegevens**: naam, functie, e-mail, telefoon, mobiel, website, adres, LinkedIn, tags en achtergrond. **Bewerken** kan bij elk contact, ook bij contacten uit Highrise; andere gegevens uit Highrise (bijv. een thuisnummer) blijven staan.
- **Koppelen**: een persoon zonder organisatie heeft bovenaan *koppelen aan een organisatie*.
- **Tags** staan als stickers in de lijsten (hooguit vier, dan "+2").
- Alles staat in dezelfde SharePoint-map als de notities en taken (één bestand per wijziging). Nieuwe contacten krijgen een ID `crm-…`; alleen die kun je ook weer verwijderen. Wat uit Highrise komt, blijft (Highrise wordt alleen gelezen).

### Taken

- Een taak hoeft niet over een organisatie te gaan (een *eigen taak*, bijv. "facturen controleren"). Nieuwe taken staan standaard op jezelf.
- **Herhalen**: elke dag, elke werkdag, elke week, elke maand, laatste werkdag van de maand, laatste dag van de maand, elk kwartaal of elk jaar. Afvinken schuift de taak door naar de volgende keer (nooit in het verleden); de afgevinkte keer staat bij *Afgerond*. Kies je herhalen zonder datum, dan vult het dashboard de eerste keer in.
- **Aanpassen** (potloodje): omschrijving, datum, herhalen en organisatie. Is de datum vandaag of voorbij, dan zet **Morgen** hem een dag verder.

### Mails (menu)

Onder het kopje **Mails** in het menu staan Jim (jim-luca@icares.com), Hans, Karin, Jordy, Enzo, Support en Facturen. Bij nieuwe mail in een gekoppelde mailbox geeft het dashboard een melding (elke minuut gecontroleerd; de inbox ververst elke 30 seconden). Klik je op een naam met een **+**, dan koppel je die mailbox (het wachtwoord van de mailbox bij Combell; het dashboard controleert eerst of inloggen lukt en bewaart het versleuteld, alleen voor jou). Daarna opent de naam die inbox. support@ en facturen@ kan de super admin ook in de kluis zetten (gebruikersnaam = het adres); dan hoeft niemand ze zelf te koppelen.

### Verstuurde mails bij de juiste organisatie

Elke 5 minuten (samen met Highrise) kijkt het dashboard in de map **Verzonden** van de mailboxen van wie er ingelogd is, en zet nieuwe verstuurde mails bij de ontvangers (`src/main/highrise/mailarchief.ts`, `src/main/mail/verzonden.ts`):

1. op e-mailadres (persoon, anders organisatie);
2. anders op het domein: de website of het e-mailadres van een organisatie, of een collega bij die organisatie;
3. anders een nieuw contact met als naam het deel vóór de @ (bijv. **Info**) bij een nieuwe organisatie met als naam het domein (bijv. **school.nl**); bij gmail, hotmail e.d. zonder organisatie.

Alleen mails die na het koppelen in Verzonden komen (geen oude mail). Mail aan alleen Icares-adressen niet. Bijlagen tot 15 MB komen in de SharePoint-map **CRM Icares - bestanden** (per maand), zodat collega's ze kunnen openen. Mail uit Outlook komt ook mee, als Outlook de map Verzonden op de server van Combell gebruikt (IMAP). De bcc naar de Highrise-dropbox is hiervoor niet meer nodig.

### Bestanden

Het tabblad **Bestanden** van een contact (bij een organisatie ook van haar personen) toont de bijlagen van verstuurde mails (uit de SharePoint-map) en de bestanden uit Highrise. Die laatste staan niet in de export: het dashboard haalt ze per contact op via de Highrise-API (bijlagen van e-mails en notities) als je het tabblad opent. Klikken downloadt en opent het bestand; programma's en scripts (.exe, .bat, .js e.d.) worden alleen in de map getoond.

## Quest

Het kopje **Quest** in het menu heeft de pagina **Importtool**. Daar komt de Quest-importtool (opdrachten in Quest zetten) zodra de tool zelf er is (de map of code, en hoe hij opdrachten in Quest zet).

## Administratie

Het menu **Administratie** toont de bestaande administratie-app (map `Wefact automatisering`, Python/Flask op `127.0.0.1:47815`) in het dashboard en start die als hij nog niet draait. Alleen gebruikers met het recht "Administratie (WeFact)" zien het. Op een nieuwe pc biedt het dashboard `installeren.bat` aan.

## Kluis opnieuw vullen uit de overdracht

```powershell
npm run seed -- "<map Overdracht RObert>" "<scriptmap>" --force
```

## Testen

```powershell
npm test
```

```powershell
npm run e2e
```

`npm test` test de versleuteling, de rechten, 2FA en de Microsoft 365-onderdelen. `npm run e2e` start het echte programma op een kopie van de kluis en controleert inloggen, de rechten van super admin en admin, de scripts en "Deze pc".

```powershell
npm run e2e:documenten
```

```powershell
npm run e2e:highrise
```

`npm run e2e:highrise` zet een kleine nagemaakte Highrise-export (`tests/helpers/highrise-export.ts`) in een tijdelijke zoekmap (`ICARES_HIGHRISE_SEARCH`, in plaats van de SharePoint-map), laat het dashboard hem zelf vinden en klaarzetten, en klikt het menu, Recent bekeken, zoeken, organisaties, personen, notities en taken (ook van een "collega"), de mailbox (koppelen met een nep-adres, de beveiliging van de webview, ontkoppelen), opnieuw inloggen, een nieuwe export, een map die even weg is en een verplaatste export door. Met `ICARES_SETTINGS` gezet (alle e2e-tests) wordt de echte SharePoint-map nooit gelezen.

```powershell
npm run e2e:highrise-live
```

`npm run e2e:highrise-live` doet hetzelfde met een nagebootste Highrise-API op deze pc (`tests/fake-highrise.mjs`, via `ICARES_HIGHRISE_URL`, elke 4 seconden in plaats van 5 minuten) en controleert het live bijwerken: nieuwe persoon en notities, iets dat verandert terwijl een pagina open staat, verwijderen, *Nu bijwerken*, een geweigerde sleutel, vergrendelen en opnieuw opstarten. De echte Highrise wordt niet gebruikt.

```powershell
npm run e2e:crm
```

`npm run e2e:crm` klikt CRM Icares door: het menu Mails (koppelen per naam) en Quest, verstuurde mails die vanzelf bij de juiste organisatie komen (ook een nieuwe organisatie op domein; mail in testmodus via `ICARES_MAIL_MAP`), bijlagen en bestanden uit een nagebootste Highrise, contacten en organisaties aanmaken en koppelen, tags als stickers, en taken zonder organisatie, herhalen, aanpassen en verzetten.

`npm run e2e:documenten` start het echte programma met een tijdelijke testkluis en een nagebootste Microsoft Graph (`tests/fake-graph.mjs`) en klikt Documenten, Wie is wie en de koppeling door. Het raakt de echte kluis, instellingen en SharePoint niet; schermafbeeldingen komen in `test-output/`.

## Op een andere pc verder werken

1. Installeer [Node.js](https://nodejs.org) (LTS) en [Git](https://git-scm.com).
2. `git clone https://github.com/Jimluca/Icares-dashboard.git`, dan in de map `npm install`.
3. `npm run dev` start het dashboard. Zonder kluis vraagt het om een kluis te importeren (op de werk-pc: Beheer > Kluis exporteren). De kluis en `dev-credentials.local.txt` staan **niet** in git.
4. Alleen nodig voor `npm run dist` (installer met ingebouwde administratie): de map `build/python`, die niet in git staat.
   - Pak `python-3.12.10-embed-amd64.zip` (python.org) uit naar `build/python`.
   - Zet in `build/python/python312._pth` de regels `python312.zip`, `.`, `Lib\site-packages` en `import site`.
   - Met een gewone Python 3.12: `pip install --target build/python/Lib/site-packages -r build/requirements-administratie.txt`.

## Nog te doen

- Update-bestand om kluiswijzigingen naar collega's te sturen (de installer bestaat al)
- Definitieve wachtwoorden per collega aanmaken
- Prijslijsten
- Overige Perl-scripts inbouwen: EDU-dex, jaarrapportages
