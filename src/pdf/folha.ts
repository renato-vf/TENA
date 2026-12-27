// Peças para montar um documento em PDF: folhas com margens e rodapé, títulos, quadros de números,
// tabelas que continuam na página seguinte, barras e gráficos. As cores são as do Trifena no papel.
import { ALTURA, clarear, juntarValores, LARGURA, Pdf, type EstiloTexto } from './escritor';
import type { NomeFonte } from './fontes';
import { escala, fmtCompacto } from '../ui/charts';
import { FOLHA, FOLHINHA, HASTE, PALAVRA } from '../ui/marca';
import { fmtBRL, monthShort } from '../lib/format';
import type { PontoDia } from '../db/calc';

export const C = {
  texto: '#0b2f37', titulo: '#003d50', suave: '#4a626b', fraco: '#74888f', linha: '#dfe8e4', fundo: '#f3f7f5',
  destaque: '#02505b', verde: '#087446', vermelho: '#bf2d28', folha: '#1cc671', aviso: '#8f4f00',
};

const MARGEM = 42;
export const ESQ = MARGEM;
export const DIR = LARGURA - MARGEM;
export const LARG = LARGURA - 2 * MARGEM;
const FIM = ALTURA - 50; // dali para baixo é o rodapé

export interface Coluna {
  titulo: string;
  larg: number;
  direita?: boolean;
  /** O texto quebra em mais de uma linha (as outras colunas cortam com reticências). */
  quebra?: boolean;
}

export interface Celula {
  t: string;
  cor?: string;
  fonte?: NomeFonte;
  /** Complemento mais claro, na mesma linha se couber; senão, embaixo. */
  extra?: string;
}

export class Folha {
  readonly pdf = new Pdf();
  y = 0;

  constructor() {
    this.nova();
  }

  nova() {
    this.pdf.novaPagina();
    this.y = MARGEM;
  }

  /** Vai para a página seguinte se não couber. Diz se foi. */
  garantir(altura: number): boolean {
    if (this.y + altura <= FIM) return false;
    this.nova();
    return true;
  }

  espaco(h: number) {
    this.y += h;
  }

  /** A marca do Trifena no alto da primeira página. */
  marca() {
    const s = 27 / 41;
    this.pdf.desenho(FOLHA, { fundo: C.folha, x: ESQ - 13 * s, y: this.y - 13 * s, escala: s });
    this.pdf.desenho(HASTE, { fundo: C.titulo, x: ESQ - 13 * s, y: this.y - 13 * s, escala: s });
    const p = 16 / 725;
    this.pdf.desenho(PALAVRA, { fundo: C.titulo, borda: C.titulo, espessura: 0.35, x: ESQ + 33, y: this.y + 5 + 710 * p, escala: p });
    this.pdf.desenho(FOLHINHA, { fundo: C.folha, x: ESQ + 33, y: this.y + 5 + 710 * p, escala: p });
    this.y += 27 + 24;
  }

  /** Um parágrafo, quebrado na largura. */
  paragrafo(texto: string, e: EstiloTexto & { largura?: number; x?: number; entrelinha?: number } = {}) {
    const { tam = 10, fonte = 'normal', x = ESQ, largura = LARG, entrelinha = 1.42 } = e;
    for (const linha of this.pdf.quebrar(texto, largura, fonte, tam)) {
      this.garantir(tam * entrelinha);
      this.pdf.texto(linha, x, this.y + tam * 0.96, { ...e, tam, fonte, cor: e.cor ?? C.texto });
      this.y += tam * entrelinha;
    }
  }

  /** Parágrafo com partes em destaque: "Você começou com **R$ 10** e terminou…". O destaque não quebra no meio. */
  rico(texto: string, o: { tam?: number; largura?: number; x?: number; entrelinha?: number; cor?: string } = {}) {
    const { tam = 10, largura = LARG, x = ESQ, entrelinha = 1.5, cor = C.texto } = o;
    const pedacos: { t: string; fonte: NomeFonte; vao: boolean }[] = [];
    let vao = false;
    juntarValores(texto.replace(/\u00a0/g, ' ')).split('**').forEach((parte, i) => {
      const forte = i % 2 === 1;
      if (/^\s/.test(parte)) vao = true;
      for (const t of forte ? [parte.trim()] : parte.trim().split(/[ \n]+/)) {
        if (!t) continue;
        pedacos.push({ t, fonte: forte ? 'forte' : 'normal', vao });
        vao = true;
      }
      vao = /\s$/.test(parte);
    });
    const espaco = this.pdf.medir(' ', 'normal', tam);
    let px = x;
    this.garantir(tam * entrelinha);
    for (const p of pedacos) {
      const w = this.pdf.medir(p.t, p.fonte, tam);
      let antes = p.vao && px > x ? espaco : 0;
      if (px + antes + w > x + largura && px > x && p.vao) {
        this.y += tam * entrelinha;
        this.garantir(tam * entrelinha);
        px = x;
        antes = 0;
      }
      this.pdf.texto(p.t, px + antes, this.y + tam * 0.96, { fonte: p.fonte, tam, cor });
      px += antes + w;
    }
    this.y += tam * entrelinha;
  }

  titulo(texto: string, tam = 24) {
    for (const linha of this.pdf.quebrar(texto, LARG, 'titulo', tam)) {
      this.garantir(tam * 1.15);
      this.pdf.texto(linha, ESQ, this.y + tam * 0.86, { fonte: 'titulo', tam, cor: C.titulo });
      this.y += tam * 1.15;
    }
  }

  /** Título de uma parte, com o traço verde embaixo. */
  parte(texto: string) {
    this.titulo(texto, 18);
    this.pdf.caixa(ESQ, this.y + 5, 34, 2.4, { fundo: C.folha, raio: 1.2 });
    this.y += 20;
  }

  subtitulo(texto: string, o: { x?: number; largura?: number; direita?: string; reserva?: number } = {}) {
    this.garantir(o.reserva ?? 60);
    const x = o.x ?? ESQ;
    this.pdf.texto(texto, x, this.y + 11, { fonte: 'titulo', tam: 12.5, cor: C.titulo });
    if (o.direita) this.pdf.texto(o.direita, x + (o.largura ?? LARG), this.y + 11, { tam: 8.5, cor: C.fraco, alinhar: 'direita' });
    this.y += 21;
  }

  /** Quadros de números lado a lado. */
  quadros(itens: { r: string; v: number | string; d?: string; cor?: string; destaque?: boolean }[]) {
    const vao = 8;
    const w = (LARG - vao * (itens.length - 1)) / itens.length;
    const h = itens.some((i) => i.d) ? 58 : 46;
    this.garantir(h);
    itens.forEach((i, k) => {
      const x = ESQ + k * (w + vao);
      const valor = typeof i.v === 'number' ? fmtBRL(i.v) : i.v;
      let tam = 15;
      while (this.pdf.medir(valor, 'titulo', tam) > w - 20 && tam > 9) tam -= 0.5;
      this.pdf.caixa(x, this.y, w, h, i.destaque ? { fundo: clarear(C.destaque, 0.08), borda: clarear(C.destaque, 0.22), raio: 9 } : { fundo: '#ffffff', borda: C.linha, raio: 9 });
      this.pdf.texto(this.pdf.encurtar(i.r, w - 20, 'normal', 8.5), x + 10, this.y + 15.5, { tam: 8.5, cor: C.suave });
      this.pdf.texto(valor, x + 10, this.y + 33, { fonte: 'titulo', tam, cor: i.cor ?? C.titulo });
      if (i.d) this.pdf.texto(this.pdf.encurtar(i.d, w - 20, 'normal', 8), x + 10, this.y + 47, { tam: 8, cor: C.fraco });
    });
    this.y += h;
  }

  /** Tabela que continua na página seguinte, repetindo o cabeçalho. */
  tabela(colunas: Coluna[], linhas: Celula[][], o: { x?: number; tam?: number; total?: Celula[]; semCabecalho?: boolean } = {}) {
    const x0 = o.x ?? ESQ;
    const tam = o.tam ?? 9;
    const largura = colunas.reduce((s, c) => s + c.larg, 0);
    const alta = tam * 1.3;
    const cabecalho = () => {
      if (o.semCabecalho) return;
      let x = x0;
      for (const c of colunas) {
        this.pdf.texto(c.titulo, c.direita ? x + c.larg : x, this.y + 8.5, { fonte: 'forte', tam: 8, cor: C.suave, alinhar: c.direita ? 'direita' : 'esquerda' });
        x += c.larg;
      }
      this.y += 14;
      this.pdf.linha(x0, this.y, x0 + largura, this.y, '#c5d2cd', 0.8);
    };
    const desenhar = (linha: Celula[], total = false) => {
      const partes = linha.map((cel, i) => {
        const c = colunas[i];
        const fonte = cel.fonte ?? (total ? 'forte' : 'normal');
        const cabe = c.larg - (c.direita ? 5 : 8);
        // Valores nunca são cortados: um número grande demais para a coluna diminui um pouco.
        let corpo = tam;
        if (c.direita) while (corpo > 5 && this.pdf.medir(cel.t, fonte, corpo) > cabe) corpo -= 0.25;
        const textos = c.quebra ? this.pdf.quebrar(cel.t, cabe, fonte, tam) : [c.direita ? cel.t : this.pdf.encurtar(cel.t, cabe, fonte, tam)];
        const extra = cel.extra ?? '';
        const naLinha = !!extra && this.pdf.medir(`${textos[textos.length - 1]}  ${extra}`, fonte, tam) <= cabe;
        return { textos, extra: naLinha ? extra : '', embaixo: extra && !naLinha ? this.pdf.encurtar(extra, cabe, 'normal', tam - 0.5) : '', fonte, corpo };
      });
      const n = Math.max(1, ...partes.map((p) => p.textos.length + (p.embaixo ? 1 : 0)));
      const h = n * alta + tam * 0.72;
      if (this.garantir(h)) cabecalho();
      if (total) this.pdf.caixa(x0 - 6, this.y, largura + 12, h, { fundo: C.fundo, raio: 5 });
      let x = x0;
      partes.forEach((p, i) => {
        const c = colunas[i];
        const cor = linha[i].cor ?? C.texto;
        let y = this.y + tam * 0.36 + alta * 0.78;
        p.textos.forEach((t) => {
          const w = this.pdf.texto(t, c.direita ? x + c.larg : x, y, { fonte: p.fonte, tam: p.corpo, cor, alinhar: c.direita ? 'direita' : 'esquerda' });
          if (p.extra && t === p.textos[p.textos.length - 1]) this.pdf.texto(p.extra, x + w + 5, y, { tam: tam - 0.5, cor: C.fraco });
          y += alta;
        });
        if (p.embaixo) this.pdf.texto(p.embaixo, x, y, { tam: tam - 0.5, cor: C.fraco });
        x += c.larg;
      });
      this.y += h;
      if (!total) this.pdf.linha(x0, this.y, x0 + largura, this.y, '#e9efec', 0.6);
    };
    this.garantir(alta * 2 + 20);
    cabecalho();
    linhas.forEach((l) => desenhar(l));
    if (o.total) desenhar(o.total, true);
    this.y += 4;
  }

  /** Nome, barra e valor (gastos por categoria). */
  barras(itens: { nome: string; cor: string; valor: number; texto: string; pct?: string; alerta?: boolean; parte?: number }[], o: { x?: number; largura?: number } = {}) {
    const x = o.x ?? ESQ;
    const largura = o.largura ?? LARG;
    const max = Math.max(1, ...itens.map((i) => i.valor));
    const wNome = 132;
    const wTexto = Math.max(64, ...itens.map((i) => this.pdf.medir(i.texto, 'normal', 9))) + 8;
    const wPct = itens.some((i) => i.pct) ? 34 : 0;
    const trilho = largura - wNome - wTexto - wPct - 10;
    for (const i of itens) {
      this.garantir(18);
      this.pdf.texto(this.pdf.encurtar(i.nome, wNome - 8, 'normal', 9), x, this.y + 10, { tam: 9, cor: C.texto });
      this.pdf.caixa(x + wNome, this.y + 4, trilho, 6.5, { fundo: '#ecf1ef', raio: 3.25 });
      const w = trilho * Math.min(1, Math.max(0, i.parte ?? i.valor / max));
      if (w > 0) this.pdf.caixa(x + wNome, this.y + 4, Math.max(w, 6.5), 6.5, { fundo: i.alerta ? C.vermelho : i.cor, raio: 3.25 });
      this.pdf.texto(i.texto, x + largura - wPct, this.y + 10, { tam: 9, cor: i.alerta ? C.vermelho : C.texto, alinhar: 'direita' });
      if (i.pct) this.pdf.texto(i.pct, x + largura, this.y + 10, { tam: 8.5, cor: C.fraco, alinhar: 'direita' });
      this.y += 18;
    }
  }

  // ---------- gráficos ----------

  private eixo(x: number, w: number, topo: number, base: number, ticks: number[], Y: (v: number) => number) {
    const x0 = x + Math.max(...ticks.map((t) => this.pdf.medir(fmtCompacto(t), 'normal', 7.5))) + 7;
    for (const t of ticks) {
      this.pdf.linha(x0, Y(t), x + w, Y(t), t === 0 ? '#aebfb9' : '#e9efec', t === 0 ? 0.9 : 0.6);
      this.pdf.texto(fmtCompacto(t), x0 - 5, Y(t) + 2.6, { tam: 7.5, cor: C.fraco, alinhar: 'direita' });
    }
    return { x0, topo, base };
  }

  /** Saldo do fim de cada dia do mês: até hoje em linha cheia, dali em diante tracejado. */
  graficoSaldo(pontos: PontoDia[], hoje: string, margem?: number) {
    const h = 150;
    this.garantir(h + 8);
    const topo = this.y + 6;
    const base = this.y + h - 14;
    const valores = pontos.map((p) => p.saldo);
    const min = Math.min(...valores, margem ?? Infinity);
    const max = Math.max(...valores);
    const { lo, hi, ticks } = escala(min, max, 4, min <= 0 || min < max * 0.35);
    const Y = (v: number) => base - ((v - lo) / (hi - lo)) * (base - topo);
    const { x0 } = this.eixo(ESQ, LARG, topo, base, ticks, Y);
    const dx = (DIR - x0) / pontos.length;
    const X = (i: number) => x0 + i * dx;
    const degraus = (de: number, ate: number) => {
      let d = `M${X(de)} ${Y(pontos[de].saldo)}`;
      for (let i = de; i < ate; i++) d += `L${X(i + 1)} ${Y(pontos[i].saldo)}${i + 1 < ate ? `L${X(i + 1)} ${Y(pontos[i + 1].saldo)}` : ''}`;
      return d;
    };
    const iHoje = pontos.findIndex((p) => p.data === hoje);
    const corte = iHoje >= 0 ? iHoje : pontos[0].data > hoje ? 0 : pontos.length;
    const zero = Math.min(base, Math.max(topo, Y(Math.max(lo, 0))));
    pontos.forEach((p, i) => {
      const [a, b] = [Math.min(Y(p.saldo), zero), Math.max(Y(p.saldo), zero)];
      this.pdf.caixa(X(i), a, dx + 0.15, b - a, { fundo: p.saldo < 0 ? '#fbe3e1' : i < corte ? '#e3eeec' : '#f1f6f5' });
    });
    if (margem) this.pdf.linha(x0, Y(margem), DIR, Y(margem), '#d9a24a', 0.8, '4 3');
    if (iHoje >= 0) {
      this.pdf.linha(X(iHoje), topo, X(iHoje), base, C.fraco, 0.6, '1.5 2');
      const fim = iHoje > pontos.length - 4;
      this.pdf.texto('hoje', X(iHoje) + (fim ? -3 : 3), topo + 7, { fonte: 'forte', tam: 7.5, cor: C.suave, alinhar: fim ? 'direita' : 'esquerda' });
    }
    if (corte > 0) this.pdf.desenho(degraus(0, corte), { borda: C.destaque, espessura: 1.5 });
    if (corte < pontos.length) {
      const liga = corte > 0 ? `M${X(corte)} ${Y(pontos[corte - 1].saldo)}L${X(corte)} ${Y(pontos[corte].saldo)}` : '';
      this.pdf.desenho(liga + degraus(corte, pontos.length), { borda: C.destaque, espessura: 1.2, tracejado: '3 2.6' });
    }
    const fim = pontos[pontos.length - 1];
    this.pdf.circulo(X(pontos.length - 1) + dx / 2, Y(fim.saldo), 2.6, fim.saldo < 0 ? C.vermelho : C.verde);
    for (const p of pontos) {
      if (p.dia === 1 || p.dia % 5 === 0) this.pdf.texto(String(p.dia), X(p.dia - 1) + dx / 2, base + 11, { tam: 7.5, cor: C.fraco, alinhar: 'centro' });
    }
    this.y += h + 4;
  }

  /** Barras por mês: uma série (saldo) ou duas (entradas e saídas). Não mexe em `y`: dá para pôr lado a lado. */
  graficoMeses(o: { x: number; y: number; w: number; h: number; meses: string[]; series: { valores: number[]; cor: string }[] }) {
    const { x, w, meses, series } = o;
    const topo = o.y + 12;
    const base = o.y + o.h - 14;
    const todos = series.flatMap((s) => s.valores);
    const { lo, hi, ticks } = escala(Math.min(0, ...todos), Math.max(1, ...todos), 4);
    const Y = (v: number) => base - ((v - lo) / (hi - lo)) * (base - topo);
    const { x0 } = this.eixo(x, w, topo, base, ticks, Y);
    const banda = (x + w - x0) / Math.max(1, meses.length);
    const larg = Math.min(series.length > 1 ? 13 : 26, (banda * 0.68) / series.length);
    const cada = Math.max(1, Math.ceil(26 / banda));
    meses.forEach((m, i) => {
      const cx = x0 + banda * (i + 0.5);
      series.forEach((s, k) => {
        const v = s.valores[i];
        const bx = cx + (k - series.length / 2) * larg + (series.length > 1 ? 0.6 : 0);
        this.pdf.caixa(bx, Math.min(Y(v), Y(0)), larg - (series.length > 1 ? 1.2 : 0), Math.abs(Y(v) - Y(0)), { fundo: v < 0 ? C.vermelho : s.cor, raio: 2 });
      });
      if (i % cada === 0) this.pdf.texto(meses.length > 6 ? monthShort(m).slice(0, 3) : monthShort(m), cx, base + 11, { tam: 7.5, cor: C.fraco, alinhar: 'centro' });
    });
  }

  /** Número da página e nome da planilha em todas as folhas; devolve o arquivo. */
  terminar(titulo: string, planilha: string, autor?: string): Uint8Array {
    const total = this.pdf.total;
    for (let i = 0; i < total; i++) {
      this.pdf.irPara(i);
      const y = ALTURA - 26;
      this.pdf.linha(ESQ, y - 13, DIR, y - 13, C.linha, 0.6);
      this.pdf.texto(`Trifena · ${this.pdf.encurtar(planilha, 340, 'normal', 8)}`, ESQ, y, { tam: 8, cor: C.fraco });
      this.pdf.texto(`Página ${i + 1} de ${total}`, DIR, y, { tam: 8, cor: C.fraco, alinhar: 'direita' });
    }
    return this.pdf.bytes({ titulo, autor });
  }
}
