// Een Word-bestand als PDF opslaan met Word zelf (onzichtbaar), zodat de PDF precies de Word-opmaak heeft.
import { execFile } from 'node:child_process'
import fs from 'node:fs'

const SCRIPT = `
$ErrorActionPreference = 'Stop'
$word = $null; $doc = $null
$voor = @(Get-Process WINWORD -ErrorAction SilentlyContinue | ForEach-Object { $_.Id })
try {
  $word = New-Object -ComObject Word.Application
  $word.Visible = $false
  $word.DisplayAlerts = 0
  $doc = $word.Documents.Open($env:ICARES_DOCX, $false, $true, $false)
  $doc.ExportAsFixedFormat($env:ICARES_PDF, 17)
} finally {
  try { if ($doc) { $doc.Close(0) } } catch {}
  try { if ($word) { $word.Quit(); [void][Runtime.InteropServices.Marshal]::ReleaseComObject($word) } } catch {}
  # Een Word dat wij startten en dat na een fout onzichtbaar bleef hangen, opruimen (nooit een Word met een venster)
  Start-Sleep -Milliseconds 500
  Get-Process WINWORD -ErrorAction SilentlyContinue | Where-Object { $voor -notcontains $_.Id -and $_.MainWindowHandle -eq 0 } | Stop-Process -Force -ErrorAction SilentlyContinue
}
`

export function heeftWord(): Promise<boolean> {
  if (process.platform !== 'win32') return Promise.resolve(false)
  return new Promise((resolve) => execFile('reg.exe', ['query', 'HKCR\\Word.Application\\CLSID'], { windowsHide: true, timeout: 10000 }, (err) => resolve(!err)))
}

export type PdfUitkomst = { ok: true; pdf: string } | { ok: false; reden: string }

// Word één opdracht tegelijk geven: twee Word-automatiseringen vlak na elkaar botsen soms.
let wachtrij: Promise<unknown> = Promise.resolve()
const pauze = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

/** Maakt `<naam>.pdf` naast het Word-bestand. Geeft een reden terug als het niet lukt (het Word-bestand blijft staan). */
export function naarPdf(docx: string, timeoutMs = 90000): Promise<PdfUitkomst> {
  const taak = wachtrij.then(async () => {
    if (!(await heeftWord())) return { ok: false, reden: 'Word is niet gevonden op deze pc.' } as PdfUitkomst
    let r = await eenPoging(docx, timeoutMs)
    // Word was net nog aan het afsluiten (verbinding verbroken / COM niet beschikbaar): even wachten en opnieuw
    for (let i = 0; i < 2 && !r.ok && /0x80010108|0x80080005|classfactory|verbroken|disconnected/i.test(r.reden); i++) {
      await pauze(2000)
      r = await eenPoging(docx, timeoutMs)
    }
    return r
  })
  wachtrij = taak.catch(() => undefined)
  return taak
}

function eenPoging(docx: string, timeoutMs: number): Promise<PdfUitkomst> {
  const pdf = docx.replace(/\.docx$/i, '.pdf')
  return new Promise((resolve) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', SCRIPT],
      { windowsHide: true, timeout: timeoutMs, env: { ...process.env, ICARES_DOCX: docx, ICARES_PDF: pdf } },
      (err, _stdout, stderr) => {
        if (!err && fs.existsSync(pdf) && fs.statSync(pdf).size > 0) return resolve({ ok: true, pdf })
        const reden = (err as { killed?: boolean } | null)?.killed ? 'Word reageerde niet binnen de tijd.' : String(stderr || err?.message || 'onbekende fout').trim().split(/\r?\n/)[0]
        resolve({ ok: false, reden })
      }
    )
  })
}
