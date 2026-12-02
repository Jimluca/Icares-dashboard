// Namen van de klantmappen van onderwijsklanten, voor het voorstel "IP Onderwijs".
import fs from 'node:fs'
import path from 'node:path'
import { KLANTEN_MAP } from './opslag'

export const ONDERWIJS_MAP = '02 Onderwijsversie'

/** Submappen van "01 Klanten\Icares Professional\02 Onderwijsversie"; leeg als die map er niet is. */
export function onderwijsMappen(salesRoot: string): string[] {
  try {
    return fs
      .readdirSync(path.join(salesRoot, KLANTEN_MAP, ONDERWIJS_MAP), { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name)
  } catch {
    return []
  }
}
