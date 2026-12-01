# Maakt "algemeen-offerte.docx": offertesjabloon in de huisstijl van de Format-sjablonen (Montserrat,
# oranje F4982F, kopvak F9C699, Icares-logo), met een regeltabel die het dashboard vult.
# Gebruik: python -I tools/sjabloon-algemeen-offerte.py <O3-sjabloon (voor het logo)> <uitvoer.docx>
import sys, zipfile

LOGO = zipfile.ZipFile(sys.argv[1]).read("word/media/image1.png")
OUT = sys.argv[2]
ORANJE, INKT, VLAK, LIJN = "F4982F", "2C2C2C", "F9C699", "D9D9D9"

def run(t, b=False, sz=20, kleur=INKT, i=False):
    rpr = f'<w:rPr><w:rFonts w:ascii="Montserrat" w:hAnsi="Montserrat"/>{"<w:b/>" if b else ""}{"<w:i/>" if i else ""}<w:color w:val="{kleur}"/><w:sz w:val="{sz}"/><w:szCs w:val="{sz}"/></w:rPr>'
    return f'<w:r>{rpr}<w:t xml:space="preserve">{t}</w:t></w:r>'

def p(*runs, jc=None, voor=0, na=60, ind=0):
    ppr = f'<w:pPr><w:spacing w:before="{voor}" w:after="{na}"/>{f"<w:ind w:left=\"{ind}\"/>" if ind else ""}{f"<w:jc w:val=\"{jc}\"/>" if jc else ""}</w:pPr>'
    return f"<w:p>{ppr}{''.join(runs)}</w:p>"

def cel(inhoud, w, vlak=None, jc=None, rand=None):
    tcpr = f'<w:tcPr><w:tcW w:w="{w}" w:type="dxa"/>'
    if vlak: tcpr += f'<w:shd w:val="clear" w:color="auto" w:fill="{vlak}"/>'
    if rand: tcpr += f'<w:tcBorders><w:bottom w:val="single" w:sz="4" w:color="{rand}"/></w:tcBorders>'
    tcpr += "</w:tcPr>"
    if isinstance(inhoud, str): inhoud = [inhoud]
    return f"<w:tc>{tcpr}{''.join(inhoud)}</w:tc>"

def tabel(rijen, breedtes, rand=False):
    grid = "".join(f'<w:gridCol w:w="{w}"/>' for w in breedtes)
    tblpr = '<w:tblPr><w:tblW w:w="0" w:type="auto"/><w:tblLayout w:type="fixed"/><w:tblCellMar><w:left w:w="100" w:type="dxa"/><w:right w:w="100" w:type="dxa"/></w:tblCellMar></w:tblPr>'
    return f"<w:tbl>{tblpr}<w:tblGrid>{grid}</w:tblGrid>{''.join(rijen)}</w:tbl>"

def rij(*cellen, kop=False):
    trpr = "<w:trPr><w:tblHeader/></w:trPr>" if kop else ""
    return f"<w:tr>{trpr}{''.join(cellen)}</w:tr>"

B = 9072  # tekstbreedte A4 met marges van 2,5 cm (twips)
logo = ('<w:r><w:drawing><wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="1" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1">'
        '<wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="margin"><wp:align>right</wp:align></wp:positionH><wp:positionV relativeFrom="page"><wp:posOffset>360000</wp:posOffset></wp:positionV>'
        '<wp:extent cx="1260000" cy="504000"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:wrapNone/><wp:docPr id="1" name="Logo Icares"/><wp:cNvGraphicFramePr/>'
        '<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">'
        '<pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="1" name="logo.png"/><pic:cNvPicPr/></pic:nvPicPr>'
        '<pic:blipFill><a:blip r:embed="rIdLogo"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="1260000" cy="504000"/></a:xfrm>'
        '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:anchor></w:drawing></w:r>')

kop = tabel([rij(cel([
    p(run("Aan:", b=True), run("\t«Aan»"), na=40),
    p(run("Datum:", b=True), run("\t«Datum»"), na=40),
    p(run("Betreft:", b=True), run("\tOfferte "), run("«Product»", b=True), na=40),
    p(run("«Keuze»", sz=16), na=40, ind=1300),
    p(run("Ingangsdatum «Ingangsdatum». Offerte is geldig tot «GeldigTot».", sz=16), na=40, ind=1300),
    p(run("«#vrijgesteld»Prijzen zijn vrijgesteld van BTW i.v.m. CRKBO-registratie.«/vrijgesteld»«^vrijgesteld»Genoemde prijzen zijn exclusief BTW.«/vrijgesteld»", sz=16), na=60, ind=1300),
], B, vlak=VLAK))], [B])

org = [
    p(run("ORGANISATIE", b=True, kleur=ORANJE), voor=240, na=60),
    tabel([rij(cel([p(run("Organisatie naam:  «Klant»")), p(run("Ter attentie van:  «Aan»")), p(run("Telefoon:  «Telefoon»"))], B // 2),
               cel([p(run("Adres:  «Adres»")), p(run("Postcode en plaats:  «Postcode» «Plaats»")), p(run("E-mail:  «Email»"))], B - B // 2))], [B // 2, B - B // 2]),
]

W = [4672, 1200, 1600, 1600]
kopcel = lambda t, jc=None: cel(p(run(t, b=True, sz=18, kleur=ORANJE), jc=jc), 0, rand=INKT)
regels = tabel([
    rij(cel(p(run("OMSCHRIJVING", b=True, sz=18, kleur=ORANJE)), W[0], rand=INKT), cel(p(run("AANTAL", b=True, sz=18, kleur=ORANJE), jc="right"), W[1], rand=INKT),
        cel(p(run("PRIJS", b=True, sz=18, kleur=ORANJE), jc="right"), W[2], rand=INKT), cel(p(run("BEDRAG", b=True, sz=18, kleur=ORANJE), jc="right"), W[3], rand=INKT), kop=True),
    rij(cel(p(run("«#regels»«Omschrijving»")), W[0], rand=LIJN), cel(p(run("«Aantal»"), jc="right"), W[1], rand=LIJN),
        cel(p(run("€ «Stukprijs»"), jc="right"), W[2], rand=LIJN), cel(p(run("€ «Bedrag»«/regels»"), jc="right"), W[3], rand=LIJN)),
], W)

T = [B - 2400, 2400]
totalen = tabel([
    rij(cel(p(run("Subtotaal (excl. BTW)"), jc="right"), T[0]), cel(p(run("€ «Totaal»"), jc="right"), T[1])),
    rij(cel(p(run("«BTW_tekst»"), jc="right"), T[0]), cel(p(run("€ «BTW_bedrag»"), jc="right"), T[1])),
    rij(cel(p(run("Totaal", b=True), jc="right"), T[0], vlak=VLAK), cel(p(run("€ «Totaal_incl»", b=True), jc="right"), T[1], vlak=VLAK)),
], T)

S = [B // 2, B - B // 2]
handtekening = [
    p(run("AKKOORD", b=True, kleur=ORANJE), voor=360, na=60),
    tabel([rij(cel([p(run("Plaats:  ____________________________"), na=240), p(run("Datum:   ____________________________"))], S[0]),
               cel([p(run("Handtekening tekenbevoegde:"), na=240), p(run("____________________________"))], S[1]))], S),
    p(run("Leveringen, transacties, diensten geschieden en licentierechten worden verleend volgens de Algemene Voorwaarden van Icares B.V.", sz=14, i=True), voor=360),
    p(run("Met vriendelijke groet, «Medewerker», Icares B.V.", sz=16), voor=120),
]

body = (p(logo + run("Offerte «Product»", b=True, sz=32, kleur=ORANJE), na=200) + kop + "".join(org)
        + p(run("SAMENSTELLING", b=True, kleur=ORANJE), voor=240, na=60) + regels + p(na=60) + totalen + "".join(handtekening))
voet = p(run("Icares B.V.  ·  Schimmelt 26  ·  5611 ZX Eindhoven  ·  K.v.K. 18086033  ·  BTW-nummer NL8173.34.257.B01", sz=14, kleur="7F7F7F"), jc="center")

NS = ('xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" '
      'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" '
      'xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"')
sect = ('<w:sectPr><w:footerReference w:type="default" r:id="rIdVoet"/><w:pgSz w:w="11906" w:h="16838"/>'
        '<w:pgMar w:top="1417" w:right="1417" w:bottom="1417" w:left="1417" w:header="708" w:footer="500" w:gutter="0"/></w:sectPr>')
doc = f'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document {NS}><w:body>{body}{sect}</w:body></w:document>'
footer = f'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:ftr {NS}>{voet}</w:ftr>'
styles = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
          '<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Montserrat" w:hAnsi="Montserrat" w:eastAsia="Montserrat" w:cs="Montserrat"/><w:color w:val="2C2C2C"/><w:sz w:val="20"/><w:szCs w:val="20"/><w:lang w:val="nl-NL"/></w:rPr></w:rPrDefault>'
          '<w:pPrDefault><w:pPr><w:tabs><w:tab w:val="left" w:pos="1300"/></w:tabs><w:spacing w:after="60" w:line="264" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>'
          '<w:style w:type="paragraph" w:default="1" w:styleId="Standaard"><w:name w:val="Normal"/><w:pPr><w:tabs><w:tab w:val="left" w:pos="1300"/></w:tabs></w:pPr></w:style></w:styles>')
types = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
         '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/>'
         '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>'
         '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>'
         '<Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/></Types>')
rels = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>')
docrels = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
           '<Relationship Id="rIdStijl" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>'
           '<Relationship Id="rIdVoet" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/>'
           '<Relationship Id="rIdLogo" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/logo.png"/></Relationships>')
with zipfile.ZipFile(OUT, "w", zipfile.ZIP_DEFLATED) as z:
    z.writestr("[Content_Types].xml", types); z.writestr("_rels/.rels", rels); z.writestr("word/_rels/document.xml.rels", docrels)
    z.writestr("word/document.xml", doc); z.writestr("word/styles.xml", styles); z.writestr("word/footer1.xml", footer); z.writestr("word/media/logo.png", LOGO)
print("gemaakt:", OUT)
