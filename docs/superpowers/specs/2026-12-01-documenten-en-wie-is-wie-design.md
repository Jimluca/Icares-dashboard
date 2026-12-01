# Icares Dashboard: Documenten en Wie is wie — ontwerp

Datum: 2026-12-01

## Doel

Medewerkers vinden vanuit het Icares Dashboard direct de bestanden waar het hele bedrijf mee werkt, en zien wie
hun collega's zijn. Bron is Microsoft 365: de SharePoint-sites **Company**, **MT** en **Personeel** van tenant
"Icares B.V." (lokaal gesynchroniseerd als `%USERPROFILE%\Icares B.V\Company - Documenten`, `MT - Documents` en
`Personeel - Documents`). **Directie** doet standaard niet mee en kan later via Instellingen worden toegevoegd.

## Wat medewerkers zien

Twee nieuwe onderdelen in de zijbalk, bovenaan: **Documenten** en **Wie is wie**. Ze zijn zichtbaar voor iedereen
die kan inloggen; wát iemand ziet, bepaalt Microsoft 365 (de rechten in SharePoint en Entra). Er komen geen extra
rechten in de kluis.

### Koppelen

- Zolang er geen koppeling is, tonen beide pagina's een kaart met de knop **"Koppelen met Microsoft 365"**.
- De knop opent de standaardbrowser; de medewerker logt in met het werkaccount en keert terug naar het dashboard.
- Onderin de zijbalk staat daarna "Gekoppeld met Microsoft 365" met het account, en een knop **Ontkoppelen**.

### Documenten

- **Zoekbalk** bovenaan: zoekt in naam én inhoud van de bestanden in de drie bibliotheken.
  - Filters: bibliotheek (Alles, Company, MT, Personeel) en type (Word, Excel, PowerPoint, PDF).
  - Zoeken start 300 ms na het laatste toetsaanslag; alleen het antwoord op de laatste zoekopdracht wordt getoond.
- **Zoekresultaat** per bestand: type-icoon, naam, een tekstfragment met het zoekwoord gemarkeerd, plek
  ("MT › Notulen"), laatst gewijzigd (datum en persoon). Acties: **Openen**, **Map openen**, **Vastpinnen** (ster).
- **Zonder zoekopdracht**:
  - Vastgepinde bestanden bovenaan (alleen als er zijn).
  - Een tegel per bibliotheek waar de medewerker toegang toe heeft. Een tegel opent de map; daarin blader je door
    mappen met een kruimelpad, gesorteerd op naam (mappen eerst), met dezelfde acties per bestand.
  - **Mijn recente bestanden**: bestanden die de medewerker laatst opende of bewerkte, beperkt tot de drie
    bibliotheken (maximaal 10).
  - **Pas gewijzigd in de mappen**: de laatst gewijzigde bestanden in de drie bibliotheken (maximaal 10).
- **Openen**: bestaat het bestand gesynchroniseerd op de pc, dan opent het in de standaardapp (Word, Excel…);
  anders opent het in de browser. **Map openen** werkt hetzelfde voor de bovenliggende map.

### Wie is wie

- Raster met alle actieve medewerkers uit Microsoft 365 (`accountEnabled eq true`, `userType eq 'Member'`, met een
  e-mailadres; gedeelde postvakken en vergaderruimtes vallen daardoor weg): foto (of initialen), naam, functie,
  afdeling.
- Zoekveld bovenaan (filtert op naam, functie en afdeling, in het scherm).
- Per persoon: **Mailen** (`mailto:`), **Bellen** (`tel:`, alleen als er een nummer is) en **Teams-chat**
  (`https://teams.microsoft.com/l/chat/0/0?users=<e-mail>`).

## Techniek

### Hoofdproces: `src/main/m365/`

- `auth.ts`
  - `@azure/msal-node` als *public client* (geen geheim), interactief inloggen via de systeembrowser met een
    loopback-adres (`http://localhost`) en PKCE.
  - Scopes: `User.Read`, `Files.Read.All`, `Sites.Read.All`, `User.Read.All`, `offline_access`. (`User.ReadBasic.All`
    geeft geen functie, afdeling en telefoon; daarom `User.Read.All`.)
  - Tokencache versleuteld met Electron `safeStorage` in `%APPDATA%\IcaresDashboard\m365-cache.bin`.
  - Tokens worden stil ververst; lukt dat niet, dan is de status "opnieuw koppelen nodig".
- `graph.ts`: dunne `fetch`-laag naar Microsoft Graph (`https://graph.microsoft.com/v1.0`, te overschrijven met
  `ICARES_GRAPH_URL` voor tests). Voegt het token toe, vertaalt fouten naar Nederlandse meldingen en wacht bij 429/503
  de `Retry-After`-tijd af (maximaal 3 pogingen).
- `libraries.ts`: zoekt bij de eerste koppeling de sites Company, MT en Personeel op (`/sites?search=`) en hun
  documentenbibliotheek (`/sites/{id}/drive`). Bewaart per bibliotheek: naam, site-URL, drive-id en de lokale
  mapnaam. Sites zonder toegang vallen weg.
- `documents.ts`
  - Zoeken: `POST /search/query` met `entityTypes: ["driveItem"]`, de zoektekst plus `path:"<site-URL>"`-beperkingen
    per bibliotheek en `filetype:`-filters.
  - Bladeren: `/drives/{driveId}/items/{itemId}/children` (root: `/drives/{driveId}/root/children`).
  - Mijn recente bestanden: `/me/insights/used`, gefilterd op de drie site-URL's.
  - Pas gewijzigd: één zoekopdracht over de drie bibliotheken met `sortProperties` op `lastModifiedDateTime`
    (aflopend), alleen bestanden, top 10.
  - Lokaal pad: `%USERPROFILE%\Icares B.V\<lokale mapnaam>\<pad binnen de bibliotheek>`; openen met
    `shell.openPath` als het bestaat, anders `shell.openExternal(webUrl)`.
- `people.ts`: `/users?$select=id,displayName,jobTitle,department,mail,businessPhones,mobilePhone` met
  `accountEnabled eq true and userType eq 'Member'`, alle pagina's, alleen gebruikers met `mail`. Foto's via `/users/{id}/photos/96x96/$value`, gecachet in
  `%LOCALAPPDATA%\IcaresDashboard\foto's` (7 dagen geldig); geen foto = initialen.

### Instellingen

`Settings` krijgt een blok `m365`:

- `clientId` en `tenantId` (geen geheimen; in te vullen na de Entra-instelling),
- `libraries`: de gevonden bibliotheken (aan te passen, bijvoorbeeld Directie toevoegen),
- `pinned`: vastgepinde bestanden per Microsoft-account (`driveId`, `itemId`, naam, plek).

De pagina **Deze pc** (waar de instellingen nu ook staan) krijgt een blok **Microsoft 365** met de koppelstatus, de twee ID's en de bibliotheken.

### Contract en schermen

- Nieuwe methodes in `src/shared/ipc.ts` en de lijst in `src/preload/index.ts`: `m365Status`, `m365Configure`,
  `m365Connect`, `m365Disconnect`, `m365Libraries`, `m365AddLibrary`, `m365RemoveLibrary`, `docsLibraries`,
  `docsSearch`, `docsList`, `docsRecent`, `docsChanged`, `docsPinned`, `docsPin`, `docsUnpin`, `docsOpen`,
  `docsOpenFolder`, `colleaguesList`, `colleaguePhoto`, `colleagueContact`. ("colleague" i.p.v. "people":
  `people*` bestaat al voor het verwijderen van platformgebruikers.) Het kruimelpad bij bladeren houdt het scherm bij.
- Alle handlers vragen eerst `need()` (ingelogd in het dashboard). Tokens verlaten het hoofdproces nooit.
- Nieuwe schermen `src/renderer/src/Documenten.tsx` en `src/renderer/src/WieIsWie.tsx`, in de bestaande stijl
  (`styles.css`, `ui.tsx`).

### Eenmalig in Microsoft Entra (door de beheerder)

1. App-registratie "Icares Dashboard", accounttype "alleen deze organisatie".
2. Platform "Mobiele en desktoptoepassingen", omleidings-URI `http://localhost`; "Openbare clientstromen" aan.
3. Gedelegeerde Graph-machtigingen: `User.Read`, `Files.Read.All`, `Sites.Read.All`, `User.Read.All`,
   `offline_access`.
4. "Beheerderstoestemming verlenen voor Icares B.V.".
5. Client-ID en tenant-ID invullen in het dashboard (pagina Deze pc, blok Microsoft 365).

Het stappenplan komt in de README. Alle rechten zijn leesrechten.

## Foutafhandeling

| Situatie | Wat de medewerker ziet |
|---|---|
| Niet gekoppeld | Kaart met "Koppelen met Microsoft 365" |
| Koppeling verlopen/ingetrokken, stil verversen mislukt | "Koppel opnieuw" |
| Geen internet / Microsoft onbereikbaar | "Geen verbinding met Microsoft 365" + Opnieuw proberen; lokaal staande vastgepinde bestanden blijven te openen |
| 429/503 van Microsoft | Automatisch opnieuw na `Retry-After` (max. 3×), daarna een melding |
| Geen toegang tot een bibliotheek | Bibliotheek verschijnt niet |
| Bestand niet lokaal gesynchroniseerd | Opent in de browser |
| Client-ID/tenant-ID ontbreken | Uitleg met verwijzing naar het stappenplan |

## Testen

- **Unittests (vitest)**: lokaal pad uit een Graph-item; opbouw van de zoekopdracht (bibliotheken, filters);
  omzetten van Graph-antwoorden naar schermgegevens (met vaste voorbeeldantwoorden); versleuteld opslaan van de
  tokencache (met een nep-`safeStorage`); opnieuw proberen na 429.
- **End-to-end**: een nep-Graph-server (lokale HTTP-server met vaste antwoorden) via `ICARES_GRAPH_URL`, en een
  testmodus die het interactieve inloggen overslaat. Controleert koppelstatus, zoeken, bladeren, recent, pas
  gewijzigd, vastpinnen, openen (lokaal en browser) en Wie is wie.
- **Met de beheerder**: na de Entra-instelling één keer echt koppelen en de drie bibliotheken controleren.

## Buiten scope

Bestanden wijzigen, uploaden of verwijderen; Directie standaard tonen; meldingen/mededelingen; Teams-tabblad;
gebruik buiten het dashboard (website/telefoon).
