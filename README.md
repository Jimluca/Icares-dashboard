# Icares Dashboard

Intern Windows-programma van Icares: **Documenten** en **Wie is wie** uit Microsoft 365, **Highrise** (de klantgegevens uit het oude CRM), en de overdracht van Robert: een versleutelde wachtwoordkluis (met 2FA-codes) en zijn scripts. Inloggen gaat met een wachtwoord, met twee rollen: **super admin** en **admin**.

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

## Highrise

Het menu **Highrise** werkt zoals Highrise zelf: links een menu met **Laatste activiteit**, **Contacten**, **Taken** en **Mailbox**, en daaronder **Recent bekeken**. Rechts staat wat je kiest. Een organisatie toont bovenaan een vak voor een nieuwe notitie, daaronder de tabbladen *Activiteit* (de notities, e-mails en taken van de organisatie en haar personen, nieuwste eerst) en *personen*, en rechts de taken, contactgegevens, achtergrond en overige velden. Alleen zichtbaar met het recht "Highrise (klantgegevens)" (de super admin ziet het altijd).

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

### Mailbox

Onder **Highrise → Mailbox** koppelt iedereen zijn eigen mailbox(en), bijvoorbeeld `jim@icares.nl` en `support@icares.nl`. Outlook op het web opent **in** het dashboard (een `<webview>`, geen apart venster), elke mailbox in een eigen tabblad met een eigen, blijvende login. Inloggen gebeurt op de inlogpagina van Microsoft: het dashboard ziet en bewaart geen wachtwoorden. *Ontkoppelen* logt die mailbox op deze pc uit.

- Beveiliging (`src/main/mailbox.ts`): de webview krijgt geen Node en geen preload van het dashboard, en draait in een sandbox. Alleen een `persist:mailbox-…`-sessie met `https://outlook.office.com/` wordt toegelaten. Pagina's buiten Outlook en het inloggen van Microsoft openen in de gewone browser.
- Welke mailboxen iemand gekoppeld heeft, staat per gebruiker in `%LOCALAPPDATA%\IcaresDashboard\mailboxen.json` (alleen de adressen).

### Bcc naar Highrise (eenmalig, Exchange-beheerder)

Elke verstuurde mail moet in bcc naar de Highrise-dropbox `dropbox@11462562.icares.highrisehq.com`. Dat regelt een **transportregel in Exchange**, niet het dashboard. Zo gaat ook mail vanaf telefoon, Outlook op het bureaublad en Outlook op het web mee, en kan niemand het vergeten.

1. Open het [Exchange-beheercentrum](https://admin.exchange.microsoft.com) → **Mail flow** → **Rules** → **Add a rule** → **Create a new rule**.
2. Naam: `Bcc naar Highrise`.
3. *Apply this rule if*: **The sender** → **is this person** → `jim@icares.nl` en `support@icares.nl`.
4. *Do the following*: **Add recipients** → **to the Bcc box** → `dropbox@11462562.icares.highrisehq.com`.
5. *Except if* (aanrader): **The recipient** → **is this person** → `dropbox@11462562.icares.highrisehq.com`, zodat er geen dubbele komt als iemand hem zelf al in bcc zet.
6. Opslaan en de regel **inschakelen**. Het kan tot een half uur duren voor hij werkt.

Highrise neemt dropbox-mail alleen aan van een afzender die als gebruiker (of extra e-mailadres van een gebruiker) in Highrise bekend is. Voeg `support@icares.nl` daar dus toe als extra adres, anders komt mail van support@ niet aan.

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
