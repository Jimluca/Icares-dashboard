# Maakt van de "Format"-sjablonen kopieën met «velden» voor het Icares Dashboard.
# Gebruik: python -I tools/sjablonen-voorbereiden.py <bronmap-04-Offertes-en-contracten> <uitvoermap>
# Werkt alleen op de binnenste alinea's en verplaatst tekst tussen de bestaande <w:t>-stukjes,
# zodat opmaak, tekstvakken en tabs blijven staan.
import json, re, sys, zipfile, pathlib, html

SRC = pathlib.Path(sys.argv[1]); OUT = pathlib.Path(sys.argv[2]); OUT.mkdir(parents=True, exist_ok=True)
IP = SRC / "Icares Professional" / "2026"

# bron, uitvoer, product, prijsvelden (bedrag -> veld) uit de prijslijst 2026
STD = {"2150": "P_Basis", "3350": "P_Groot", "3600": "P_Compleet", "165": "P_Instrument", "300": "P_Module", "450": "P_SkillsMatch"}
SJABLONEN = [
    (IP / "1.Format Licentie IPI 2026.docx", "licentie-ipi.docx", "ipi", {}),
    (IP / "2.Format Licentie IPVijf 2026.docx", "licentie-ip-vijf.docx", "ip-vijf", {"185": "P_Enkel", "285": "P_Basis", "430": "P_Compleet"}),
    (IP / "3. Format Licentie IPSolo 2026.docx", "licentie-ip-solo.docx", "ip-solo", {}),
    (IP / "4.Format Licentie IPLight 2026.docx", "licentie-ip-light.docx", "ip-light", {**STD, "30": "P_ExtraProfessional", "250": "P_Extra100"}),
    (IP / "5. Format Licentie IPStandaard 2026.docx", "licentie-ip-standaard.docx", "ip-standaard", {**STD, "250": "P_ExtraProfessional"}),
    (IP / "6.Format Licentieovk IPOnderwijs 2026.docx", "licentie-ip-onderwijs.docx", "ip-onderwijs", {"540": "P_Basis", "1950": "P_Groot", "2150": "P_Compleet", "165": "P_Instrument", "300": "P_Module", "450": "P_SkillsMatch", "150": "P_ExtraProfessional"}),
    (IP / "6a.Format Licentieovk IPMEE 2026.docx", "licentie-ip-mee.docx", "ip-mee", {"540": "P_Basis", "1950": "P_Groot", "2150": "P_Compleet", "165": "P_Instrument", "300": "P_Module", "450": "P_SkillsMatch", "150": "P_ExtraProfessional"}),
    (IP / "7. Format Licentie Icares Skills Match 2026.docx", "licentie-skills-match.docx", "skills-match", {"1500": "P_Bundel", "500": "P_Mini", "165": "P_Instrument", "300": "P_Module"}),
    (IP / "Format Licentieovk_Combi_Mini_ISMBT_2026.docx", "licentie-skills-match-combi.docx", "skills-match", {"1000": "P_CombiMini", "3000": "P_Combi", "500": "P_Mini", "165": "P_Instrument", "300": "P_Module"}),
    (SRC / "Icares Quest" / "Format Licentie Quest 6-2026.docx", "licentie-quest.docx", "quest", {"400": "P_Start", "8": "P_PerLeerling"}),
    (IP / "O3 Format Offerte IPSolo 2026.docx", "offerte-ip-solo.docx", "ip-solo", {}),
    (IP / "O4 Bestaandeklant_Format_offerte_IPLight_2026.docx", "offerte-ip-light.docx", "ip-light", {**STD, "30": "P_ExtraProfessional", "250": "P_Extra100"}),
    (IP / "O7 Format Offerte ISkills Match 2026.docx", "offerte-skills-match.docx", "skills-match", {"1500": "P_Bundel", "500": "P_Mini", "165": "P_Instrument", "300": "P_Module"}),
    (IP / "O7a Format Offerte SM-BT.docx", "offerte-skills-match-combi.docx", "skills-match", {"165": "P_Instrument", "300": "P_Module"}),
    (IP / "O8 Format Offerte Training.docx", "offerte-training.docx", "training", {"195": "P_PerPersoon", "560": "P_Incompany"}),
]

SOLO = {"12": {"490": "Basis", "960": "Groot", "1050": "Compleet", "100": "Instrument", "200": "Module", "300": "SkillsMatch"},
        "25": {"850": "Basis", "1575": "Groot", "1800": "Compleet", "150": "Instrument", "300": "Module", "450": "SkillsMatch"},
        "50": {"1450": "Basis", "2435": "Groot", "2700": "Compleet", "200": "Instrument", "400": "Module", "600": "SkillsMatch"}}

# Vaste plekken (op de tekst van één alinea). Vervanging mag \1 enz. gebruiken.
ALGEMEEN = [
    (r"^(Aan:)\s*(?:naam, organisatie|Naam, Organisatie|contactpersoon,organisatie)\s*$", r"\1 «Aan»"),
    (r"^(Aan:)\s*$", r"\1 «Aan»", r"^(Datum:|Betreft:|ORGANISATIE|$)|^(?!.*:)"),
    (r"^(Datum:)\s*(?:datum maand 2026|00 maand 2026|jj-mm-jjjj|00-00-2026|01-01-0101)\s*$", r"\1 «Datum»"),
    (r"^(Datum:)\s*$", r"\1 «Datum»", r"^Aan:"),
    (r"ingaand(e)? (?:dag maand|1 maand|00-00-|dag maand )?\s*20\d\d", r"ingaand\1 «Ingangsdatum»"),
    (r"ingegaan dag maand 20\d\d", r"ingegaan «Ingangsdatum»"),
    (r"^(Ingaand) dag maand 20\d\d", r"\1 «Ingangsdatum»"),
    (r"(geldig tot)\s*(?:\.\.|dag)?\s*(?:maand)?\s*(?:20\d\d)?\s*:?\s*$", r"\1 «GeldigTot»"),
    (r"^(Datum activatie\s*:)\s*$", r"\1 «Ingangsdatum»"),
    (r"^(Organisatie ?naam:)\s*$", r"\1 «Klant»"),
    (r"^(Adres:)\s*$", r"\1 «Adres»"),
    (r"^(Postcode:)\s*$", r"\1 «Postcode»", r"^Adres:"),
    (r"^(Plaats:)\s*$", r"\1 «Plaats»", r"^Postcode:"),
    (r"^(Telefoon:)\s*$", r"\1 «Telefoon»", r"^(Plaats:|Organisatie ?naam:)"),
    (r"^(Telefoonnummer:)\s*$", r"\1 «Telefoon»", r"^E-mailadres factuur:"),
    (r"^(Ter attentie van:)\s*$", r"\1 «Aan»"),
    (r"^(E-mailadres factuur:)\s*$", r"\1 «Email»"),
    (r"^(Totaal(?: ontvangen)?\s+)€\s?(?:\?|0+(?:,-|,00|,)?|xxx)\s*$", r"\1€ «Totaal»"),
    (r"^\.\.\.\. ?X ", r"«N_ExtraProfessional» X "),
    (r"(X €\s?\d+,-\s*)€\s?\?", r"\1€ «B_ExtraProfessional»"),
    (r"^€\s?\?$", "€ «B_ExtraProfessional»", r"X €«P_ExtraProfessional»"),
    (r"compleet/groot/basispakket", r"«Pakket»"),
    (r"Vijf enkel, basis compleet,?", r"Vijf «Pakket»"),
    (r"Individual 0-9", r"Individual «Pakket»"),
    (r"Solo 12, 25 of 50", r"Solo «Staffel»"),
]

EXTRA = {
    "licentie-ipi.docx": [(r"€\s?«P_IPI0» \+ €5 per optie: €«P_IPI1» - €«P_IPI9»", "€«P_IPI0» per cliënt; met opties €«P_IPI1» tot €«P_IPI9»")],
    "licentie-quest.docx": [
        (r"^XXXX\s*$", "«Klant»"),
        (r"^Tekenbevoegde: Naam en functie\s*$", "Tekenbevoegde: «Aan»"),
        (r"^Straatnaam nummer\s*$", "«Adres»"),
        (r"^Postcode, stad\s*$", "«Postcode» «Plaats»"),
        (r"^Telefoonnummer\s*$", "«Telefoon»", r"^Postcode, stad|«Plaats»"),
        (r"^€\s?XXX\s*$", "€ «Totaal»"),
        (r"Schooljaar 2026/2027", "Schooljaar «Schooljaar»"),
        (r"Licentie ingaand op 1 augustus 2026 t/m 31 juli 2027", "Licentie ingaand op «Ingangsdatum» t/m «Einddatum»"),
        (r"Op basis van xxx leerlingen", "Op basis van «Leerlingen» leerlingen"),
    ],
    "offerte-skills-match.docx": [(r"^(Aan:)\s*$", r"\1 «Aan», «Klant»")],
    "offerte-skills-match-combi.docx": [
        (r"^NAAM, ORGANISATIENAAM\s*$", "«Aan», «Klant»"),
        (r"Staat huisnummer", "«Adres»"),
        (r"5611 AA", "«Postcode»"),
        (r"o6 num mer", "«Telefoon»"),
        (r"Plaatsnaam", "«Plaats»"),
        (r"naam@organisatie\.nl", "«Email»"),
        (r"^(Datum:)\s*00-00-2026$", r"\1 «Datum»"),
        (r"^(Offerte geldig tot:)\s*$", r"\1 «GeldigTot»"),
        (r"Bundel voor 100 cli", "Bundel voor «Clienten» cli"),
        (r"(?<=Skills Match)€\s?1500", "€ «P_DeelSM»"),
        (r"(?<=Beroepentest )€\s?1500", "€ «P_DeelBT»"),
        (r"^€3\.000$", "€ «Totaal»"),
        (r"^€630$", "€ «BTW_bedrag»"),
        (r"^€3\.630$", "€ «Totaal_incl»"),
        (r"^Naam Aanbieder$", "«Medewerker»"),
    ],
    "offerte-training.docx": [
        (r"^PIETJE PUK$", "«Aan»"),
        (r"^Studio Shadowe$", "«Klant»"),
        (r"^123 Anywhere St\.,$", "«Adres»"),
        (r"^Any City, ST 12345$", "«Postcode» «Plaats»"),
        (r"^Studio\.Shadowe@mail\.com$", "«Email»"),
        (r"Reiskosten, 0,50 per kilometer", "Reiskosten, € «P_PerKm» per kilometer"),
        (r"€\s?00,-", "€ «B_Km»"),
        # Volgorde in het document (elk vak staat er twee keer in: Word en de reserveversie voor oud Word)
        (r"^€xxx\s*$", ["€ «Totaal»", "€ «Totaal»", "€ «BTW_bedrag»", "€ «BTW_bedrag»", "€ «Totaal_incl»", "€ «Totaal_incl»"]),
        (r"^Pietje Puk$", "«Aan»"),
    ],
}

P = re.compile(r"<w:p[ >](?:(?!<w:p[ >]).)*?</w:p>", re.S)
T = re.compile(r"(<w:t(?: [^>]*)?>)([^<]*)(</w:t>)")


def vervang_in_alinea(p, regels, log, vorige=''):
    stukken = list(T.finditer(p))
    if not stukken:
        return p
    teksten = [html.unescape(m.group(2)) for m in stukken]
    tekst = "".join(teksten)
    for regel in regels:
        patroon, nieuw = regel[0], regel[1]
        if len(regel) > 2 and not re.search(regel[2], vorige):
            continue
        if isinstance(nieuw, list):  # n-de keer: n-de vervanging
            nieuw = nieuw[min(log.get(patroon, 0), len(nieuw) - 1)]
        rx = re.compile(patroon)
        while True:
            m = rx.search(tekst)
            if not m:
                break
            vervanging = m.expand(nieuw)
            if vervanging == m.group(0):
                break
            # Plaats de vervanging in het stukje waar de match begint; haal de rest van de match weg.
            start, eind, pos, nieuwe = m.start(), m.end(), 0, []
            geplaatst = False
            for t in teksten:
                a, b = pos, pos + len(t)
                if b <= start or a >= eind:
                    nieuwe.append(t)
                else:
                    voor = t[: max(0, start - a)]
                    na = t[max(0, eind - a):] if eind < b else ""
                    if not geplaatst:
                        nieuwe.append(voor + vervanging + na); geplaatst = True
                    else:
                        nieuwe.append(voor + na)
                pos = b
            teksten = nieuwe
            tekst = "".join(teksten)
            log[patroon] = log.get(patroon, 0) + 1
            if "«" in vervanging and rx.search(tekst) and rx.search(tekst).start() == start:
                break
    uit, last = [], 0
    for m, t in zip(stukken, teksten):
        open_tag = m.group(1) if 'xml:space' in m.group(1) else m.group(1).replace("<w:t>", '<w:t xml:space="preserve">')
        uit.append(p[last:m.start()] + open_tag + html.escape(t, quote=False) + m.group(3))
        last = m.end()
    return "".join(uit) + p[last:]


def verwerk(xml, regels, log):
    vorige = ['']
    def een(m):
        nieuw = vervang_in_alinea(m.group(0), regels, log, vorige[0])
        t = ''.join(html.unescape(x.group(2)) for x in T.finditer(nieuw)).strip()
        if t: vorige[0] = t
        return nieuw
    return P.sub(een, xml)


rapport = {}
for bron, naam, product, prijzen in SJABLONEN:
    z = zipfile.ZipFile(bron)
    xml = z.read("word/document.xml").decode("utf8")
    regels = list(ALGEMEEN)
    if product == "ip-solo":
        for st, m in SOLO.items():
            for bedrag, veld in m.items():
                regels.append((rf"\b{st}/\s?€\s?{bedrag}\b", f"{st}/€«P{st}_{veld}»"))
    if product == "ipi":
        regels += [(r"€\s?43\s?\+\s?€\s?5 per optie\s*€?\s*48\s*-\s*€\s?85", "€«P_IPI0» per cliënt; met opties €«P_IPI1» tot €«P_IPI9»")]
    for bedrag, veld in prijzen.items():
        regels.append((rf"€\s?{bedrag}(?![\d.])", f"€«{veld}»"))
    log = {}
    regels = EXTRA.get(naam, []) + regels
    xml = verwerk(xml, regels, log)
    # Kleine tekstvakken met alleen een bedrag niet laten afbreken (een hoger bedrag is soms iets breder)
    def geen_afbreken(m):
        tekst = "".join(t.group(2) for t in T.finditer(m.group(1)))
        if "«" in tekst and len(tekst) < 40:
            log["tekstvak niet afbreken"] = log.get("tekstvak niet afbreken", 0) + 1
            blok = m.group(0)
            body = re.search(r"<wps:bodyPr[^>]*>", blok).group(0)
            nieuw = re.sub(r'wrap="\w+"', 'wrap="none"', body) if "wrap=" in body else body.replace("<wps:bodyPr", '<wps:bodyPr wrap="none"', 1)
            return blok.replace(body, nieuw)
        return m.group(0)
    xml = re.sub(r"(<wps:txbx>(?:(?!</wps:txbx>).)*?</wps:txbx>)\s*<wps:bodyPr[^>]*>", geen_afbreken, xml, flags=re.S)
    # Overgebleven bedragen (ter controle)
    rest = sorted({re.sub(r"\s+", " ", "".join(html.unescape(t.group(2)) for t in T.finditer(m.group(0)))).strip()
                   for m in P.finditer(xml) if re.search(r"€\s?\d", "".join(t.group(2) for t in T.finditer(m.group(0))))})
    velden = sorted(set(re.findall(r"«([^«»]+)»", re.sub(r"<[^>]+>", "", xml))))
    out = OUT / naam
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as w:
        for item in z.infolist():
            w.writestr(item, xml.encode("utf8") if item.filename == "word/document.xml" else z.read(item.filename))
    rapport[naam] = {"bron": bron.name, "velden": velden, "over": rest, "regels": {k[:40]: v for k, v in log.items()}}
    print(f"## {naam:34} {len(velden):2} velden: {', '.join(velden)}")
    for r in rest: print(f"     nog bedrag: {r[:110]}")
(OUT / "rapport.json").write_text(json.dumps(rapport, ensure_ascii=False, indent=1), encoding="utf8")
