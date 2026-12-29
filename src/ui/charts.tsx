// Gráficos desenhados em SVG (sem bibliotecas), leves e que funcionam offline.
import { useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { fmtBRL, fmtDayMonth, monthShort } from '../lib/format';
import type { PontoDia } from '../db/calc';
import { useSonda } from './sonda';

const compacto = new Intl.NumberFormat('pt-BR', { notation: 'compact', maximumFractionDigits: 1 });
export function fmtCompacto(cents: number): string {
  const v = cents / 100;
  const s = Math.abs(v) < 1000 ? Math.round(Math.abs(v)).toString() : compacto.format(Math.abs(v));
  return `${v < 0 ? '−' : ''}R$ ${s}`;
}

/** Quanto a letra do app está maior que o normal (1, 1,125 ou 1,25): os gráficos crescem junto. */
export function escalaDaLetra(): number {
  return { grande: 1.125, enorme: 1.25 }[document.documentElement.dataset.fonte ?? ''] ?? 1;
}

// Mede o texto de verdade (na fonte da tela), para os rótulos nunca saírem do gráfico nem se encostarem.
let pincel: CanvasRenderingContext2D | null = null;
let familia = '';
export function larguraTexto(texto: string, px = 13, peso = 400): number {
  const tam = px * escalaDaLetra();
  try {
    pincel ??= document.createElement('canvas').getContext('2d');
    if (pincel) {
      familia ||= getComputedStyle(document.body).fontFamily;
      pincel.font = `${peso} ${tam}px ${familia}`;
      return pincel.measureText(texto).width;
    }
  } catch {
    /* sem canvas: estimativa */
  }
  return texto.length * tam * 0.56;
}

/** Espaço à esquerda para os valores do eixo (o mais largo deles + folga). */
function margemEixo(ticks: number[], minimo: number): number {
  return Math.max(minimo, Math.ceil(Math.max(...ticks.map((t) => larguraTexto(fmtCompacto(t))))) + 14);
}

/** Desenha o gráfico na largura real da tela (texto sempre no tamanho certo, inclusive no celular). */
function useLargura(padrao: number) {
  const ref = useRef<SVGSVGElement>(null);
  const [w, setW] = useState(padrao);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const medir = () => {
      const cw = Math.round(el.getBoundingClientRect().width);
      if (cw > 120) setW((v) => (Math.abs(v - cw) > 2 ? cw : v));
    };
    medir();
    const ro = new ResizeObserver(medir);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

/** Qual das faixas iguais do gráfico (dias ou meses) está sob o mouse ou o dedo. Cada gráfico diz onde elas começam e quanto medem. */
function useFaixa(ref: RefObject<SVGSVGElement>, W: number) {
  const eixo = useRef({ x0: 0, passo: 1, n: 1 });
  const { sel, sonda } = useSonda((x) => {
    const r = ref.current!.getBoundingClientRect();
    const { x0, passo, n } = eixo.current;
    return Math.max(0, Math.min(n - 1, Math.floor((((x - r.left) / r.width) * W - x0) / passo)));
  });
  return { sel, sonda, eixo };
}

/** Etiqueta que aparece ao passar o mouse (ou tocar) num ponto do gráfico. */
function Dica({ x, y, linhas, W }: { x: number; y: number; linhas: { t: string; cor?: string; forte?: boolean }[]; W: number }) {
  const k = escalaDaLetra();
  const larg = Math.max(...linhas.map((l) => larguraTexto(l.t, 13, l.forte ? 700 : 500))) + 24;
  const alt = linhas.length * 16 * k + 12;
  const cx = Math.min(Math.max(x, larg / 2 + 2), W - larg / 2 - 2);
  const topo = Math.max(2, y - alt - 10);
  return (
    <g className="dica" pointerEvents="none">
      <rect x={cx - larg / 2} y={topo} width={larg} height={alt} rx={10} />
      {linhas.map((l, i) => (
        <text key={i} className={l.forte ? 'v' : undefined} x={cx} y={topo + 4 + (15 + i * 16) * k} textAnchor="middle" style={{ fill: l.cor, fontWeight: l.forte ? 700 : 500 }}>{l.t}</text>
      ))}
    </g>
  );
}

function passoBonito(intervalo: number, alvo = 5): number {
  if (intervalo <= 0) return 1;
  const bruto = intervalo / alvo;
  const mag = Math.pow(10, Math.floor(Math.log10(bruto)));
  const n = bruto / mag;
  const f = n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10;
  return f * mag;
}

/** Limites e marcas do eixo, em valores redondos (também usados nos gráficos dos PDFs). */
export function escala(min: number, max: number, alvo = 5, incluirZero = true) {
  let lo = incluirZero ? Math.min(0, min) : min;
  let hi = incluirZero ? Math.max(0, max) : max;
  if (hi === lo) hi = lo + 10000;
  const passo = passoBonito(hi - lo, alvo);
  lo = Math.floor(lo / passo) * passo;
  hi = Math.ceil(hi / passo) * passo;
  const ticks: number[] = [];
  for (let t = lo; t <= hi + passo / 2; t += passo) ticks.push(Math.round(t));
  return { lo, hi, ticks };
}

export function GraficoSaldoDiario(props: { pontos: PontoDia[]; hoje: string; margem?: number }) {
  const { pontos, hoje } = props;
  const [ref, W] = useLargura(760);
  const { sel, sonda, eixo } = useFaixa(ref, W);
  if (!pontos.length) return null;
  const k = escalaDaLetra();
  const H = W < 480 ? 230 : 270;
  const x1 = W - 16;
  const y0 = 18;
  const y1 = H - 34 * k;
  const valores = pontos.map((p) => p.saldo);
  const vMin = Math.min(...valores, props.margem ?? Infinity);
  const vMax = Math.max(...valores);
  // Se o saldo fica sempre bem acima de zero, a escala começa perto dele (mostra melhor a variação).
  const incluirZero = vMin <= 0 || vMin < vMax * 0.35;
  const { lo, hi, ticks } = escala(vMin, vMax, 5, incluirZero);
  const x0 = margemEixo(ticks, W < 480 ? 50 : 62);
  const n = pontos.length;
  const dx = (x1 - x0) / n;
  eixo.current = { x0, passo: dx, n };
  const X = (i: number) => x0 + i * dx;
  const Y = (v: number) => y1 - ((v - lo) / (hi - lo)) * (y1 - y0);
  const iHoje = pontos.findIndex((p) => p.data === hoje);

  // Linha em degraus: cada dia é um trecho horizontal com o saldo do fim do dia.
  const trecho = (de: number, ate: number) => {
    let d = `M${X(de)} ${Y(pontos[de].saldo)}`;
    for (let i = de; i < ate; i++) {
      d += `H${X(i + 1)}`;
      if (i + 1 < ate) d += `V${Y(pontos[i + 1].saldo)}`;
    }
    return d;
  };
  const corteReal = iHoje < 0 ? (pontos[0].data > hoje ? 0 : n) : iHoje;
  const caminhoReal = corteReal > 0 ? trecho(0, corteReal) : '';
  const caminhoPrev = corteReal < n ? trecho(corteReal, n) : '';
  const ligacao = corteReal > 0 && corteReal < n ? `M${X(corteReal)} ${Y(pontos[corteReal - 1].saldo)}V${Y(pontos[corteReal].saldo)}` : '';

  let negativo = '';
  pontos.forEach((p, i) => {
    if (p.saldo < 0) negativo += `M${X(i)} ${Y(0)}V${Y(p.saldo)}H${X(i + 1)}V${Y(0)}Z`;
  });

  let iMin = 0;
  pontos.forEach((p, i) => {
    if (p.saldo < pontos[iMin].saldo) iMin = i;
  });
  const ultimo = pontos[n - 1];
  const diasX = pontos.map((p, i) => ({ i, dia: p.dia })).filter((p) => p.dia === 1 || p.dia % 5 === 0 || (p.dia === n && n % 5 >= 3));
  const rotuloMin = `menor saldo: ${fmtBRL(pontos[iMin].saldo)} (dia ${pontos[iMin].dia})`;
  const rotuloMinADireita = X(iMin) + larguraTexto(rotuloMin, 13, 650) + 14 < W;

  return (
    <svg ref={ref} className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Saldo ao fim de cada dia do mês" {...sonda}>
      {ticks.map((t) => (
        <g key={t}>
          <line x1={x0} x2={x1} y1={Y(t)} y2={Y(t)} className={t === 0 ? 'eixo' : 'grade-linha'} strokeWidth={t === 0 ? 1.4 : 1} />
          <text className="v" x={x0 - 8} y={Y(t) + 4} textAnchor="end">{fmtCompacto(t)}</text>
        </g>
      ))}
      {props.margem ? <line x1={x0} x2={x1} y1={Y(props.margem)} y2={Y(props.margem)} stroke="var(--warn)" strokeDasharray="5 4" opacity={0.8} /> : null}
      <path d={negativo} fill="var(--bad)" opacity={0.14} />
      {caminhoReal && <path d={caminhoReal} fill="none" stroke="var(--accent)" strokeWidth={2.4} />}
      {ligacao && <path d={ligacao} fill="none" stroke="var(--accent)" strokeWidth={1.6} strokeDasharray="4 3" />}
      {caminhoPrev && <path d={caminhoPrev} fill="none" stroke="var(--accent)" strokeWidth={2} strokeDasharray="6 4" opacity={0.85} />}
      {iHoje >= 0 && (
        <g>
          <line x1={X(iHoje)} x2={X(iHoje)} y1={y0} y2={y1} stroke="var(--muted)" strokeDasharray="2 3" />
          <text x={X(iHoje) + (iHoje > n - 5 ? -5 : 5)} y={y0 + 10 * k} textAnchor={iHoje > n - 5 ? 'end' : 'start'} style={{ fontWeight: 650 }}>hoje</text>
        </g>
      )}
      {sel !== null && sel < n && (
        <g pointerEvents="none">
          <line x1={X(sel) + dx / 2} x2={X(sel) + dx / 2} y1={y0} y2={y1} className="dica-linha" />
          <circle cx={X(sel) + dx / 2} cy={Y(pontos[sel].saldo)} r={4.5} className="dica-ponto" />
          <Dica x={X(sel) + dx / 2} y={Y(pontos[sel].saldo)} W={W} linhas={[
            { t: `${fmtDayMonth(pontos[sel].data)}${pontos[sel].previsto ? ' · previsto' : ''}` },
            { t: fmtBRL(pontos[sel].saldo), forte: true, cor: pontos[sel].saldo < 0 ? 'var(--bad)' : undefined },
          ]} />
        </g>
      )}
      {pontos[iMin].saldo < 0 && (
        <g>
          <circle cx={X(iMin) + dx / 2} cy={Y(pontos[iMin].saldo)} r={4} fill="var(--bad)" />
          <text className="v" x={X(iMin) + dx / 2 + (rotuloMinADireita ? 8 : -8)} y={Y(pontos[iMin].saldo) + 16} textAnchor={rotuloMinADireita ? 'start' : 'end'} style={{ fill: 'var(--bad)', fontWeight: 650 }}>
            {rotuloMin}
          </text>
        </g>
      )}
      <circle cx={X(n - 1) + dx / 2} cy={Y(ultimo.saldo)} r={4} fill={ultimo.saldo < 0 ? 'var(--bad)' : 'var(--good)'} />
      {diasX.map((p) => (
        <text key={p.i} x={X(p.i) + dx / 2} y={H - 14 * k} textAnchor="middle">{p.dia}</text>
      ))}
    </svg>
  );
}

export function GraficoBarrasMes(props: { itens: { ym: string; valor: number; destaque?: boolean }[]; titulo: string }) {
  const { itens } = props;
  const [ref, W] = useLargura(560);
  const { sel, sonda, eixo } = useFaixa(ref, W);
  if (!itens.length) return null;
  const H = 240;
  const x1 = W - 6;
  const y0 = 22;
  const y1 = H - 30;
  const { lo, hi, ticks } = escala(Math.min(...itens.map((i) => i.valor)), Math.max(...itens.map((i) => i.valor)), 4);
  const x0 = margemEixo(ticks, W < 420 ? 46 : 56);
  const Y = (v: number) => y1 - ((v - lo) / (hi - lo)) * (y1 - y0);
  const banda = (x1 - x0) / itens.length;
  eixo.current = { x0, passo: banda, n: itens.length };
  const larg = Math.min(38, banda * 0.62);
  let iMin = 0;
  itens.forEach((it, i) => {
    if (it.valor < itens[iMin].valor) iMin = i;
  });
  // Rótulos só onde ajudam a ler: primeiro, último, menor e negativos (o resto aparece ao passar o mouse).
  // Na ordem de importância; um rótulo que encostaria num já posto fica para o passar do mouse.
  const candidatos = [0, itens.length - 1, iMin, ...itens.map((_, i) => i).filter((i) => itens.length <= 6 || itens[i].valor < 0)];
  const rotulos = new Map<number, { x: number; ancora: 'start' | 'end' | 'middle'; texto: string }>();
  const ocupados: [number, number][] = [];
  for (const i of candidatos) {
    if (rotulos.has(i) || itens[i].valor === 0) continue;
    const texto = fmtCompacto(itens[i].valor);
    const larg = larguraTexto(texto);
    const cx = x0 + banda * i + banda / 2;
    const [x, ancora]: [number, 'start' | 'end' | 'middle'] = cx - larg / 2 < x0 + 2 ? [x0 + 2, 'start'] : cx + larg / 2 > W - 2 ? [W - 2, 'end'] : [cx, 'middle'];
    const esq = ancora === 'start' ? x : ancora === 'end' ? x - larg : x - larg / 2;
    if (ocupados.some(([a, b]) => esq < b + 6 && esq + larg > a - 6)) continue;
    ocupados.push([esq, esq + larg]);
    rotulos.set(i, { x, ancora, texto });
  }
  const cada = Math.max(1, Math.ceil((52 * escalaDaLetra()) / banda)); // cada rótulo de mês tem uns 44 px
  return (
    <svg ref={ref} className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={props.titulo} {...sonda}>
      {ticks.map((t) => (
        <g key={t}>
          <line x1={x0} x2={x1} y1={Y(t)} y2={Y(t)} className={t === 0 ? 'eixo' : 'grade-linha'} strokeWidth={t === 0 ? 1.4 : 1} />
          <text className="v" x={x0 - 8} y={Y(t) + 4} textAnchor="end">{fmtCompacto(t)}</text>
        </g>
      ))}
      {itens.map((it, i) => {
        const cx = x0 + banda * i + banda / 2;
        const topo = Math.min(Y(it.valor), Y(0));
        const alt = Math.max(1, Math.abs(Y(it.valor) - Y(0)));
        const cor = it.valor < 0 ? 'var(--bad)' : 'var(--accent)';
        return (
          <g key={it.ym}>
            <rect className={`barra ${it.valor < 0 ? 'para-baixo' : ''} ${it.destaque || sel === i ? 'destaque' : ''}`} style={{ ['--i' as string]: i }} x={cx - larg / 2} y={topo} width={larg} height={alt} rx={Math.min(7, larg / 3)} fill={cor} />
            {rotulos.has(i) && (
              <text className="v" x={rotulos.get(i)!.x} y={it.valor < 0 ? Y(it.valor) + 13 : Y(it.valor) - 5} textAnchor={rotulos.get(i)!.ancora} style={{ fill: it.valor < 0 ? 'var(--bad)' : 'var(--muted)' }}>
                {rotulos.get(i)!.texto}
              </text>
            )}
            {(i % cada === 0 || it.destaque) && <text x={cx} y={H - 10} textAnchor="middle" style={{ fontWeight: it.destaque ? 700 : 400 }}>{monthShort(it.ym)}</text>}
          </g>
        );
      })}
      {sel !== null && sel < itens.length && (
        <Dica x={x0 + banda * sel + banda / 2} y={Math.min(Y(itens[sel].valor), Y(0))} W={W} linhas={[
          { t: monthShort(itens[sel].ym) },
          { t: fmtBRL(itens[sel].valor), forte: true, cor: itens[sel].valor < 0 ? 'var(--bad)' : undefined },
        ]} />
      )}
    </svg>
  );
}

export function GraficoEntradasSaidas(props: { itens: { ym: string; entradas: number; saidas: number; destaque?: boolean }[] }) {
  const { itens } = props;
  const [ref, W] = useLargura(560);
  const { sel, sonda, eixo } = useFaixa(ref, W);
  if (!itens.length) return null;
  const H = 240;
  const x1 = W - 6;
  const y0 = 14;
  const y1 = H - 30;
  const max = Math.max(1, ...itens.map((i) => Math.max(i.entradas, i.saidas)));
  const { lo, hi, ticks } = escala(0, max, 4);
  const x0 = margemEixo(ticks, W < 420 ? 46 : 56);
  const Y = (v: number) => y1 - ((v - lo) / (hi - lo)) * (y1 - y0);
  const banda = (x1 - x0) / itens.length;
  eixo.current = { x0, passo: banda, n: itens.length };
  const larg = Math.min(16, banda * 0.3);
  const cada = Math.max(1, Math.ceil((52 * escalaDaLetra()) / banda)); // cada rótulo de mês tem uns 44 px
  return (
    <svg ref={ref} className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Entradas e saídas por mês" {...sonda}>
      {ticks.map((t) => (
        <g key={t}>
          <line x1={x0} x2={x1} y1={Y(t)} y2={Y(t)} className={t === 0 ? 'eixo' : 'grade-linha'} />
          <text className="v" x={x0 - 8} y={Y(t) + 4} textAnchor="end">{fmtCompacto(t)}</text>
        </g>
      ))}
      {itens.map((it, i) => {
        const cx = x0 + banda * i + banda / 2;
        return (
          <g key={it.ym}>
            <rect className={`barra ${it.destaque || sel === i ? 'destaque' : ''}`} style={{ ['--i' as string]: i }} x={cx - larg - 1} y={Y(it.entradas)} width={larg} height={Math.max(0, Y(0) - Y(it.entradas))} rx={Math.min(5, larg / 3)} fill="var(--good)" />
            <rect className={`barra ${it.destaque || sel === i ? 'destaque' : ''}`} style={{ ['--i' as string]: i }} x={cx + 1} y={Y(it.saidas)} width={larg} height={Math.max(0, Y(0) - Y(it.saidas))} rx={Math.min(5, larg / 3)} fill="var(--bad)" />
            {(i % cada === 0 || it.destaque) && <text x={cx} y={H - 10} textAnchor="middle" style={{ fontWeight: it.destaque ? 700 : 400 }}>{monthShort(it.ym)}</text>}
          </g>
        );
      })}
      {sel !== null && sel < itens.length && (
        <Dica x={x0 + banda * sel + banda / 2} y={Y(Math.max(itens[sel].entradas, itens[sel].saidas))} W={W} linhas={[
          { t: monthShort(itens[sel].ym) },
          { t: `entrou ${fmtBRL(itens[sel].entradas)}`, cor: 'var(--good)', forte: true },
          { t: `saiu ${fmtBRL(itens[sel].saidas)}`, cor: 'var(--bad)', forte: true },
        ]} />
      )}
    </svg>
  );
}
