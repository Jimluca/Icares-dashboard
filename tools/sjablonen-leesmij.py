# Maakt "LEESMIJ - velden.docx" uit rapport.json van tools/sjablonen-voorbereiden.py.
# Gebruik: python -I tools/sjablonen-leesmij.py <sjabloonmap> <uitvoer.docx>
import json, sys, zipfile, pathlib, html

MAP = pathlib.Path(sys.argv[1]); OUT = sys.argv[2]
rapport = json.loads((MAP / "rapport.json").read_text(encoding="utf8"))
rapport["algemeen-offerte.docx"] = {"bron": "nieuw (huisstijl van O3)", "velden": ["Aan", "Adres", "BTW_bedrag", "BTW_tekst", "Datum", "Email", "GeldigTot", "Ingangsdatum", "Keuze", "Klant", "Medewerker", "Plaats", "Postcode", "Product", "Telefoon", "Totaal", "Totaal_incl", "regels (Omschrijving, Aantal, Stukprijs, Bedrag)", "vrijgesteld"]}

UITLEG = {
    "Aan": "contactpersoon (t.a.v.); met een tweede t.a.v. bijv. 'Jan Jansen en Piet de Vries'", "Aan1": "eerste contactpersoon", "Aan2": "tweede contactpersoon (leeg als er geen is)", "Klant": "organisatienaam", "Adres": "adres", "Postcode": "postcode", "Plaats": "plaats", "Telefoon": "telefoon", "Email": "e-mail (factuur)",
    "Datum": "datum van het document, bijv. 1 december 2026", "Ingangsdatum": "ingangsdatum licentie", "Einddatum": "ingangsdatum + 1 jaar - 1 dag", "GeldigTot": "offerte geldig tot (standaard 1 maand)",
    "Schooljaar": "bijv. 2026/2027", "Pakket": "gekozen pakket, bijv. basispakket", "Staffel": "Solo: 12, 25 of 50", "Clienten": "aantal cliënten (Skills Match 20/100, IPI)", "Leerlingen": "Quest",
    "Keuze": "samenvatting van alle regels", "Product": "productnaam", "Medewerker": "wie het document maakt",
    "N_ExtraProfessional": "aantal extra professionals", "B_ExtraProfessional": "bedrag extra professionals", "B_Km": "reiskosten in euro",
    "Totaal": "subtotaal excl. BTW", "BTW_bedrag": "BTW-bedrag", "Totaal_incl": "totaal incl. BTW", "BTW_tekst": "21% BTW, vrijgesteld (CRKBO), BTW verlegd (binnen de EU) of 0% (buiten de EU)", "BTW_label": "kort: BTW 21% / BTW vrijgesteld / BTW verlegd / BTW 0% (buiten EU)", "vrijgesteld": "voorwaarde: «#vrijgesteld»…«/vrijgesteld»", "basispakket": "voorwaarde: «#basispakket»…«/basispakket» (gekozen pakket is basis), «^basispakket»…«/basispakket» (groot of compleet)",
}

def p(t, b=False, sz=20, kleur="2C2C2C"):
    return (f'<w:p><w:pPr><w:spacing w:after="80"/></w:pPr><w:r><w:rPr><w:rFonts w:ascii="Montserrat" w:hAnsi="Montserrat"/>{"<w:b/>" if b else ""}'
            f'<w:color w:val="{kleur}"/><w:sz w:val="{sz}"/></w:rPr><w:t xml:space="preserve">{html.escape(t)}</w:t></w:r></w:p>')

body = [p("Dashboard-sjablonen: offertes en licenties", True, 32, "F4982F"),
        p("Het Icares Dashboard (Offertes & licenties) vult deze Word-sjablonen. Ze zijn kopieën van de Format-sjablonen in deze map, met velden tussen « en ». Opmaak en teksten mag je gewoon in Word aanpassen."),
        p("Regels voor de velden", True, 24, "F4982F"),
        p("• Laat de tekens « en » en de naam ertussen precies staan (hoofdletters tellen). Een onbekend of kapot veld geeft in het dashboard een melding met de naam van het veld."),
        p("• «#naam» … «/naam» toont het stuk ertussen alleen als het van toepassing is. In een tabelrij herhaalt «#regels» … «/regels» de rij per factuurregel."),
        p("• Prijsvelden (P_…) komen uit de prijstabel van het gekozen jaar (Beheer > Prijzen), zonder euroteken en zonder centen als die nul zijn: €«P_Basis» wordt €2200."),
        p("• Prijsvelden per product: P_Basis, P_Groot, P_Compleet, P_Instrument, P_Module, P_SkillsMatch, P_ExtraProfessional, P_Extra100 (extra verbruik per 100 cliënten), P_Beroepenset; Solo: P12_…, P25_…, P50_…; Vijf: P_Enkel; IPI: P_IPI0 … P_IPI9; Skills Match: P_Bundel, P_Mini, P_Combi, P_CombiMini, P_DeelSM, P_DeelBT; Quest: P_Start, P_PerLeerling; Training: P_Incompany, P_PerKm, P_PerPersoon."),
        p("• Een nieuw sjabloon toevoegen of een bestandsnaam wijzigen kan alleen samen met een aanpassing in het dashboard (src/shared/prijzen/document.ts)."),
        p("Overige velden", True, 24, "F4982F")]
body += [p(f"«{k}»: {v}") for k, v in UITLEG.items()]
body.append(p("Velden per sjabloon", True, 24, "F4982F"))
for naam, r in sorted(rapport.items()):
    body.append(p(f"{naam}  (bron: {r['bron']})", True))
    body.append(p(", ".join(r["velden"]), sz=18))

NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'
doc = f'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document {NS}><w:body>{"".join(body)}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1200" w:right="1200" w:bottom="1200" w:left="1200" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>'
types = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
         '<Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>')
rels = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>')
with zipfile.ZipFile(OUT, "w", zipfile.ZIP_DEFLATED) as z:
    z.writestr("[Content_Types].xml", types); z.writestr("_rels/.rels", rels); z.writestr("word/document.xml", doc)
print("gemaakt:", OUT)
