// O Horizonte: o saldo dos próximos dias desenhado como uma paisagem.
// Fica no painel principal do Início; no celular, dentro de uma aba que abre com um toque.
// A cor do brilho (definida no CSS pela classe do painel) diz como está o mês: folga (verde),
// atenção (âmbar) ou aperto (coral).
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { CalendarRange } from 'lucide-react';
import type { PontoDia } from '../db/calc';
import { fmtBRL, fmtDayMonth, weekday } from '../lib/format';
import { escalaDaLetra, larguraTexto } from './charts';
import { semMovimento, useValorAnimado } from './kit';
import { Vlr } from './privado';
import { useSonda } from './sonda';
import { useDaTela } from './voltar';

/** A abertura (número contando e linha se desenhando) acontece uma vez por sessão. */
let jaAnimou = false;

export function useAberturaDoInicio(): boolean {
  const [animar] = useState(() => !jaAnimou && !semMovimento());
  useEffect(() => {
    jaAnimou = true;
  }, []);
  return animar;
}

/** Valor grande do painel: "R$" pequeno, reais grandes, centavos pequenos. */
export function ValorGrande({ v, contar }: { v: number; contar?: boolean }) {
  const x = useValorAnimado(v, { de: contar ? 0 : undefined, duracao: contar ? 1500 : 900 });
  const abs = Math.abs(x);
  const reais = Math.floor(abs / 100).toLocaleString('pt-BR');
  const cent = String(abs % 100).padStart(2, '0');
  return (
    <span className={`hz-num num ${v < 0 ? 'devendo' : ''}`}>
      <span className="sr-only">{fmtBRL(v)}</span>
      <span aria-hidden="true" className="hz-num-vis">
        {x < 0 && <span className="hz-menos">−</span>}
        <span className="hz-moeda">R$</span>
        <span>{reais}</span>
        <span className="hz-cent">,{cent}</span>
      </span>
    </span>
  );
}

function compacto(c: number): string {
  const v = Math.abs(c) / 100;
  const s = c < 0 ? '−' : '';
  if (v >= 1_000_000) return `${s}R$ ${(v / 1_000_000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mi`;
  if (v >= 10_000) return `${s}R$ ${(v / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mil`;
  return `${s}R$ ${Math.round(v).toLocaleString('pt-BR')}`;
}

/** Curva suave que não inventa picos (interpolação monotônica de Fritsch–Carlson). */
function curva(xs: number[], ys: number[]): string {
  const n = xs.length;
  if (n === 1) return `M${xs[0]},${ys[0]}`;
  const d: number[] = [];
  const m: number[] = new Array(n).fill(0);
  for (let i = 0; i < n - 1; i++) d[i] = (ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]);
  m[0] = d[0];
  m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) {
      m[i] = 0;
      m[i + 1] = 0;
      continue;
    }
    const a = m[i] / d[i];
    const b = m[i + 1] / d[i];
    const s = a * a + b * b;
    if (s > 9) {
      const t = 3 / Math.sqrt(s);
      m[i] = t * a * d[i];
      m[i + 1] = t * b * d[i];
    }
  }
  let p = `M${xs[0].toFixed(1)},${ys[0].toFixed(1)}`;
  for (let i = 0; i < n - 1; i++) {
    const h = xs[i + 1] - xs[i];
    p += ` C${(xs[i] + h / 3).toFixed(1)},${(ys[i] + (m[i] * h) / 3).toFixed(1)} ${(xs[i + 1] - h / 3).toFixed(1)},${(ys[i + 1] - (m[i + 1] * h) / 3).toFixed(1)} ${xs[i + 1].toFixed(1)},${ys[i + 1].toFixed(1)}`;
  }
  return p;
}

interface PropsHorizonte {
  pontos: PontoDia[];
  fimMes: string;
  minimo: { data: string; saldo: number } | null;
  animar: boolean;
}

/** A mesma linha, em miniatura: diz o que há dentro da aba antes de abrir. */
function Miniatura({ pontos }: { pontos: PontoDia[] }) {
  const [W, H, B] = [72, 24, 3];
  const vals = pontos.map((p) => p.saldo);
  const [min, max] = [Math.min(...vals), Math.max(...vals)];
  const y = (v: number) => (max === min ? H / 2 : H - B - ((v - min) / (max - min)) * (H - 2 * B));
  return (
    <svg className="hz-mini" width={W} height={H} viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
      <path d={curva(pontos.map((_, i) => B + (i / (pontos.length - 1)) * (W - 2 * B)), vals.map(y))} />
    </svg>
  );
}

/** No celular, o gráfico fica guardado numa aba: a página rola por cima dela sem acender nada. */
export function AbaHorizonte(props: Omit<PropsHorizonte, 'animar'>) {
  const [aberta, setAberta] = useDaTela('inicio-grafico', false);
  // Ao fechar, o gráfico só sai de cena depois que a aba terminou de encolher.
  const [montado, setMontado] = useState(aberta);
  const abriuAgora = useRef(false);
  const corpo = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!aberta) {
      const t = window.setTimeout(() => setMontado(false), 340);
      return () => window.clearTimeout(t);
    }
    setMontado(true);
    // Abre para baixo: se o gráfico não couber acima dos botões, a página sobe só o que falta.
    if (!abriuAgora.current || !corpo.current) return;
    const fim = corpo.current.getBoundingClientRect().top + corpo.current.firstElementChild!.scrollHeight;
    const limite = (document.querySelector('.doca')?.getBoundingClientRect().top ?? window.innerHeight) - 40; // a faixa que desbota o fim da tela
    if (fim > limite) window.scrollBy({ top: fim - limite, behavior: semMovimento() ? 'auto' : 'smooth' });
  }, [aberta]);
  return (
    <div className={`hz-aba ${aberta ? 'aberta' : ''}`}>
      <button
        className="hz-aba-botao"
        aria-expanded={aberta}
        aria-controls="hz-aba-corpo"
        onClick={() => {
          abriuAgora.current = !aberta;
          setAberta(!aberta);
        }}
      >
        <CalendarRange size={17} aria-hidden="true" />
        <span className="hz-aba-nome">Próximos 30 dias<span className="kpi-mais" aria-hidden="true" /></span>
        <Miniatura pontos={props.pontos} />
      </button>
      <div className="hz-aba-corpo" id="hz-aba-corpo" ref={corpo}>
        <div>{(aberta || montado) && <Horizonte {...props} animar={abriuAgora.current && !semMovimento()} />}</div>
      </div>
    </div>
  );
}

export function Horizonte(props: PropsHorizonte) {
  const caixa = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(0);
  const id = useId().replace(/:/g, '');
  useLayoutEffect(() => {
    const el = caixa.current;
    if (!el) return;
    const medir = () => setW(el.clientWidth);
    medir();
    const ro = new ResizeObserver(medir);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const k = escalaDaLetra();
  const H = Math.round(176 * (0.45 + 0.55 * k));
  const topo = 70 * k;
  const fundo = H - 30 * k;
  const { pontos } = props;
  const n = pontos.length;
  const vals = pontos.map((p) => p.saldo);
  const max = Math.max(...vals);
  const min = Math.min(...vals);
  const faixa = max - min || Math.max(Math.abs(max) * 0.25, 10000);
  const lo = min - faixa * 0.55;
  const hi = max + faixa * 0.05;
  const X = (i: number) => (n > 1 ? (i / (n - 1)) * W : W / 2);
  const Y = (v: number) => fundo - ((v - lo) / (hi - lo)) * (fundo - topo);
  const xs = pontos.map((_, i) => X(i));
  const ys = vals.map(Y);
  const linha = W ? curva(xs, ys) : '';
  const area = W ? `${linha} L${W},${H} L0,${H} Z` : '';
  const iFim = pontos.findIndex((p) => p.data === props.fimMes);
  const iMin = props.minimo ? pontos.findIndex((p) => p.data === props.minimo!.data) : -1;
  const zero = lo < 0 && hi > 0 ? Y(0) : null;
  const ultimo = pontos[n - 1];
  const M = W < 560 ? 24 * k : 34; // rótulos alinhados com o texto do painel
  const xm = iMin >= 0 ? X(iMin) : 0;
  const ym = iMin >= 0 ? Y(vals[iMin]) : 0;
  const minEsq = xm > W * 0.7;
  const xmTexto = Math.min(Math.max(xm + (minEsq ? -14 : 14), M), W - M);

  // Rótulos que se encostariam não aparecem juntos: o menor saldo e as pontas têm preferência.
  const temVirada = iFim > 0 && iFim < n - 1;
  const xFim = temVirada ? X(iFim) : 0;
  const rFim = fmtDayMonth(props.fimMes);
  const rUltimo = fmtDayMonth(ultimo.data);
  const fimCabe = temVirada && xFim - larguraTexto(rFim, 13, 550) / 2 > M + larguraTexto('hoje', 13, 550) + 12 && xFim + larguraTexto(rFim, 13, 550) / 2 < W - M - larguraTexto(rUltimo, 13, 550) - 12;
  const rMin = iMin >= 0 ? `${compacto(vals[iMin])} em ${fmtDayMonth(pontos[iMin].data)}` : '';
  const largMin = Math.max(larguraTexto('menor saldo do mês', 13, 550), larguraTexto(rMin, 13, 650));
  const minDe = minEsq ? xmTexto - largMin : xmTexto;
  const viradaCabe = temVirada && xFim + 8 + larguraTexto('virada do mês', 13, 550) < W - 8;
  const yVirada = topo - 14 * k;
  // O rótulo do menor saldo fica acima da linha em toda a largura dele (o saldo pode subir logo depois).
  const linhaSob = Math.min(...ys.filter((_, i) => xs[i] >= minDe - 12 && xs[i] <= minDe + largMin + 16), ym);
  const yMin = Math.max(14 * k, Math.min(ym - 50 * k, linhaSob - 32 * k));
  const viradaBate = iMin >= 0 && xFim + 8 < minDe + largMin + 8 && xFim + 8 + larguraTexto('virada do mês', 13, 550) > minDe - 8 && yVirada > yMin - 26 * k && yVirada < yMin + 32 * k;
  const linhaBate = iMin >= 0 && xFim > minDe - 6 && xFim < minDe + largMin + 6;

  // Passar o mouse, tocar ou deslizar o dedo para os lados: mostra o saldo daquele dia.
  const { sel: foco, setSel: setFoco, sonda } = useSonda((x) =>
    Math.max(0, Math.min(n - 1, Math.round(((x - caixa.current!.getBoundingClientRect().left) / Math.max(1, W)) * (n - 1)))),
  );
  const f = foco !== null && foco < n ? foco : null;
  const delta = f !== null && f > 0 ? vals[f] - vals[f - 1] : 0;
  const bolhaX = f !== null ? Math.min(Math.max(X(f), 92), W - 92) : 0;

  return (
    <div
      className={`hz-grafico ${props.animar ? 'animar' : ''} ${f !== null ? 'focado' : ''}`}
      ref={caixa}
      tabIndex={0}
      aria-label="Saldo dia a dia. Use as setas para ver cada dia."
      {...sonda}
      onBlur={() => setFoco(null)}
      onKeyDown={(e) => {
        if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
          e.preventDefault();
          setFoco((v) => Math.max(0, Math.min(n - 1, (v ?? -1) + (e.key === 'ArrowRight' ? 1 : -1) + (v === null && e.key === 'ArrowLeft' ? 1 : 0))));
        } else if (e.key === 'Escape') setFoco(null);
      }}
    >
      {W > 0 && (
        <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Saldo previsto dia a dia até ${fmtDayMonth(ultimo.data)}`}>
          <defs>
            <linearGradient id={`hza${id}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" style={{ stopColor: 'var(--glow)', stopOpacity: 0.42 }} />
              <stop offset="0.75" style={{ stopColor: 'var(--glow)', stopOpacity: 0.06 }} />
              <stop offset="1" style={{ stopColor: 'var(--glow)', stopOpacity: 0 }} />
            </linearGradient>
          </defs>
          {zero !== null && (
            <g className="hz-zero">
              <line x1={0} x2={W} y1={zero} y2={zero} />
              <text x={W - 6} y={zero - 6} textAnchor="end">R$ 0</text>
            </g>
          )}
          <path className="hz-area" d={area} fill={`url(#hza${id})`} />
          <path className="hz-linha" d={linha} pathLength={1} />
          {temVirada && (
            <g className="hz-fim">
              <line x1={xFim} x2={xFim} y1={linhaBate ? Math.max(topo - 26 * k, yMin + 24 * k) : topo - 26 * k} y2={xFim < M + larguraTexto('hoje', 13, 550) + 8 ? H - 26 * k : H} />
              {viradaCabe && !viradaBate && <text x={xFim + 8} y={yVirada}>virada do mês</text>}
            </g>
          )}
          <g className="hz-rotulos">
            <text x={M} y={H - 10}>hoje</text>
            {fimCabe && <text x={xFim} y={H - 10} textAnchor="middle">{rFim}</text>}
            <text x={W - M} y={H - 10} textAnchor="end">{rUltimo}</text>
          </g>
          {f !== null && (
            <g className="hz-cursor">
              <line x1={X(f)} x2={X(f)} y1={8} y2={H} />
              <circle cx={X(f)} cy={ys[f]} r={6} />
            </g>
          )}
          {iMin >= 0 && (
            <g className="hz-min">
              <line className="hz-min-haste" x1={xm} x2={xm} y1={ym - 8} y2={ym - 30 * k} />
              <circle className="hz-halo" cx={xm} cy={ym} r={13} />
              <circle cx={xm} cy={ym} r={5.5} />
              <text className="hz-min-titulo" x={xmTexto} y={yMin} textAnchor={minEsq ? 'end' : 'start'}>menor saldo do mês</text>
              <text className="v" x={xmTexto} y={yMin + 17 * k} textAnchor={minEsq ? 'end' : 'start'}>{rMin}</text>
            </g>
          )}
        </svg>
      )}
      <div className="hz-bolha" aria-live="polite" style={{ left: bolhaX, opacity: f !== null ? 1 : 0 }}>
        {f !== null && (
          <>
            <span className="hz-bolha-dia">{f === 0 ? 'Hoje' : `${weekday(pontos[f].data)}, ${fmtDayMonth(pontos[f].data)}`}</span>
            <b className="num">{fmtBRL(vals[f])}</b>
            {delta !== 0 && <span className={`hz-bolha-mov ${delta > 0 ? 'entra' : ''}`}>{delta > 0 ? 'entra' : 'sai'} <Vlr v={Math.abs(delta)} /> neste dia</span>}
          </>
        )}
      </div>
    </div>
  );
}
