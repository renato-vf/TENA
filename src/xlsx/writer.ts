// Gerador de arquivos .xlsx (Excel) sem dependências: monta os XML da planilha,
// com formatação (moeda, datas, cores) e fórmulas, e empacota num ZIP.

// ---------- ZIP (sem compressão) ----------
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function zip(files: { name: string; data: Uint8Array }[]): Uint8Array {
  const enc = new TextEncoder();
  const now = new Date();
  const dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | Math.floor(now.getSeconds() / 2);
  const dosDate = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const f of files) {
    const name = enc.encode(f.name);
    const crc = crc32(f.data);
    const size = f.data.length;
    const local = new Uint8Array(30 + name.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true);
    lv.setUint16(8, 0, true);
    lv.setUint16(10, dosTime, true);
    lv.setUint16(12, dosDate, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, size, true);
    lv.setUint32(22, size, true);
    lv.setUint16(26, name.length, true);
    lv.setUint16(28, 0, true);
    local.set(name, 30);
    parts.push(local, f.data);
    const cen = new Uint8Array(46 + name.length);
    const cv = new DataView(cen.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, dosTime, true);
    cv.setUint16(14, dosDate, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, size, true);
    cv.setUint32(24, size, true);
    cv.setUint16(28, name.length, true);
    cv.setUint32(42, offset, true);
    cen.set(name, 46);
    central.push(cen);
    offset += local.length + size;
  }
  const centralSize = central.reduce((s, c) => s + c.length, 0);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  const total = offset + centralSize + end.length;
  const out = new Uint8Array(total);
  let p = 0;
  for (const part of [...parts, ...central, end]) {
    out.set(part, p);
    p += part.length;
  }
  return out;
}

// ---------- modelo da planilha ----------
export interface Estilo {
  negrito?: boolean;
  italico?: boolean;
  tamanho?: number;
  corFonte?: string; // '#rrggbb'
  fundo?: string; // '#rrggbb'
  formato?: 'moeda' | 'data' | 'inteiro' | 'texto';
  borda?: boolean;
  alinhar?: 'left' | 'center' | 'right';
  quebrar?: boolean;
}

export type Valor = string | number | null | { formula: string; valor?: number };

export interface Celula {
  v: Valor;
  e?: Estilo;
}

export interface Aba {
  nome: string;
  linhas: (Celula | null)[][];
  larguras?: number[];
  mesclar?: string[];
  congelarLinhas?: number;
  filtro?: string;
  corAba?: string;
}

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');

export function colLetra(i: number): string {
  let s = '';
  let n = i + 1;
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

export function ref(linha: number, coluna: number): string {
  return `${colLetra(coluna)}${linha + 1}`;
}

/** 'AAAA-MM-DD' → número de série de data do Excel. */
export function dataExcel(iso: string): number {
  const [y, m, d] = iso.split('-').map(Number);
  return (Date.UTC(y, m - 1, d) - Date.UTC(1899, 11, 30)) / 86400000;
}

const argb = (hex: string) => `FF${hex.replace('#', '').toUpperCase().padStart(6, '0').slice(0, 6)}`;

class Estilos {
  fonts: string[] = ['<font><sz val="11"/><color theme="1"/><name val="Calibri"/><family val="2"/><scheme val="minor"/></font>'];
  fills: string[] = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>'];
  borders: string[] = [
    '<border><left/><right/><top/><bottom/><diagonal/></border>',
    '<border><left style="thin"><color rgb="FFD7DCE3"/></left><right style="thin"><color rgb="FFD7DCE3"/></right><top style="thin"><color rgb="FFD7DCE3"/></top><bottom style="thin"><color rgb="FFD7DCE3"/></bottom><diagonal/></border>',
  ];
  xfs: string[] = ['<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'];
  private cache = new Map<string, number>();

  private idx(lista: string[], xml: string): number {
    const i = lista.indexOf(xml);
    if (i >= 0) return i;
    lista.push(xml);
    return lista.length - 1;
  }

  id(e?: Estilo): number {
    if (!e) return 0;
    const chave = JSON.stringify(e);
    const hit = this.cache.get(chave);
    if (hit !== undefined) return hit;
    const font = `<font>${e.negrito ? '<b/>' : ''}${e.italico ? '<i/>' : ''}<sz val="${e.tamanho ?? 11}"/>${
      e.corFonte ? `<color rgb="${argb(e.corFonte)}"/>` : '<color theme="1"/>'
    }<name val="Calibri"/><family val="2"/><scheme val="minor"/></font>`;
    const fontId = this.idx(this.fonts, font);
    const fillId = e.fundo
      ? this.idx(this.fills, `<fill><patternFill patternType="solid"><fgColor rgb="${argb(e.fundo)}"/><bgColor indexed="64"/></patternFill></fill>`)
      : 0;
    const borderId = e.borda ? 1 : 0;
    const numFmtId = e.formato === 'moeda' ? 164 : e.formato === 'data' ? 165 : e.formato === 'inteiro' ? 1 : e.formato === 'texto' ? 49 : 0;
    const align = e.alinhar || e.quebrar
      ? `<alignment${e.alinhar ? ` horizontal="${e.alinhar}"` : ''} vertical="center"${e.quebrar ? ' wrapText="1"' : ''}/>`
      : '';
    const xf = `<xf numFmtId="${numFmtId}" fontId="${fontId}" fillId="${fillId}" borderId="${borderId}" xfId="0"${
      numFmtId ? ' applyNumberFormat="1"' : ''
    } applyFont="1"${fillId ? ' applyFill="1"' : ''}${borderId ? ' applyBorder="1"' : ''}${align ? ' applyAlignment="1">' + align + '</xf>' : '/>'}`;
    const id = this.idx(this.xfs, xf);
    this.cache.set(chave, id);
    return id;
  }

  xml(): string {
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="2"><numFmt numFmtId="164" formatCode="&quot;R$&quot;\\ #,##0.00;[Red]\\-&quot;R$&quot;\\ #,##0.00"/><numFmt numFmtId="165" formatCode="dd/mm/yyyy"/></numFmts>
<fonts count="${this.fonts.length}">${this.fonts.join('')}</fonts>
<fills count="${this.fills.length}">${this.fills.join('')}</fills>
<borders count="${this.borders.length}">${this.borders.join('')}</borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="${this.xfs.length}">${this.xfs.join('')}</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;
  }
}

function nomeAbaValido(nome: string, usados: Set<string>): string {
  let base = nome.replace(/[\\/?*[\]:]/g, ' ').trim().slice(0, 31) || 'Planilha';
  let n = 2;
  let final = base;
  while (usados.has(final.toLowerCase())) {
    const suf = ` (${n++})`;
    final = base.slice(0, 31 - suf.length) + suf;
  }
  usados.add(final.toLowerCase());
  return final;
}

function abaXml(aba: Aba, estilos: Estilos): string {
  const linhas: string[] = [];
  let maxCol = 0;
  aba.linhas.forEach((linha, r) => {
    const cels: string[] = [];
    linha.forEach((cel, c) => {
      if (!cel) return;
      maxCol = Math.max(maxCol, c);
      const s = estilos.id(cel.e);
      const sAttr = s ? ` s="${s}"` : '';
      const rf = ref(r, c);
      const v = cel.v;
      if (v === null || v === undefined || v === '') {
        if (s) cels.push(`<c r="${rf}"${sAttr}/>`);
      } else if (typeof v === 'number') {
        cels.push(`<c r="${rf}"${sAttr}><v>${Number.isFinite(v) ? v : 0}</v></c>`);
      } else if (typeof v === 'string') {
        cels.push(`<c r="${rf}"${sAttr} t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>`);
      } else {
        const cache = v.valor !== undefined && Number.isFinite(v.valor) ? `<v>${v.valor}</v>` : '';
        cels.push(`<c r="${rf}"${sAttr}><f>${esc(v.formula)}</f>${cache}</c>`);
      }
    });
    if (cels.length) linhas.push(`<row r="${r + 1}">${cels.join('')}</row>`);
  });
  const dim = `A1:${ref(Math.max(0, aba.linhas.length - 1), maxCol)}`;
  const cols = aba.larguras?.length
    ? `<cols>${aba.larguras.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>`
    : '';
  const pane = aba.congelarLinhas
    ? `<pane ySplit="${aba.congelarLinhas}" topLeftCell="A${aba.congelarLinhas + 1}" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A${aba.congelarLinhas + 1}" sqref="A${aba.congelarLinhas + 1}"/>`
    : '';
  const merges = aba.mesclar?.length ? `<mergeCells count="${aba.mesclar.length}">${aba.mesclar.map((m) => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>` : '';
  const filtro = aba.filtro ? `<autoFilter ref="${aba.filtro}"/>` : '';
  const tab = `<sheetPr>${aba.corAba ? `<tabColor rgb="${argb(aba.corAba)}"/>` : ''}<pageSetUpPr fitToPage="1"/></sheetPr>`;
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
${tab}<dimension ref="${dim}"/><sheetViews><sheetView workbookViewId="0" showGridLines="0">${pane}</sheetView></sheetViews>
<sheetFormatPr defaultRowHeight="15"/>${cols}<sheetData>${linhas.join('')}</sheetData>${filtro}${merges}
<pageMargins left="0.5" right="0.5" top="0.6" bottom="0.6" header="0.3" footer="0.3"/>
<pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/>
</worksheet>`;
}

export function gerarXlsx(abas: Aba[]): Uint8Array {
  const enc = new TextEncoder();
  const estilos = new Estilos();
  const usados = new Set<string>();
  const nomes = abas.map((a) => nomeAbaValido(a.nome, usados));
  const sheetsXml = abas.map((a) => abaXml(a, estilos));
  const workbook = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<bookViews><workbookView activeTab="0"/></bookViews>
<sheets>${nomes.map((n, i) => `<sheet name="${esc(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets>
<calcPr calcId="191029" fullCalcOnLoad="1"/>
</workbook>`;
  const wbRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${abas
    .map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`)
    .join('')}<Relationship Id="rId${abas.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`;
  const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`;
  const agora = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
  const core = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:creator>Trifena</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${agora}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${agora}</dcterms:modified></cp:coreProperties>`;
  const tipos = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${abas
    .map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`)
    .join('')}<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`;
  const arquivos = [
    { name: '[Content_Types].xml', data: enc.encode(tipos) },
    { name: '_rels/.rels', data: enc.encode(rels) },
    { name: 'docProps/core.xml', data: enc.encode(core) },
    { name: 'xl/workbook.xml', data: enc.encode(workbook) },
    { name: 'xl/_rels/workbook.xml.rels', data: enc.encode(wbRels) },
    ...sheetsXml.map((x, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data: enc.encode(x) })),
    { name: 'xl/styles.xml', data: enc.encode(estilos.xml()) },
  ];
  return zip(arquivos);
}
