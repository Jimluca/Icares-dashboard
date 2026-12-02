// Een Word-bestand passend maken en als PDF opslaan met Word zelf (onzichtbaar), zodat de PDF precies de Word-opmaak heeft.
//
// Passend maken: lange namen, adressen of bedragen mogen niet uit hun tekstvak lopen of door lijnen heen gaan.
// Word vergelijkt daarvoor elk ingevuld tekstvak met hetzelfde vak in twee referenties: het sjabloon met lege velden
// (de opmaak zoals ontworpen) en het sjabloon met de veldnamen ingevuld. Een langer geworden alinea mag niet meer
// regels krijgen dan in de ruimste van de twee; anders wordt die alinea in kleine stapjes kleiner: afwisselend een
// kleinere letter (tot 55%, letterafstand krimpt mee) en smaller gezette letters (tot 70%). Vakken die niet mogen
// afbreken (bedragen) worden even met afbreken gemeten; meegroeiende vakken mogen niet hoger worden dan in het sjabloon
// en vaste vakken mogen niet overlopen waar het lege sjabloon dat niet doet. Past het dan nog niet, dan meldt het
// script PASTNIET (en KLEIN als de tekst flink kleiner is). Daarna slaat Word het bestand op en maakt de PDF.
import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

// Let op: geen dollar-accolade in dit script, want het staat in een JavaScript-sjabloontekst.
const SCRIPT = `
$ErrorActionPreference = 'Stop'
$word = $null; $doc = $null; $ref = $null; $refN = $null
$voor = @(Get-Process WINWORD -ErrorAction SilentlyContinue | ForEach-Object { $_.Id })

function Vormen($lijst, $vormen) {
  foreach ($s in $vormen) {
    if ($s.Type -eq 6) { Vormen $lijst $s.GroupItems } else { [void]$lijst.Add($s) }
  }
}

function Regels($r) { $n = $r.ComputeStatistics(1); if ($n -lt 1) { 1 } else { $n } }

function Stuk($r) { $t = ($r.Text.Trim() -replace '\\s+', ' '); if ($t.Length -gt 70) { $t.Substring(0, 70) + '…' } else { $t } }

# Letter even groot maken; letterafstand (spatiëring) krimpt naar verhouding mee, anders blijft brede tekst breed
function Grootte($x, $g) {
  if ($x.gemengd) { $x.r.Font.Shrink() } else { $x.r.Font.Size = $g }
  if ($x.afstand -gt 0) { $x.r.Font.Spacing = [Math]::Round($x.afstand * $x.r.Characters.First.Font.Size / $x.start, 2) }
  return $true
}

# Eén stap kleiner. Volgorde: letter tot 80%, smaller zetten tot 80%, letter tot 65%, smaller tot 70%, letter tot 55%.
# Zo blijft de tekst zo lang mogelijk goed leesbaar. Onwaar als het niet verder mag.
function Krimp($x) {
  $f = $x.r.Characters.First.Font
  $s = $f.Size; $c = $f.Scaling
  if ($s -gt $x.start * 0.8 + 0.01) { return (Grootte $x ($s - 0.5)) }
  if ($c -gt 80) { $x.r.Font.Scaling = $c - 5; return $true }
  if ($s -gt $x.start * 0.65 + 0.01) { return (Grootte $x ($s - 0.5)) }
  if ($c -gt 70) { $x.r.Font.Scaling = $c - 5; return $true }
  if ($s - 0.5 -ge $x.min) { return (Grootte $x ($s - 0.5)) }
  return $false
}

# Eén stap kleiner voor alle langer geworden alinea's van een vak; onwaar als niets meer kleiner mag
function KrimpAlle($lang) {
  $kon = $false
  foreach ($x in $lang) { if (Krimp $x) { $kon = $true } }
  return $kon
}

# Hoeveel van de oorspronkelijke breedte er nog over is (letter x smaller zetten)
function Over($x) { $f = $x.r.Characters.First.Font; ($f.Size / $x.start) * ($f.Scaling / $x.schaal) }

# $vakRef: hetzelfde vak in het sjabloon met lege velden (mag het vak overlopen of hoger worden?)
# $vakNaam: hetzelfde vak met de veldnamen ingevuld, of null (hoeveel regels mag een alinea hebben? Tekst die in het
#   ontwerp over meer regels loopt, zoals een datumregel in een smalle kolom, mag dat blijven doen)
function MaakPassend($vakRef, $vakNaam, $vak) {
  try { if ($vak.TextFrame.HasText -ne -1) { return } } catch { return }
  if ($vak.TextFrame.TextRange.Text -ceq $vakRef.TextFrame.TextRange.Text) { return }
  $pa = $vakRef.TextFrame.TextRange.Paragraphs; $pb = $vak.TextFrame.TextRange.Paragraphs
  if ($pa.Count -ne $pb.Count) { return }
  $pn = $null; if ($vakNaam) { $pn = $vakNaam.TextFrame.TextRange.Paragraphs; if ($pn.Count -ne $pb.Count) { $pn = $null; $vakNaam = $null } }
  # Snelle controle (één meting per vak): een afbrekend vak met evenveel regels als de referentie, dat niet hoger
  # wordt en niet (nieuw) overloopt, is al goed. De ingevulde alinea's zijn nooit korter dan de lege, dus evenveel
  # regels in totaal betekent per alinea evenveel regels.
  $tf = $vak.TextFrame; $tfr = $vakRef.TextFrame
  # Niet afbrekend en meegroeiend (bedragen): het vak wordt gewoon breder, daar valt niets te verkleinen
  if ($tf.WordWrap -eq 0 -and $tf.AutoSize -ne 0) { return }
  if ($tf.WordWrap -ne 0 -and (Regels $tf.TextRange) -le (Regels $tfr.TextRange)) {
    if ($tf.AutoSize -ne 0) { if ($vak.Height -le $vakRef.Height + 1) { return } }
    elseif (-not $tf.Overflowing -or $tfr.Overflowing) { return }
  }
  # Alleen alinea's die langer zijn dan in de referentie (sjabloon met lege velden)
  $lang = @()
  for ($i = 1; $i -le $pb.Count; $i++) {
    $rb = $pb.Item($i).Range; $ra = $pa.Item($i).Range
    if ($rb.Text.Length -le $ra.Text.Length) { continue }
    $eerste = $rb.Characters.First.Font
    $g = $rb.Font.Size; $gemengd = -not ($g -gt 0 -and $g -lt 200); if ($gemengd) { $g = $eerste.Size }
    $sp = $rb.Font.Spacing; if (-not ($sp -gt 0 -and $sp -lt 100)) { $sp = 0 }
    $rn = $null; if ($pn) { $rn = $pn.Item($i).Range }
    $lang += [pscustomobject]@{ r = $rb; ref = $ra; naam = $rn; start = $g; schaal = $eerste.Scaling; afstand = $sp; gemengd = $gemengd; min = [Math]::Max(5, $g * 0.55) }
  }
  if ($lang.Count -eq 0) { return }
  $meegroeien = ($vak.TextFrame.AutoSize -ne 0)
  # Vaste vakken die niet afbreken (bedragen): even met afbreken meten. Meegroeiende vakken niet: daar breekt Word zelf af.
  $meetAfbreken = ($vak.TextFrame.WordWrap -eq 0) -and -not $meegroeien

  # 1. Per alinea: niet meer regels dan in het sjabloon (lege velden of veldnamen, het grootste aantal)
  if ($meetAfbreken) { $vak.TextFrame.WordWrap = -1; try { $vakRef.TextFrame.WordWrap = -1 } catch {}; if ($vakNaam) { try { $vakNaam.TextFrame.WordWrap = -1 } catch {} } }
  try {
    foreach ($x in $lang) {
      $doel = Regels $x.ref; if ($x.naam) { $doel = [Math]::Max($doel, (Regels $x.naam)) }
      $x | Add-Member -NotePropertyName doel -NotePropertyValue $doel -Force
      $n = Regels $x.r; $stap = 0
      while ($n -gt $x.doel -and $stap -lt 60) {
        if (-not (Krimp $x)) { break }
        $stap++; $n = Regels $x.r
      }
      $x | Add-Member -NotePropertyName teVeel -NotePropertyValue ($n -gt $x.doel) -Force
    }
  } finally { if ($meetAfbreken) { $vak.TextFrame.WordWrap = 0 } }

  # 2. Het vak als geheel: een meegroeiend vak niet hoger dan in het sjabloon (anders over lijnen en tabellen heen),
  #    een vast vak mag niet overlopen
  $teHoog = $false
  if ($meegroeien -and $vak.TextFrame.WordWrap -ne 0) {
    $grens = $vakRef.Height; if ($vakNaam) { $grens = [Math]::Max($grens, $vakNaam.Height) }; $grens += 1
    $stap = 0
    while ($vak.Height -gt $grens -and $stap -lt 60) { if (-not (KrimpAlle $lang)) { break }; $stap++ }
    $teHoog = ($vak.Height -gt $grens)
  } elseif (-not $meegroeien -and -not $vakRef.TextFrame.Overflowing) {
    $stap = 0
    while ($vak.TextFrame.Overflowing -and $stap -lt 60) { if (-not (KrimpAlle $lang)) { break }; $stap++ }
    $teHoog = [bool]$vak.TextFrame.Overflowing
  }
  $kleiner = $false
  foreach ($x in $lang) {
    $o = Over $x
    if ($o -lt 0.999) { $kleiner = $true }
    if ($x.teVeel -or ($teHoog -and $o -lt 0.999)) { Write-Output ("PASTNIET " + (Stuk $x.r)) }
    elseif ($o -lt 0.62) { Write-Output ("KLEIN " + (Stuk $x.r)) }
  }
  if ($kleiner) { [void]$script:aangepast.Add($vak.Name) }
}

function VindVak($d, $naam) {
  try { return $d.Shapes.Item($naam) } catch {}
  foreach ($s in $d.Shapes) { if ($s.Type -eq 6) { try { return $s.GroupItems.Item($naam) } catch {} } }
  return $null
}

# De $aantal tekstvakken met deze naam (een sjabloon kan twee vakken met dezelfde naam hebben). Opzoeken op naam is
# snel; alle vormen langslopen duurt in grote documenten een minuut. Bij een dubbele naam krijgt een gevonden vak even
# een andere naam, zodat Word het volgende vindt; daarna krijgen ze hun naam terug.
# Een vak in een groep: direct via de groep (snel); lukt dat niet, dan niets (nooit een ander vak met dezelfde naam)
function VindIn($d, $groep, $naam) {
  if ($groep) { try { return $d.Shapes.Item($groep).GroupItems.Item($naam) } catch { return $null } }
  return VindVak $d $naam
}

function VindAlle($d, $groep, $naam, $aantal) {
  $uit = New-Object System.Collections.ArrayList
  if ($aantal -le 1) { $s = VindIn $d $groep $naam; if ($s) { [void]$uit.Add($s) }; return ,$uit }
  for ($i = 0; $i -lt $aantal; $i++) {
    $s = VindIn $d $groep $naam
    if (-not $s) { break }
    [void]$uit.Add($s)
    if ($i -lt $aantal - 1) { try { $s.Name = $naam + ' ~' + $i } catch { break } }
  }
  foreach ($s in $uit) { try { $s.Name = $naam } catch {} }
  return ,$uit
}

$script:aangepast = New-Object System.Collections.ArrayList
# ICARES_VAKKEN: de langer geworden tekstvakken ("TextBox 5", "Groep 2>TextBox 16", "TextBox 11*2"), gescheiden door |;
# '*' = alle vakken nalopen; leeg = niets te doen
$namen = @(); if ($env:ICARES_VAKKEN) { $namen = @($env:ICARES_VAKKEN -split '\\|' | Where-Object { $_ }) }
try {
  $word = New-Object -ComObject Word.Application
  $word.Visible = $false
  $word.DisplayAlerts = 0
  if ($env:ICARES_REFERENTIE -and $namen.Count -gt 0) {
    $doc = $word.Documents.Open($env:ICARES_DOCX, $false, $false, $false)

    $ref = $word.Documents.Open($env:ICARES_REFERENTIE, $false, $true, $false)
    if ($env:ICARES_REFERENTIE_NAMEN) { $refN = $word.Documents.Open($env:ICARES_REFERENTIE_NAMEN, $false, $true, $false) }
    if ($namen[0] -eq '*') {
      $a = New-Object System.Collections.ArrayList; Vormen $a $ref.Shapes
      $b = New-Object System.Collections.ArrayList; Vormen $b $doc.Shapes
      if ($a.Count -eq $b.Count) {
        for ($k = 0; $k -lt $b.Count; $k++) { try { MaakPassend $a[$k] $null $b[$k] } catch {} }
      }
    } else {
      foreach ($item in ($namen | Select-Object -Unique)) {
        # "Groep 2>TextBox 16": vak in een groep; "...*2": hetzelfde pad komt twee keer voor
        $naam = $item; $aantal = 1; $groep = $null
        if ($naam -match '^(.+)\\*(\\d+)$') { $naam = $Matches[1]; $aantal = [int]$Matches[2] }
        if ($naam -match '^(.+)>(.+)$') { $groep = $Matches[1]; $naam = $Matches[2] }
        $va = VindAlle $ref $groep $naam $aantal; $vb = VindAlle $doc $groep $naam $aantal
        $vn = $null; if ($refN) { $vn = VindAlle $refN $groep $naam $aantal; if ($vn.Count -ne $vb.Count) { $vn = $null } }
        if ($va.Count -gt 0 -and $va.Count -eq $vb.Count) {
          for ($k = 0; $k -lt $vb.Count; $k++) { $n = $null; if ($vn) { $n = $vn[$k] }; try { MaakPassend $va[$k] $n $vb[$k] } catch {} }
        }
      }
    }
    $ref.Close(0); $ref = $null
    if ($refN) { $refN.Close(0); $refN = $null }
    if ($script:aangepast.Count -gt 0) { $doc.Save() }
    Write-Output ("PASSEND " + (($script:aangepast | Select-Object -Unique) -join '; '))
  } else {
    $doc = $word.Documents.Open($env:ICARES_DOCX, $false, $true, $false)
  }
  $doc.ExportAsFixedFormat($env:ICARES_PDF, 17)
} finally {
  try { if ($ref) { $ref.Close(0) } } catch {}
  try { if ($refN) { $refN.Close(0) } } catch {}
  try { if ($doc) { $doc.Close(0) } } catch {}
  try { if ($word) { $word.Quit(); [void][Runtime.InteropServices.Marshal]::ReleaseComObject($word) } } catch {}
  # Een Word dat wij startten en dat na een fout onzichtbaar bleef hangen, opruimen (nooit een Word met een venster)
  Start-Sleep -Milliseconds 500
  Get-Process WINWORD -ErrorAction SilentlyContinue | Where-Object { $voor -notcontains $_.Id -and $_.MainWindowHandle -eq 0 } | Stop-Process -Force -ErrorAction SilentlyContinue
}
# Gelukt (een echte fout breekt hierboven al af). Het opruimen kan onschuldig mislukken als Word net zelf afsluit.
exit 0
`

export function heeftWord(): Promise<boolean> {
  if (process.platform !== 'win32') return Promise.resolve(false)
  return new Promise((resolve) => execFile('reg.exe', ['query', 'HKCR\\Word.Application\\CLSID'], { windowsHide: true, timeout: 10000 }, (err) => resolve(!err)))
}

/**
 * `passend`: namen van de tekstvakken waarin de letter kleiner is gemaakt.
 * `klein`: teksten die flink verkleind zijn (minder dan 62% van de oorspronkelijke breedte);
 * `pastNiet`: teksten die ook op de kleinste letter niet passen.
 */
export type PdfUitkomst = { ok: true; pdf: string; passend?: string[]; klein?: string[]; pastNiet?: string[] } | { ok: false; reden: string }

export interface PdfOpties {
  /** Het sjabloon met lege velden (zie leegData); zonder referentie wordt er niets passend gemaakt. */
  referentie?: string
  /** Het sjabloon met de veldnamen ingevuld (zie naamData): hoeveel regels een alinea in het ontwerp mag hebben. */
  referentieNamen?: string
  /** Alleen deze tekstvakken nalopen (zie langereVakken); null = alle vakken. Leeg = niets te doen. */
  vakken?: string[] | null
  timeoutMs?: number
}

// Word één opdracht tegelijk geven: twee Word-automatiseringen vlak na elkaar botsen soms.
let wachtrij: Promise<unknown> = Promise.resolve()
const pauze = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

/** Maakt het Word-bestand passend (met referentie) en zet er `<naam>.pdf` naast. Geeft een reden terug als het niet lukt. */
export function naarPdf(docx: string, opties: PdfOpties = {}): Promise<PdfUitkomst> {
  const taak = wachtrij.then(async () => {
    if (!(await heeftWord())) return { ok: false, reden: 'Word is niet gevonden op deze pc.' } as PdfUitkomst
    let r = await eenPoging(docx, opties)
    // Word was net nog aan het afsluiten (verbinding verbroken / COM niet beschikbaar): even wachten en opnieuw
    for (let i = 0; i < 2 && !r.ok && /0x80010108|0x80080005|classfactory|verbroken|disconnected/i.test(r.reden); i++) {
      await pauze(2000)
      r = await eenPoging(docx, opties)
    }
    return r
  })
  wachtrij = taak.catch(() => undefined)
  return taak
}

/** Na een time-out: onzichtbare Word-processen die tijdens deze poging zijn gestart, stoppen (nooit een Word met een venster). */
function ruimWordOp(sinds: Date): Promise<void> {
  const script = `Get-Process WINWORD -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -eq 0 -and $_.StartTime -ge [datetime]::Parse('${sinds.toISOString()}').ToLocalTime() } | Stop-Process -Force -ErrorAction SilentlyContinue`
  return new Promise((resolve) => execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true, timeout: 20000 }, () => resolve()))
}

/** Kopieert het tijdelijke bestand naar de bestemming; een vers bestand zit soms even vast (virusscanner, indexering). */
async function verplaats(van: string, naar: string): Promise<void> {
  for (let i = 0; ; i++) {
    try {
      fs.copyFileSync(van, naar)
      fs.rmSync(van, { force: true })
      return
    } catch (e) {
      if (i >= 8) throw e
      await pauze(500)
    }
  }
}

function eenPoging(docx: string, opties: PdfOpties): Promise<PdfUitkomst> {
  const pdf = docx.replace(/\.docx$/i, '.pdf')
  // Word schrijft de PDF eerst in de tijdelijke map: daar zit geen synchronisatie of indexering op
  const tijdelijk = path.join(os.tmpdir(), `icares-pdf-${randomUUID()}.pdf`)
  const start = new Date(Date.now() - 1000)
  return new Promise((resolve) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', SCRIPT],
      {
        windowsHide: true,
        timeout: opties.timeoutMs ?? 180000,
        env: {
          ...process.env,
          ICARES_DOCX: docx,
          ICARES_PDF: tijdelijk,
          ICARES_REFERENTIE: opties.referentie ?? '',
          ICARES_REFERENTIE_NAMEN: opties.referentieNamen ?? '',
          ICARES_VAKKEN: opties.vakken === null ? '*' : (opties.vakken ?? ['*']).join('|')
        }
      },
      (err, stdout, stderr) => {
        if (!err && fs.existsSync(tijdelijk) && fs.statSync(tijdelijk).size > 0) {
          const regels = String(stdout).split(/\r?\n/)
          const regel = regels.find((l) => l.startsWith('PASSEND '))
          const passend = regel ? regel.slice(8).split('; ').filter(Boolean) : []
          const klein = regels.filter((l) => l.startsWith('KLEIN ')).map((l) => l.slice(6))
          const pastNiet = regels.filter((l) => l.startsWith('PASTNIET ')).map((l) => l.slice(9))
          void verplaats(tijdelijk, pdf).then(
            () => resolve({ ok: true, pdf, passend, klein, pastNiet }),
            (e: unknown) => resolve({ ok: false, reden: `De PDF kon niet worden opgeslagen in de klantmap (${e instanceof Error ? e.message : String(e)}).` })
          )
          return
        }
        fs.rmSync(tijdelijk, { force: true })
        const teLang = !!(err as { killed?: boolean } | null)?.killed
        const reden = teLang ? 'Word reageerde niet binnen de tijd.' : String(stderr || err?.message || 'onbekende fout').trim().split(/\r?\n/)[0]
        if (teLang) void ruimWordOp(start).then(() => resolve({ ok: false, reden }))
        else resolve({ ok: false, reden })
      }
    )
  })
}
