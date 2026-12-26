// Calendário do mês: em que dia vence cada conta. Toque num dia para ver, pagar ou lançar.
import { useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { useStore } from '../db/store';
import { lancView } from '../db/ops';
import type { LancamentoView } from '../db/types';
import { daysInMonth, fmtBRL, fmtDayMonth, monthName, todayISO } from '../lib/format';
import { PayBox } from './Mes';

const SEMANA = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const SEMANA_LONGA = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];

const dia2 = (n: number) => String(n).padStart(2, '0');

export function CalendarioMes(props: { ym: string; travado: boolean; abrir: (p: { id?: number; vencimento?: string }) => void }) {
  useStore();
  const { ym } = props;
  const hoje = todayISO();
  const itens = lancView("l.competencia = ? AND l.status <> 'cancelado'", [ym], 'l.vencimento, l.id');
  const doMes = itens.filter((l) => l.vencimento.slice(0, 7) === ym);
  const foraDoMes = itens.filter((l) => l.vencimento.slice(0, 7) !== ym);
  const porDia = new Map<number, LancamentoView[]>();
  for (const l of doMes) {
    const d = Number(l.vencimento.slice(8, 10));
    porDia.set(d, [...(porDia.get(d) ?? []), l]);
  }
  const total = daysInMonth(ym);
  const primeiroDiaSemana = new Date(`${ym}-01T12:00:00`).getDay();
  const diaHoje = hoje.slice(0, 7) === ym ? Number(hoje.slice(8, 10)) : null;
  const padrao = diaHoje ?? ([...porDia.keys()].sort((a, b) => a - b)[0] ?? 1);
  const [sel, setSel] = useState<number>(padrao);
  useEffect(() => setSel(padrao), [ym]); // eslint-disable-line react-hooks/exhaustive-deps
  const selData = `${ym}-${dia2(sel)}`;
  const doDia = porDia.get(sel) ?? [];

  const celulas: (number | null)[] = [...Array(primeiroDiaSemana).fill(null), ...Array.from({ length: total }, (_, i) => i + 1)];
  while (celulas.length % 7) celulas.push(null);

  const saldoDoDia = (ls: LancamentoView[]) => ls.reduce((s, l) => s + (l.tipo === 'entrada' ? 1 : -1) * (l.status === 'pago' ? l.valor_pago ?? 0 : l.valor_previsto), 0);

  return (
    <div className="cal-wrap">
      <div className="card cal" role="grid" aria-label={`Calendário de ${monthName(ym).toLowerCase()}`}>
        <div className="cal-semana" role="row">
          {SEMANA.map((d) => <div key={d} role="columnheader" className="cal-dsem">{d}</div>)}
        </div>
        <div className="cal-grade">
          {celulas.map((d, i) => {
            if (d === null) return <div key={`v${i}`} className="cal-dia vazio" aria-hidden="true" />;
            const ls = porDia.get(d) ?? [];
            const data = `${ym}-${dia2(d)}`;
            const atrasado = ls.some((l) => l.status === 'aberto' && l.vencimento < hoje);
            const aberto = ls.some((l) => l.status === 'aberto');
            const liquido = saldoDoDia(ls);
            return (
              <button
                key={d}
                role="gridcell"
                aria-selected={d === sel}
                className={`cal-dia ${d === sel ? 'sel' : ''} ${d === diaHoje ? 'hoje' : ''} ${ls.length ? 'tem' : ''} ${atrasado ? 'atrasado' : ''} ${ls.length && !aberto ? 'quitado' : ''}`}
                onClick={() => setSel(d)}
                onDoubleClick={() => !props.travado && props.abrir({ vencimento: data })}
                aria-label={`${d} de ${monthName(ym).toLowerCase()}${ls.length ? `: ${ls.length} ${ls.length === 1 ? 'conta' : 'contas'}` : ''}`}
              >
                <span className="cal-num">{d}</span>
                {ls.length > 0 && (
                  <>
                    <span className="cal-itens">
                      {ls.slice(0, 3).map((l) => (
                        <span key={l.id} className={`cal-item ${l.status === 'pago' ? 'pago' : ''}`} style={{ ['--cor' as string]: l.secao_cor }}>
                          <i />
                          <span className="ellipsis">{l.descricao}</span>
                        </span>
                      ))}
                      {ls.length > 3 && <span className="cal-mais">+{ls.length - 3}</span>}
                    </span>
                    <span className="cal-pontos" aria-hidden="true">
                      {ls.slice(0, 4).map((l) => <i key={l.id} className={l.status === 'pago' ? 'pago' : ''} style={{ background: l.secao_cor }} />)}
                    </span>
                    <span className={`cal-total num ${liquido > 0 ? 'pos' : ''}`}>{liquido > 0 ? '+' : liquido < 0 ? '−' : ''}{fmtCurto(Math.abs(liquido))}</span>
                  </>
                )}
              </button>
            );
          })}
        </div>
      </div>

      <section className="card cal-detalhe" aria-live="polite">
        <div className="card-head">
          <div className="grow">
            <h3>{sel} de {monthName(ym).toLowerCase()}</h3>
            <span className="small muted">{SEMANA_LONGA[new Date(`${selData}T12:00:00`).getDay()]}{sel === diaHoje ? ' · hoje' : ''}</span>
          </div>
          {!props.travado && (
            <button className="btn sm" onClick={() => props.abrir({ vencimento: selData })}><Plus size={15} />Lançar neste dia</button>
          )}
        </div>
        {doDia.length ? (
          <div className="lista-simples">
            {doDia.map((l) => (
              <div key={l.id} className={`item cal-linha ${l.status === 'pago' ? 'pago' : ''}`}>
                {props.travado ? <span className={`paybox ${l.status === 'pago' ? 'on' : ''} travada`} /> : <PayBox l={l} />}
                <button className="grow cal-linha-txt" onClick={() => props.abrir({ id: l.id })}>
                  <span className="desc-text">{l.descricao}</span>
                  <span className="lanc-meta"><span className="bolinha" style={{ background: l.secao_cor }} />{l.secao_nome}{l.categoria_nome ? ` · ${l.categoria_icone ?? ''} ${l.categoria_nome}` : ''}</span>
                </button>
                <span className={`num bold ${l.tipo === 'entrada' ? 'pos' : ''}`}>{l.tipo === 'entrada' ? '' : '−'}{fmtBRL(l.status === 'pago' ? l.valor_pago ?? 0 : l.valor_previsto)}</span>
              </div>
            ))}
          </div>
        ) : (
          <p className="cal-vazio">Nada vence neste dia.</p>
        )}
        {foraDoMes.length > 0 && (
          <p className="pop-nota" style={{ padding: '0 1.5rem 1rem' }}>
            {foraDoMes.length === 1 ? 'Uma conta deste mês vence' : `${foraDoMes.length} contas deste mês vencem`} em outro mês: {foraDoMes.map((l) => `${l.descricao} (${fmtDayMonth(l.vencimento)})`).join(', ')}.
          </p>
        )}
      </section>
    </div>
  );
}

/** Valor curto para caber no quadradinho do dia: 1.250 · 1,2 mil · 12 mil. */
function fmtCurto(c: number): string {
  const v = c / 100;
  if (v >= 10000) return `${Math.round(v / 1000)} mil`;
  if (v >= 1000) return `${(v / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mil`;
  return Math.round(v).toLocaleString('pt-BR');
}
