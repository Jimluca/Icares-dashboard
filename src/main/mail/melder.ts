// Kijkt zolang het dashboard ontgrendeld is elke minuut of er nieuwe mail is in de gedeelde mailbox (support@),
// en meldt dat (Windows-melding, melding in het dashboard, teller bij Mail). Na vergrendelen stopt het; bij het
// volgende inloggen meldt het wat er intussen binnenkwam (de laatst geziene mail wordt per gebruiker bewaard).
import type { MailKop } from '../../shared/mail'
import type { MailboxLogin } from './combell'
import { kopVan, metInbox, type ImapKlant } from './inbox'

/** Wat één controle oplevert. */
export interface Controle {
  uidValidity: string
  /** UID die de volgende nieuwe mail krijgt */
  uidNext: number
  ongelezen: number
  /** Mails met UID ≥ `vanaf` (leeg als vanaf null is) */
  nieuw: MailKop[]
}

/** Tot waar een gebruiker de mailbox al gezien heeft. */
export interface Gezien {
  uidValidity: string
  uid: number
}

export interface Melding {
  mailboxId: string
  adres: string
  ongelezen: number
  /** Nieuwe, nog ongelezen mails sinds de vorige controle (of sinds het vorige inloggen) */
  nieuw: MailKop[]
}

/** Eén controle via IMAP: alleen lezen, niets markeren. */
export async function controleer(box: MailboxLogin, vanaf: number | null, maak?: (b: MailboxLogin) => ImapKlant): Promise<Controle> {
  return metInbox(
    box,
    true,
    async (c) => {
      const mb = c.mailbox || null
      const uidValidity = String(mb?.uidValidity ?? '')
      const uidNext = Number(mb?.uidNext ?? 0)
      const nieuw: MailKop[] = []
      if (vanaf !== null && uidNext > vanaf) {
        for await (const m of c.fetch(`${vanaf}:*`, { uid: true, envelope: true, flags: true, bodyStructure: true, internalDate: true }, { uid: true })) {
          if (m.uid >= vanaf) nieuw.push(kopVan(m))
        }
      }
      const ongezien = await c.search({ seen: false }, { uid: true })
      return { uidValidity, uidNext, ongelezen: Array.isArray(ongezien) ? ongezien.length : 0, nieuw: nieuw.sort((a, b) => a.uid - b.uid) }
    },
    maak
  )
}

export interface MelderOpties {
  /** De mailboxen om in de gaten te houden (leeg = niets doen) */
  boxen: () => MailboxLogin[]
  gezien: { lees(adres: string): Gezien | undefined; bewaar(adres: string, g: Gezien): void }
  melden: (m: Melding) => void
  controleer?: (box: MailboxLogin, vanaf: number | null) => Promise<Controle>
  intervalMs?: number
  /** Fouten (geen internet e.d.): niet storen, alleen doorgeven voor een logregel */
  fout?: (e: unknown, box: MailboxLogin) => void
}

export class Melder {
  private timer: NodeJS.Timeout | null = null
  private bezig = false
  private gestopt = false

  constructor(private readonly o: MelderOpties) {}

  /** Eerste ronde na `eersteNaMs` (het scherm moet eerst klaar zijn om de teller te ontvangen), daarna elke `intervalMs`. */
  start(eersteNaMs = 1500): void {
    this.gestopt = false
    this.eerste = setTimeout(() => void this.ronde(), eersteNaMs)
    this.timer = setInterval(() => void this.ronde(), this.o.intervalMs ?? 60_000)
  }

  stop(): void {
    this.gestopt = true
    if (this.eerste) clearTimeout(this.eerste)
    if (this.timer) clearInterval(this.timer)
    this.eerste = null
    this.timer = null
  }

  private eerste: NodeJS.Timeout | null = null

  /** Eén ronde langs alle mailboxen. Overslaan als de vorige nog loopt. */
  async ronde(): Promise<void> {
    if (this.bezig || this.gestopt) return
    this.bezig = true
    try {
      for (const box of this.o.boxen()) {
        try {
          const g = this.o.gezien.lees(box.adres)
          const r = await (this.o.controleer ?? controleer)(box, g ? g.uid + 1 : null)
          if (this.gestopt) return // intussen vergrendeld: niets meer melden
          const zelfde = !!g && g.uidValidity === r.uidValidity
          const nieuw = zelfde ? r.nieuw.filter((m) => m.uid > g!.uid && !m.gelezen) : []
          const hoogste = Math.max(r.uidNext - 1, ...r.nieuw.map((m) => m.uid), zelfde ? g!.uid : 0)
          if (!g || !zelfde || hoogste !== g.uid) this.o.gezien.bewaar(box.adres, { uidValidity: r.uidValidity, uid: hoogste })
          this.o.melden({ mailboxId: box.id, adres: box.adres, ongelezen: r.ongelezen, nieuw })
        } catch (e) {
          this.o.fout?.(e, box)
        }
      }
    } finally {
      this.bezig = false
    }
  }
}

/** Tekst voor de Windows-melding. */
export function meldingTekst(m: Melding): { titel: string; tekst: string } {
  if (m.nieuw.length === 1) {
    const x = m.nieuw[0]
    return { titel: `Nieuwe mail op ${m.adres}`, tekst: `${x.van || x.vanAdres}\n${x.onderwerp}` }
  }
  const laatste = m.nieuw[m.nieuw.length - 1]
  return { titel: `${m.nieuw.length} nieuwe mails op ${m.adres}`, tekst: `Laatste: ${laatste.van || laatste.vanAdres} – ${laatste.onderwerp}` }
}
