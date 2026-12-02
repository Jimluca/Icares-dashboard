import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { heeftWord, naarPdf } from '../src/main/documenten/pdf'
import { vulSjabloon } from '../src/main/documenten/vullen'
import { alinea, miniDocx } from './helpers/mini-docx'

const word = await heeftWord()

describe('PDF met Word', () => {
  it.skipIf(!word)(
    'zet een gevuld sjabloon om naar PDF',
    async () => {
      const map = fs.mkdtempSync(path.join(os.tmpdir(), 'pdf-'))
      try {
        const docx = path.join(map, 'Offerte_Test_Klant met spaties_1-12-2026.docx')
        fs.writeFileSync(docx, vulSjabloon(miniDocx(alinea('Offerte voor «Klant»')), { Klant: 'Arbotaal' }))
        const r = await naarPdf(docx)
        expect(r).toMatchObject({ ok: true, pdf: docx.replace(/\.docx$/, '.pdf') })
        expect(fs.readFileSync(docx.replace(/\.docx$/, '.pdf')).subarray(0, 4).toString()).toBe('%PDF')
      } finally {
        fs.rmSync(map, { recursive: true, force: true })
      }
    },
    120000
  )

  it.skipIf(!word)(
    'een kapot bestand geeft een reden, geen crash',
    async () => {
      const map = fs.mkdtempSync(path.join(os.tmpdir(), 'pdf-'))
      try {
        const docx = path.join(map, 'kapot.docx')
        fs.writeFileSync(docx, 'dit is geen Word-bestand')
        const r = await naarPdf(docx, { timeoutMs: 60000 })
        expect(r.ok).toBe(false)
      } finally {
        fs.rmSync(map, { recursive: true, force: true })
      }
    },
    120000
  )
})
