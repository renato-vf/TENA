// Um gerador de PDF pequeno, sem bibliotecas: textos (com as fontes do Trifena dentro do arquivo), linhas,
// retângulos e desenhos. Existe porque o app da tela de início do iPhone não tem como garantir a impressão
// da página; o PDF pronto vai pelo menu de compartilhar.
//
// Medidas em pontos (1/72 de polegada), contadas a partir do canto de cima à esquerda, como numa página da web.
import { FONTES, type NomeFonte } from './fontes';

export const LARGURA = 595.28; // A4
export const ALTURA = 841.89;

// Windows-1252: a codificação de texto que todo leitor de PDF entende.
const ESPECIAIS: Record<string, number> = {
  '€': 0x80, '‚': 0x82, 'ƒ': 0x83, '„': 0x84, '…': 0x85, '†': 0x86, '‡': 0x87, 'ˆ': 0x88, '‰': 0x89, 'Š': 0x8a, '‹': 0x8b, 'Œ': 0x8c, 'Ž': 0x8e,
  '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '•': 0x95, '–': 0x96, '—': 0x97, '˜': 0x98, '™': 0x99, 'š': 0x9a, '›': 0x9b, 'œ': 0x9c, 'ž': 0x9e, 'Ÿ': 0x9f,
  '−': 0x96, '\u00a0': 0x20, '\u202f': 0x20, '\u2009': 0x20, '≈': 0x7e, '→': 0x9b,
};

function codigo(ch: string): number {
  const c = ESPECIAIS[ch] ?? ch.codePointAt(0)!;
  return (c >= 32 && c < 127) || (c >= 128 && c < 256) ? c : -1;
}

const tem = (c: number) => c >= 32 && FONTES.normal.larguras[c - 32] > 0;

/** Troca o que a fonte não tem por algo parecido, tira os emojis (os ícones das categorias) e usa um sinal de menos só. */
export function limpar(texto: string): string {
  let s = '';
  for (const ch of texto.normalize('NFC')) {
    if (tem(codigo(ch))) s += ch;
    else for (const x of ch.normalize('NFKD')) if (tem(codigo(x))) s += x;
  }
  return s.replace(/-(?=R\$)/g, '−').replace(/\s+/g, ' ').trim();
}

/** "R$ 10,00" não se separa no fim da linha: o espaço vira um que não quebra. */
export const juntarValores = (texto: string) => texto.replace(/R\$ (?=\d)/g, 'R$\u00a0');

export interface EstiloTexto {
  fonte?: NomeFonte;
  tam?: number;
  cor?: string;
  alinhar?: 'esquerda' | 'direita' | 'centro';
}

const n = (v: number) => String(Math.round(v * 1000) / 1000);
const cor = (hex: string) => [1, 3, 5].map((i) => n(parseInt(hex.slice(i, i + 2), 16) / 255)).join(' ');

/** Mistura uma cor com o branco (os PDFs não usam transparência: fica igual em qualquer leitor). */
export function clarear(hex: string, quanto: number): string {
  return `#${[1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * quanto + 255 * (1 - quanto)).toString(16).padStart(2, '0')).join('')}`;
}

function paraBytes(s: string): Uint8Array {
  const b = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i) & 0xff;
  return b;
}

/** Texto dentro de parênteses, com as letras em códigos de um byte. */
function literal(texto: string): string {
  let s = '(';
  for (const ch of texto) {
    const c = codigo(ch);
    if (c < 0) continue;
    if (c === 40 || c === 41 || c === 92) s += '\\';
    s += String.fromCharCode(c);
  }
  return `${s})`;
}

/** Título e autor vão em UTF-16, que aceita qualquer letra. */
function utf16(texto: string): string {
  let s = 'FEFF';
  for (let i = 0; i < texto.length; i++) s += texto.charCodeAt(i).toString(16).padStart(4, '0').toUpperCase();
  return `<${s}>`;
}

export class Pdf {
  private paginas: string[][] = [];
  private atual: string[] = [];

  novaPagina() {
    this.atual = [];
    this.paginas.push(this.atual);
  }

  get total() {
    return this.paginas.length;
  }

  /** Volta a escrever numa página pronta (rodapés, depois de saber quantas são). */
  irPara(pagina: number) {
    this.atual = this.paginas[pagina];
  }

  medir(texto: string, fonte: NomeFonte = 'normal', tam = 10): number {
    const { larguras } = FONTES[fonte];
    let w = 0;
    for (const ch of texto) {
      const c = codigo(ch);
      if (c >= 32) w += larguras[c - 32];
    }
    return (w * tam) / 1000;
  }

  /** Escreve uma linha; `y` é a base das letras. Devolve a largura. */
  texto(bruto: string, x: number, y: number, e: EstiloTexto = {}): number {
    const { fonte = 'normal', tam = 10, cor: c = '#17202b', alinhar = 'esquerda' } = e;
    const texto = limpar(bruto);
    if (!texto) return 0;
    const w = this.medir(texto, fonte, tam);
    const px = alinhar === 'direita' ? x - w : alinhar === 'centro' ? x - w / 2 : x;
    const f = { normal: 'F1', forte: 'F2', titulo: 'F3' }[fonte];
    this.atual.push(`BT ${cor(c)} rg /${f} ${n(tam)} Tf ${n(px)} ${n(ALTURA - y)} Td ${literal(texto)} Tj ET`);
    return w;
  }

  /** Corta com reticências o que não cabe na largura. */
  encurtar(bruto: string, largura: number, fonte: NomeFonte = 'normal', tam = 10): string {
    const texto = limpar(bruto);
    if (this.medir(texto, fonte, tam) <= largura) return texto;
    let s = texto;
    while (s && this.medir(`${s.trimEnd()}…`, fonte, tam) > largura) s = s.slice(0, -1);
    return `${s.trimEnd()}…`;
  }

  /** Quebra em linhas que cabem na largura. */
  quebrar(bruto: string, largura: number, fonte: NomeFonte = 'normal', tam = 10): string[] {
    const linhas: string[] = [];
    let linha = '';
    for (const palavra of juntarValores(limpar(bruto)).split(' ')) {
      const junto = linha ? `${linha} ${palavra}` : palavra;
      if (this.medir(junto, fonte, tam) <= largura) {
        linha = junto;
        continue;
      }
      if (linha) linhas.push(linha);
      linha = palavra;
      // Uma "palavra" maior que a linha (um código, um endereço): parte no meio.
      while (this.medir(linha, fonte, tam) > largura && linha.length > 1) {
        let k = linha.length - 1;
        while (k > 1 && this.medir(linha.slice(0, k), fonte, tam) > largura) k--;
        linhas.push(linha.slice(0, k));
        linha = linha.slice(k);
      }
    }
    if (linha) linhas.push(linha);
    return linhas;
  }

  linha(x1: number, y1: number, x2: number, y2: number, c = '#e1e6ed', espessura = 0.75, tracejado = '') {
    this.atual.push(`q ${cor(c)} RG ${n(espessura)} w ${tracejado ? `[${tracejado}] 0 d ` : ''}${n(x1)} ${n(ALTURA - y1)} m ${n(x2)} ${n(ALTURA - y2)} l S Q`);
  }

  /** Retângulo, com cantos redondos se `raio`. */
  caixa(x: number, y: number, w: number, h: number, o: { fundo?: string; borda?: string; espessura?: number; raio?: number }) {
    if (w <= 0 || h <= 0) return;
    const r = Math.min(o.raio ?? 0, w / 2, h / 2);
    const k = r * 0.4477; // quanto falta para a curva virar um quarto de círculo
    const d = r
      ? `M${x + r} ${y}L${x + w - r} ${y}C${x + w - k} ${y} ${x + w} ${y + k} ${x + w} ${y + r}L${x + w} ${y + h - r}C${x + w} ${y + h - k} ${x + w - k} ${y + h} ${x + w - r} ${y + h}`
        + `L${x + r} ${y + h}C${x + k} ${y + h} ${x} ${y + h - k} ${x} ${y + h - r}L${x} ${y + r}C${x} ${y + k} ${x + k} ${y} ${x + r} ${y}Z`
      : `M${x} ${y}L${x + w} ${y}L${x + w} ${y + h}L${x} ${y + h}Z`;
    this.desenho(d, { fundo: o.fundo, borda: o.borda, espessura: o.espessura });
  }

  circulo(cx: number, cy: number, r: number, fundo: string) {
    this.caixa(cx - r, cy - r, r * 2, r * 2, { fundo, raio: r });
  }

  /** Um caminho de SVG com M, L, H, V, C, Q e Z (letras maiúsculas), como os da marca. */
  desenho(d: string, o: { fundo?: string; borda?: string; espessura?: number; x?: number; y?: number; escala?: number; tracejado?: string }) {
    const s = o.escala ?? 1;
    const X = (v: number) => n((o.x ?? 0) + v * s);
    const Y = (v: number) => n(ALTURA - ((o.y ?? 0) + v * s));
    const partes: string[] = [];
    let [px, py, ix, iy] = [0, 0, 0, 0];
    for (const [, letra, resto] of d.matchAll(/([MLHVCQZ])([^MLHVCQZ]*)/g)) {
      const v = (resto.match(/-?(?:\d+\.?\d*|\.\d+)(?:e-?\d+)?/g) ?? []).map(Number);
      if (letra === 'Z') {
        partes.push('h');
        [px, py] = [ix, iy];
        continue;
      }
      const passo = { M: 2, L: 2, H: 1, V: 1, C: 6, Q: 4 }[letra as 'M'];
      for (let i = 0; i + passo <= v.length; i += passo) {
        const a = v.slice(i, i + passo);
        if (letra === 'H') a.push(py);
        if (letra === 'V') a.unshift(px);
        const [fx, fy] = a.slice(-2);
        if (letra === 'M' && i === 0) {
          partes.push(`${X(fx)} ${Y(fy)} m`);
          [ix, iy] = [fx, fy];
        } else if (letra === 'C') partes.push(`${X(a[0])} ${Y(a[1])} ${X(a[2])} ${Y(a[3])} ${X(fx)} ${Y(fy)} c`);
        else if (letra === 'Q') {
          const [cx, cy] = a;
          partes.push(`${X(px + (2 / 3) * (cx - px))} ${Y(py + (2 / 3) * (cy - py))} ${X(fx + (2 / 3) * (cx - fx))} ${Y(fy + (2 / 3) * (cy - fy))} ${X(fx)} ${Y(fy)} c`);
        } else partes.push(`${X(fx)} ${Y(fy)} l`);
        [px, py] = [fx, fy];
      }
    }
    const pinta = o.fundo && o.borda ? 'B' : o.fundo ? 'f' : 'S';
    this.atual.push(
      `q ${o.fundo ? `${cor(o.fundo)} rg ` : ''}${o.borda ? `${cor(o.borda)} RG ${n(o.espessura ?? 0.75)} w 1 j 1 J ` : ''}${o.tracejado ? `[${o.tracejado}] 0 d ` : ''}${partes.join(' ')} ${pinta} Q`,
    );
  }

  /** Monta o arquivo. */
  bytes(info: { titulo: string; autor?: string }): Uint8Array {
    const objetos: (string | Uint8Array[])[] = [];
    const novo = (o: string | Uint8Array[] = '') => objetos.push(o); // devolve o número do objeto
    const catalogo = novo();
    const arvore = novo();
    const fontes = (['normal', 'forte', 'titulo'] as const).map((k) => {
      const f = FONTES[k];
      const dados = Uint8Array.from(atob(f.dados), (c) => c.charCodeAt(0));
      const arquivo = novo([paraBytes(`<< /Length ${dados.length} /Length1 ${f.tamanho} /Filter /FlateDecode >>\nstream\n`), dados, paraBytes('\nendstream')]);
      const desc = novo(
        `<< /Type /FontDescriptor /FontName /${f.nome} /Flags 32 /FontBBox [${f.caixa.join(' ')}] /ItalicAngle 0 /Ascent ${f.sobe} /Descent ${f.desce} /CapHeight ${f.maiuscula} /StemV ${k === 'normal' ? 80 : 130} /FontFile2 ${arquivo} 0 R >>`,
      );
      return novo(
        `<< /Type /Font /Subtype /TrueType /BaseFont /${f.nome} /FirstChar 32 /LastChar 255 /Widths [${f.larguras.join(' ')}] /FontDescriptor ${desc} 0 R /Encoding /WinAnsiEncoding >>`,
      );
    });
    const recursos = novo(`<< /Font << ${fontes.map((id, i) => `/F${i + 1} ${id} 0 R`).join(' ')} >> >>`);
    const filhos = this.paginas.map((ops) => {
      const corpo = paraBytes(ops.join('\n'));
      const conteudo = novo([paraBytes(`<< /Length ${corpo.length} >>\nstream\n`), corpo, paraBytes('\nendstream')]);
      return novo(`<< /Type /Page /Parent ${arvore} 0 R /MediaBox [0 0 ${LARGURA} ${ALTURA}] /Resources ${recursos} 0 R /Contents ${conteudo} 0 R >>`);
    });
    const d = new Date();
    const p = (v: number) => String(v).padStart(2, '0');
    const data = `D:${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
    const sobre = novo(`<< /Title ${utf16(info.titulo)}${info.autor ? ` /Author ${utf16(info.autor)}` : ''} /Creator (Trifena) /Producer (Trifena) /CreationDate (${data}) >>`);
    objetos[catalogo - 1] = `<< /Type /Catalog /Pages ${arvore} 0 R /Lang (pt-BR) /ViewerPreferences << /DisplayDocTitle true >> >>`;
    objetos[arvore - 1] = `<< /Type /Pages /Count ${filhos.length} /Kids [${filhos.map((id) => `${id} 0 R`).join(' ')}] >>`;

    const pedacos: Uint8Array[] = [paraBytes('%PDF-1.7\n%\xe2\xe3\xcf\xd3\n')];
    let pos = pedacos[0].length;
    const por = (b: Uint8Array) => {
      pedacos.push(b);
      pos += b.length;
    };
    const onde: number[] = [];
    objetos.forEach((o, i) => {
      onde.push(pos);
      por(paraBytes(`${i + 1} 0 obj\n`));
      if (typeof o === 'string') por(paraBytes(o));
      else o.forEach(por);
      por(paraBytes('\nendobj\n'));
    });
    const xref = pos;
    por(paraBytes(`xref\n0 ${objetos.length + 1}\n0000000000 65535 f \n${onde.map((x) => `${String(x).padStart(10, '0')} 00000 n \n`).join('')}`));
    por(paraBytes(`trailer\n<< /Size ${objetos.length + 1} /Root ${catalogo} 0 R /Info ${sobre} 0 R >>\nstartxref\n${xref}\n%%EOF\n`));
    const tudo = new Uint8Array(pos);
    let k = 0;
    for (const b of pedacos) {
      tudo.set(b, k);
      k += b.length;
    }
    return tudo;
  }
}
