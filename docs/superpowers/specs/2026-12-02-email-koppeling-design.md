# E-mail koppelen (Combell) — ontwerp

Datum: 2026-12-02 · Branch: `feature/email-koppeling` (vanaf `feature/offertes-licenties` @ 7aa56bb)

## Doel

Vanuit het dashboard een gewone mail opstellen en versturen via de Combell-mailbox van de medewerker (of een gedeeld
adres zoals info@), met:

1. **Offerte/licentie mailen**: na het maken een knop *Mailen naar klant*; adres, t.a.v., onderwerp, tekst en de PDF
   (of het Word-bestand als er geen PDF is) staan al klaar.
2. **Mail aan de klant**: knopje *Mailen* naast het e-mailveld van de klant.
3. **Nieuwe mail**: menu-item dat een leeg mailvenster opent, vanaf elke pagina.
4. *(Later)* **Organisaties**: dezelfde knop op de pagina Organisaties zodra die branch is samengevoegd.

De gebruiker controleert de mail in het venster en drukt zelf op *Versturen* ("zoals een normale mail").

## Wat je ziet

Eén mailvenster (pop-up) dat overal hetzelfde is:

- **Van**: keuzelijst met de Combell-mailboxen uit de kluis waar deze gebruiker bij kan. Laatst gekozen blijft staan
  (per dashboardgebruiker, op deze pc).
- **Aan**, **Cc**, **Bcc** (Cc/Bcc pas zichtbaar na een klik). Meerdere adressen gescheiden door komma of puntkomma.
- **Onderwerp** en een gewoon **tekstvak**.
- **Handtekening** per mailbox (per gebruiker, op deze pc). Wordt onder de tekst gezet bij het openen en bij het
  wisselen van mailbox; daarna gewoon bewerkbaar in de tekst. Zonder ingestelde handtekening:
  "Met vriendelijke groet,\n\n<naam>".
- **Bijlagen**: lijst met vinkjes + *Bestand toevoegen…* (bestandskiezer van Windows).
- **Versturen** / **Annuleren**. Daarna: "Verstuurd naar … · kopie staat in Verzonden" (of een waarschuwing als de kopie
  niet lukte).

## Achter de schermen

- **Mailbox in de kluis**: een vermelding met "Combell" of "mailprotect" in de titel of een URL, een e-mailadres als
  gebruikersnaam en een wachtwoord. Gedeelde adressen in een groep voor iedereen, het eigen adres in een eigen groep
  (de super admin kan altijd bij alle groepen). Alleen de super admin kan kluisvermeldingen toevoegen; hij of de
  medewerker zelf typt het wachtwoord in, nooit in code of repo.
- **Versturen**: SMTP `smtp-auth.mailprotect.be:465` (TLS), dezelfde server als de IPI-facturen.
- **Kopie in Verzonden**: hetzelfde bericht (met Bcc-kop) via IMAP `imap.mailprotect.be:993` in de map met
  special-use `\Sent`, anders een map met een bekende naam (Sent, Sent Items, Verzonden, Verzonden items, ook onder
  `INBOX.`). Mislukt dit, dan is de mail wél verstuurd en meldt het venster dat de kopie ontbreekt.
- **Wachtwoorden** blijven in het hoofdproces; het scherm ziet alleen id, adres en titel van de mailboxen.
- **Bijlagen**: alleen bestanden uit de sales-map (alleen met het recht Offertes & licenties) of bestanden die in deze
  sessie via *Bestand toevoegen…* zijn gekozen. Samen maximaal 20 MB.
- **Rechten**: iedereen die ingelogd is en een mailbox in de kluis kan zien. Geen nieuw recht.
- **Logboek**: auditregel "mail verstuurd" met van, aan, onderwerp en bijlagenamen (niet de tekst).
- **Testmodus**: met `ICARES_USERDATA` én `ICARES_MAIL_MAP` gezet schrijft het dashboard elke mail als `.eml` in die
  map in plaats van te versturen (voor de e2e-test).

## Onderdelen

| Bestand | Doel |
| --- | --- |
| `src/shared/mail.ts` | Typen (`Mailbox`, `MailConcept`, `MailUitkomst`, …), adressen splitsen/controleren, standaardtekst voor offerte/licentie, standaardhandtekening. |
| `src/main/mail/combell.ts` | Mailboxen herkennen in de kluis, bericht opbouwen (nodemailer MailComposer), versturen (SMTP) en kopie in Verzonden (imapflow). Transport en IMAP zijn in te pluggen voor tests. |
| `src/main/mail/voorkeuren.ts` | Laatst gekozen mailbox en handtekeningen per gebruiker, in `mail.json` naast `settings.json`. |
| `src/main/index.ts` | IPC: `mailboxen`, `mailHandtekening`, `mailBijlageKiezen`, `mailVersturen`. |
| `src/renderer/src/mail.tsx` | `MailProvider`/`useMail()` en het `MailVenster`. |
| `KlantEnDocument.tsx`, `App.tsx` | Knoppen *Mailen naar klant*, *Mailen*, menu-item *Nieuwe mail*. |

## Tests

- Unit (`tests/mail.test.ts`): mailbox-herkenning, adressen, standaardtekst, opbouw + versturen met een nep-transport
  (Bcc niet in de verstuurde kop, wel in de kopie), keuze van de Verzonden-map, bijlagecontrole, voorkeuren.
- E2E (`tests/e2e-mail.mjs`, `npm run e2e:mail`): testkluis met een Combell-mailbox, offerte maken → *Mailen naar klant*
  → venster ingevuld → *Versturen* → `.eml` in de testmap met juiste ontvanger, onderwerp en bijlage; *Nieuwe mail* uit
  het menu.
