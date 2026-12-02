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
    "offerte-ip-light.docx": [(r"^€000\s*$", "€«B_ExtraProfessional»")],  # bedrag extra accounts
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
        (r"^€0\s*$", "€ «BTW_bedrag»", r"CRKBO-registratie"),
        # Vrijgesteld is de standaard voor Quest; bij een andere BTW-keuze het juiste label
        (r"^BTW vrijgesteld i\.v\.m\.\s*$", "«#vrijgesteld»BTW vrijgesteld i.v.m. «/vrijgesteld»«^vrijgesteld»«BTW_label»«/vrijgesteld»"),
        (r"^CRKBO-registratie\s*$", "«#vrijgesteld»CRKBO-registratie«/vrijgesteld»"),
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
        (r"^BTW 21%\s*$", "«BTW_label»"),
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
        (r"^Pietje Puk$", "«Aan1»"),  # onder de handtekening: één persoon
        (r"^BTW \(21%\)\s*$", "«BTW_label»"),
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


def alternatief_blok(xml, pos):
    """Begin en eind van het binnenste <mc:AlternateContent>-blok (Word-tekening + reserveversie) rond pos."""
    start, eind = -1, -1
    for m in re.finditer(r"<mc:AlternateContent>", xml[:pos]):
        diepte, i = 0, m.start()
        for t in re.finditer(r"</?mc:AlternateContent>", xml[m.start():]):
            diepte += -1 if t.group(0).startswith("</") else 1
            if diepte == 0:
                i = m.start() + t.end(); break
        if i > pos:
            start, eind = m.start(), i  # later begin = dieper genest
    return start, eind


def tekening(xml, naam):
    """Alle (begin, eind) van de tekenblokken waarvan de buitenste vorm deze naam heeft."""
    uit = []
    for m in re.finditer(r'<wp:docPr\b[^>]*\bname="%s"' % re.escape(naam), xml):
        b, e = alternatief_blok(xml, m.start())
        if b >= 0:
            uit.append((b, e))
    return uit


def vormen_herstellen(naam, xml, log):
    """Ontwerpfouten die al in de Format-bestanden zitten: tekst die over lijnen of andere tekst valt."""
    if naam == "offerte-skills-match.docx":
        # Een los, geplakt plaatje 'Handtekening tekenbevoegde: ____' (Group 24) ligt over 'Datum:' heen
        for b, e in reversed(tekening(xml, "Group 24")):
            if "Afbeelding" in xml[b:e]:
                xml = xml[:b] + xml[e:]; log["los plaatje handtekening weg"] = log.get("los plaatje handtekening weg", 0) + 1
        # De lijst met extra instrumenten loopt onder de handtekeningregels door: regelafstand 16,5 -> 13,5 pt
        for vak in ("TextBox 10", "TextBox 16"):
            for b, e in reversed(tekening(xml, vak)):
                blok = xml[b:e]
                if "Beroepsaspecten" in blok or blok.count("«P_Instrument»") >= 5:
                    xml = xml[:b] + blok.replace('w:line="330" w:lineRule="exact"', 'w:line="270" w:lineRule="exact"') + xml[e:]
                    log["lijst extra instrumenten compacter"] = log.get("lijst extra instrumenten compacter", 0) + 1
    if naam == "offerte-ip-light.docx":
        # Pagina 3 van O4 heeft twee varianten over elkaar: basispakket en groot/compleet. Alle vormen staan in één
        # alinea: eerst de basisvariant (t/m AutoShape 32), dan de groot/compleet-variant (t/m TextBox 30).
        # Met een voorwaarde blijft alleen de variant van het gekozen pakket staan.
        def run_rond(blok_begin, blok_eind):
            b = max(xml.rfind("<w:r>", 0, blok_begin), xml.rfind("<w:r ", 0, blok_begin))
            e = xml.find("</w:r>", blok_eind) + len("</w:r>")
            return b, e
        basis_titel = [t for t in tekening(xml, "TextBox 8") if "BASISPAKKET" in xml[t[0]:t[1]]]
        basis_eind = tekening(xml, "AutoShape 32")
        groot_eind = [t for t in tekening(xml, "TextBox 30") if "Profielkeuze" in xml[t[0]:t[1]]]
        if len(basis_titel) == 1 and len(basis_eind) == 1 and len(groot_eind) == 1:
            b0, _ = run_rond(*basis_titel[0])
            _, b1 = run_rond(*basis_eind[0])
            _, g1 = run_rond(*groot_eind[0])
            # (alle drie staan in dezelfde alinea van de hoofdtekst; daartussen zitten alleen tekeningen)
            if b0 < b1 < g1:
                tag = lambda t: f'<w:r><w:t>{t}</w:t></w:r>'
                xml = xml[:b0] + tag("«#basispakket»") + xml[b0:b1] + tag("«/basispakket»") + tag("«^basispakket»") + xml[b1:g1] + tag("«/basispakket»") + xml[g1:]
                log["basis- en groot/compleet-pagina gescheiden"] = 1
        # In de groot/compleet-variant staat bij 'Extra account' de prijs van Compleet (kopieerfout in O4):
        # het vak op de hoogte van die regel (±482 pt) krijgt het bedrag van de extra accounts
        for b, e in tekening(xml, "TextBox 16"):
            blok = xml[b:e]
            pv = re.search(r'<wp:positionV relativeFrom="paragraph">\s*<wp:posOffset>(\d+)', blok)
            if pv and 6050000 < int(pv.group(1)) < 6200000 and "«P_Compleet»" in blok:
                xml = xml[:b] + blok.replace("«P_Compleet»", "«B_ExtraProfessional»") + xml[e:]
                log["bedrag extra account (groot/compleet)"] = 1
                break
        # De titel van de basisvariant staat gespiegeld (op zijn kop)
        for b, e in tekening(xml, "TextBox 8"):
            if "BASISPAKKET" in xml[b:e] and 'flipV="1"' in xml[b:e]:
                xml = xml[:b] + xml[b:e].replace(' flipV="1"', "") + xml[e:]
                log["titel basispakket rechtgezet"] = 1
                break
    if naam == "licentie-ip-vijf.docx":
        # 'Datum activatie : «Ingangsdatum»' staat in een smal vak en brak af (de datum half op de schrijfstreep):
        # niet afbreken, dan staat de datum op één regel op de streep
        def een_regel(m):
            blok = m.group(0)
            if "Datum activatie" not in blok:
                return blok
            body = re.search(r"<wps:bodyPr[^>]*>", blok).group(0)
            log["datum activatie op één regel"] = log.get("datum activatie op één regel", 0) + 1
            nieuw = re.sub(r'wrap="\w+"', 'wrap="none"', body) if "wrap=" in body else body.replace("<wps:bodyPr", '<wps:bodyPr wrap="none"', 1)
            return blok.replace(body, nieuw)
        xml = re.sub(r"<wps:wsp\b(?:(?!</wps:wsp>).)*?</wps:wsp>", een_regel, xml, flags=re.S)
    if naam == "licentie-quest.docx":
        # De lijn tussen BTW en Totaal loopt door 'CRKBO-registratie': 7 pt lager
        def lager(m):
            y = int(m.group(2))
            if 7200000 < y < 7330000:
                log["lijn onder BTW lager"] = log.get("lijn onder BTW lager", 0) + 1
                return m.group(1) + str(y + 7 * 12700) + m.group(3)
            return m.group(0)
        xml = re.sub(r'(<wps:cNvPr\b[^>]*name="AutoShape 6"[\s\S]{0,400}?<a:off x="-?\d+" y=")(\d+)(")', lager, xml)
    return xml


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
    xml = vormen_herstellen(naam, xml, log)
    # Kleine tekstvakken met alleen een bedrag niet laten afbreken (een hoger bedrag is soms iets breder).
    # Alleen bij bedragvelden: tekstvelden (namen, adressen) moeten juist binnen hun breedte blijven.
    def geen_afbreken(m):
        tekst = "".join(t.group(2) for t in T.finditer(m.group(1)))
        velden_vak = re.findall(r"«[#/^]?([^«»]+)»", tekst)
        alleen_bedragen = velden_vak and all(re.match(r"^(P\d*_|B_|N_|Totaal|BTW_bedrag)", v) for v in velden_vak)
        if alleen_bedragen and len(tekst) < 40:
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
