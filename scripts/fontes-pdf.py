"""Prepara as fontes dos PDFs que o celular gera (src/pdf/fontes.ts).

Tira das fontes do app só as letras do português (codificação WinAnsi), num peso fixo, com os
algarismos de mesma largura (as colunas de valores ficam alinhadas). Só é preciso rodar de novo se as
fontes mudarem:  python3 scripts/fontes-pdf.py   (precisa de fonttools e brotli)"""
import base64, io, os, zlib
from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

RAIZ = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
DE = os.path.join(RAIZ, 'node_modules', '@fontsource-variable')
SANS = os.path.join(DE, 'instrument-sans', 'files', 'instrument-sans-latin-standard-normal.woff2')
TITULO = os.path.join(DE, 'bricolage-grotesque', 'files', 'bricolage-grotesque-latin-opsz-normal.woff2')
CODIGOS = [c for c in range(32, 256) if c not in (0x7F, 0x81, 0x8D, 0x8F, 0x90, 0x9D)]
UNICODE = {c: ord(bytes([c]).decode('cp1252')) for c in CODIGOS}

def preparar(caminho, eixos, nome):
    f = TTFont(caminho)
    f = instancer.instantiateVariableFont(f, eixos, inplace=False)
    # algarismos tabulares: troca os números comuns pelos de mesma largura
    trocas = {}
    gsub = f['GSUB'].table
    for r in gsub.FeatureList.FeatureRecord:
        if r.FeatureTag == 'tnum':
            for i in r.Feature.LookupListIndex:
                for st in gsub.LookupList.Lookup[i].SubTable:
                    st = getattr(st, 'ExtSubTable', st)
                    trocas.update(getattr(st, 'mapping', {}))
    for t in f['cmap'].tables:
        if t.isUnicode():
            for u, g in list(t.cmap.items()):
                if g in trocas: t.cmap[u] = trocas[g]
    o = subset.Options()
    o.layout_features = []; o.hinting = False; o.notdef_outline = True; o.name_IDs = [1, 2, 4, 6, 13, 14]
    o.drop_tables += ['GSUB', 'GPOS', 'GDEF', 'STAT', 'DSIG', 'gasp', 'prep']; o.legacy_cmap = False; o.symbol_cmap = False
    s = subset.Subsetter(o); s.populate(unicodes=list(UNICODE.values())); s.subset(f)
    b = io.BytesIO(); f.flavor = None; f.save(b); ttf = b.getvalue()
    cmap, hmtx, upm = f.getBestCmap(), f['hmtx'], f['head'].unitsPerEm
    larguras = [round(hmtx[cmap[UNICODE[c]]][0] * 1000 / upm) if c in UNICODE and UNICODE[c] in cmap else 0 for c in range(32, 256)]
    k = 1000 / upm
    h, os2 = f['head'], f['OS/2']
    print(nome, len(ttf), 'bytes,', len(zlib.compress(ttf, 9)), 'comprimida,', 'faltam', [chr(UNICODE[c]) for c in CODIGOS if UNICODE[c] not in cmap])
    return dict(nome=nome, larguras=larguras, caixa=[round(x * k) for x in (h.xMin, h.yMin, h.xMax, h.yMax)], sobe=round(f['hhea'].ascent * k),
                desce=round(f['hhea'].descent * k), maiuscula=round(getattr(os2, 'sCapHeight', 700) * k), tamanho=len(ttf),
                dados=base64.b64encode(zlib.compress(ttf, 9)).decode())

FONTES = {
    'normal': preparar(SANS, {'wdth': 100, 'wght': 420}, 'TENAPD+InstrumentSans-Regular'),
    'forte': preparar(SANS, {'wdth': 100, 'wght': 660}, 'TENAPD+InstrumentSans-SemiBold'),
    'titulo': preparar(TITULO, {'opsz': 28, 'wght': 700}, 'TENAPD+BricolageGrotesque-Bold'),
}
with open(os.path.join(RAIZ, 'src', 'pdf', 'fontes.ts'), 'w', encoding='utf-8') as s:
    s.write('// Gerado por scripts/fontes-pdf.py (não edite). Instrument Sans e Bricolage Grotesque, licença SIL OFL 1.1,\n'
            '// só com as letras do português, já comprimidas (zlib) do jeito que o PDF guarda.\n'
            'export interface FontePdf { nome: string; larguras: number[]; caixa: number[]; sobe: number; desce: number; maiuscula: number; tamanho: number; dados: string }\n\n'
            "export type NomeFonte = 'normal' | 'forte' | 'titulo';\n\nexport const FONTES: Record<NomeFonte, FontePdf> = {\n")
    for k, f in FONTES.items():
        s.write(f"  {k}: {{\n    nome: '{f['nome']}', sobe: {f['sobe']}, desce: {f['desce']}, maiuscula: {f['maiuscula']}, tamanho: {f['tamanho']}, caixa: {f['caixa']},\n"
                f"    larguras: {f['larguras']},\n    dados: '{f['dados']}',\n  }},\n")
    s.write('};\n')
