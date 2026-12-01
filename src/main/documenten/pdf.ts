// Een Word-bestand als PDF opslaan met Word zelf (onzichtbaar), zodat de PDF precies de Word-opmaak heeft.
import { execFile } from 'node:child_process'
import fs from 'node:fs'

const SCRIPT = `
$ErrorActionPreference = 'Stop'
$word = $null; $doc = $null
try {
  $word = New-Object -ComObject Word.Application
  $word.Visible = $false
  $word.DisplayAlerts = 0
  $doc = $word.Documents.Open($env:ICARES_DOCX, $false, $true, $false)
  $doc.ExportAsFixedFormat($env:ICARES_PDF, 17)
} finally {
  if ($doc) { $doc.Close(0) }
  if ($word) { $word.Quit(); [void][Runtime.InteropServices.Marshal]::ReleaseComObject($word) }
}
`

export function heeftWord(): Promise<boolean> {
  if (process.platform !== 'win32') return Promise.resolve(false)
  return new Promise((resolve) => execFile('reg.exe', ['query', 'HKCR\\Word.Application\\CLSID'], { windowsHide: true, timeout: 10000 }, (err) => resolve(!err)))
}

export type PdfUitkomst = { ok: true; pdf: string } | { ok: false; reden: string }

/** Maakt `<naam>.pdf` naast het Word-bestand. Geeft een reden terug als het niet lukt (het Word-bestand blijft staan). */
export async function naarPdf(docx: string, timeoutMs = 90000): Promise<PdfUitkomst> {
  if (!(await heeftWord())) return { ok: false, reden: 'Word is niet gevonden op deze pc.' }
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
