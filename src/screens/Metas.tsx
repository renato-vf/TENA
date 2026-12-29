// Aba Metas: reserva de emergência e objetivos (viagem, instrumento, carro...).
// Guardar dinheiro vira uma saída planejada todo mês, então o "quanto posso
// gastar" já considera o que você decidiu guardar primeiro.
import { useState } from 'react';
import { LifeBuoy, Pencil, PiggyBank, Plus, Target, Trash2 } from 'lucide-react';
import { useStore } from '../db/store';
import { criarMeta, custoMensalMedio, editarMeta, excluirMeta, metas, movimentarMeta, progressoMeta, saldoGuardadoEmContas, type ProgressoMeta } from '../db/metas';
import type { Meta } from '../db/types';
import { ColorPicker, Field, Modal, MoneyInput, Seg, Vazio } from '../ui/kit';
import { confirmar, toast } from '../ui/servicos';
import { addMonths, currentYm, fmtBRL, monthShort, todayISO } from '../lib/format';
import { Info, PopLinhas } from '../ui/pop';
import { toastDesfazer } from '../ui/desfazer';
import { comValores, Vlr } from '../ui/privado';

const ICONES = ['🛟', '✈️', '🏠', '🚗', '🎓', '🎻', '💍', '👶', '🏖️', '💻', '🩺', '🎯'];

function MetaDialog(props: { meta?: Meta; reserva?: boolean; onClose: () => void }) {
  const m = props.meta;
  const p = m ? progressoMeta(m) : undefined;
  const custo = custoMensalMedio();
  const ehReserva = m ? !!m.reserva : !!props.reserva;
  const [mesesReserva, setMesesReserva] = useState<'3' | '6' | '12'>('6');
  const [nome, setNome] = useState(m?.nome ?? (ehReserva ? 'Reserva de emergência' : ''));
  const [icone, setIcone] = useState(m?.icone ?? (ehReserva ? '🛟' : '🎯'));
  const [cor, setCor] = useState(m?.cor ?? (ehReserva ? '#0d9488' : '#16a34a'));
  const [alvo, setAlvo] = useState<number | null>(m?.alvo ?? (ehReserva && custo ? custo * 6 : null));
  const [dataAlvo, setDataAlvo] = useState(m?.data_alvo ?? (ehReserva ? addMonths(currentYm(), 17) : ''));
  const [inicial, setInicial] = useState<number | null>(m?.guardado_inicial ?? (ehReserva ? saldoGuardadoEmContas() || null : null));
  const [mensal, setMensal] = useState<number | null>(p ? p.mensal || null : null);
  const [dia, setDia] = useState(p?.dia ?? 10);
  const [erro, setErro] = useState('');

  const falta = Math.max(0, (alvo ?? 0) - (m ? (p?.guardado ?? 0) - m.guardado_inicial + (inicial ?? 0) : inicial ?? 0));
  const meses = dataAlvo ? Math.max(1, (Number(dataAlvo.slice(0, 4)) * 12 + Number(dataAlvo.slice(5, 7))) - (Number(currentYm().slice(0, 4)) * 12 + Number(currentYm().slice(5, 7))) + 1) : null;
  const sugestao = meses && falta ? Math.ceil(falta / meses / 100) * 100 : null;

  const salvar = () => {
    if (!nome.trim()) return setErro('Dê um nome à meta.');
    if (!alvo || alvo <= 0) return setErro('Quanto você quer juntar?');
    const dados = { nome, icone, cor, alvo, data_alvo: dataAlvo || null, guardado_inicial: inicial ?? 0, mensal: mensal ?? 0, dia, reserva: ehReserva };
    const mudouPlano = !m || (mensal ?? 0) !== (p?.mensal ?? 0) || (mensal ? dia !== p?.dia : false) || (dataAlvo || null) !== m.data_alvo;
    if (m) editarMeta(m.id, dados, mudouPlano);
    else criarMeta(dados);
    toast(mensal ? `Meta salva: ${fmtBRL(mensal)} entram como "Guardar dinheiro" todo dia ${dia}.` : 'Meta salva.');
    props.onClose();
  };

  return (
    <Modal
      titulo={m ? `Editar ${m.nome}` : ehReserva ? 'Reserva de emergência' : 'Nova meta'}
      onClose={props.onClose}
      largo
      rodape={
        <>
          {m && (
            <button className="btn ghost" onClick={async () => {
              const ok = await confirmar({ titulo: `Excluir a meta ${m.nome}?`, mensagem: 'O plano mensal sai dos próximos meses. O que já foi guardado continua nos meses como histórico.', confirmar: 'Excluir', perigo: true });
              if (!ok) return;
              excluirMeta(m.id);
              toastDesfazer('Meta excluída.');
              props.onClose();
            }}><Trash2 size={16} />Excluir</button>
          )}
          <span className="spacer" />
          <button className="btn" onClick={props.onClose}>Cancelar</button>
          <button className="btn primary" onClick={salvar}>{m ? 'Salvar' : 'Criar meta'}</button>
        </>
      }
    >
      {ehReserva && !m && (
        <div className="alerta info small">
          <LifeBuoy size={16} />
          <span>
            A reserva de emergência paga as contas se a renda parar ou vier um imprevisto. O recomendado é guardar de <b>6 a 12 meses</b> do custo de vida
            (12 para quem tem renda que varia). Pelos seus lançamentos, um mês custa cerca de <b><Vlr v={custo} /></b>.
          </span>
        </div>
      )}
      <div className="form-grid">
        <Field label="Nome" htmlFor="me-nome">
          <input id="me-nome" className="input" autoFocus={!ehReserva} value={nome} placeholder="Ex.: Viagem, Carro novo" onChange={(e) => { setNome(e.target.value); setErro(''); }} />
        </Field>
        <div className="col">
          <span className="field-label">Ícone</span>
          <div className="row wrap" style={{ gap: '0.25rem' }}>
            {ICONES.map((i) => <button key={i} type="button" className={`emoji-btn ${icone === i ? 'on' : ''}`} onClick={() => setIcone(i)} aria-label={`Ícone ${i}`}>{i}</button>)}
          </div>
        </div>
        {ehReserva && !m && custo > 0 && (
          <div className="full col">
            <span className="field-label">Quantos meses de custo guardar</span>
            <Seg<'3' | '6' | '12'> value={mesesReserva} onChange={(v) => { setMesesReserva(v); setAlvo(custo * Number(v)); }} options={[
              { value: '3', label: comValores(`3 meses (${fmtBRL(custo * 3)})`) },
              { value: '6', label: comValores(`6 meses (${fmtBRL(custo * 6)})`) },
              { value: '12', label: comValores(`12 meses (${fmtBRL(custo * 12)})`) },
            ]} />
          </div>
        )}
        <Field label="Quanto quer juntar" htmlFor="me-alvo">
          <MoneyInput id="me-alvo" value={alvo} onChange={(v) => { setAlvo(v); setErro(''); }} />
        </Field>
        <Field label="Até quando (opcional)" htmlFor="me-data">
          <input id="me-data" type="month" className="input" value={dataAlvo} min={currentYm()} onChange={(e) => setDataAlvo(e.target.value)} />
        </Field>
        <Field label="Já tenho guardado" htmlFor="me-ini" hint="Dinheiro que já existe para esta meta.">
          <MoneyInput id="me-ini" value={inicial} onChange={setInicial} placeholder="R$ 0,00" />
        </Field>
        <div />
        <Field label="Guardar todo mês" htmlFor="me-mensal" hint={sugestao ? `Para chegar até ${monthShort(dataAlvo)}: cerca de ${fmtBRL(sugestao)} por mês.` : 'Entra no mês como uma conta: "Guardar dinheiro".'}>
          <div className="row" style={{ gap: '0.375rem' }}>
            <MoneyInput id="me-mensal" value={mensal} onChange={setMensal} placeholder="Opcional" />
            {sugestao ? <button type="button" className="btn sm" onClick={() => setMensal(sugestao)}>Usar</button> : null}
          </div>
        </Field>
        <Field label="Em que dia" htmlFor="me-dia" hint="Dica: logo depois do dia em que o dinheiro entra.">
          <select id="me-dia" className="input" value={dia} onChange={(e) => setDia(Number(e.target.value))}>
            {Array.from({ length: 28 }, (_, i) => i + 1).map((d) => <option key={d} value={d}>Dia {d}</option>)}
          </select>
        </Field>
        <div className="full col"><span className="field-label">Cor</span><ColorPicker value={cor} onChange={setCor} /></div>
      </div>
      {erro && <div className="alerta erro small">{erro}</div>}
    </Modal>
  );
}

function MovimentarDialog(props: { p: ProgressoMeta; tipo: 'guardar' | 'resgatar'; onClose: () => void }) {
  const [valor, setValor] = useState<number | null>(null);
  const [data, setData] = useState(todayISO());
  const guardar = props.tipo === 'guardar';
  return (
    <Modal titulo={`${guardar ? 'Guardar em' : 'Usar dinheiro de'} ${props.p.m.nome}`} onClose={props.onClose} rodape={<>
      <span className="spacer" />
      <button className="btn" onClick={props.onClose}>Cancelar</button>
      <button className="btn primary" onClick={() => {
        if (!valor || valor <= 0) return;
        movimentarMeta(props.p.m.id, valor, data, props.tipo);
        toastDesfazer(guardar ? `${fmtBRL(valor)} guardados.` : `${fmtBRL(valor)} voltaram para a conta.`);
        props.onClose();
      }}>{guardar ? 'Guardar' : 'Usar'}</button>
    </>}>
      <p className="small muted" style={{ marginTop: 0 }}>
        {guardar ? 'Entra no mês como saída da conta do dia a dia ("Guardar dinheiro").' : <>Volta para a conta como entrada. Disponível na meta: <Vlr v={props.p.guardado} />.</>}
      </p>
      <div className="form-grid">
        <Field label="Valor" htmlFor="mv-valor"><MoneyInput id="mv-valor" value={valor} onChange={setValor} autoFocus /></Field>
        <Field label="Data" htmlFor="mv-data"><input id="mv-data" type="date" className="input" max={todayISO()} value={data} onChange={(e) => setData(e.target.value)} /></Field>
      </div>
    </Modal>
  );
}

function Anel({ pct, cor }: { pct: number; cor: string }) {
  const r = 30;
  const c = 2 * Math.PI * r;
  return (
    <svg width="76" height="76" viewBox="0 0 76 76" aria-hidden="true">
      <circle cx="38" cy="38" r={r} fill="none" stroke="var(--surface-3)" strokeWidth="8" />
      <circle cx="38" cy="38" r={r} fill="none" stroke={cor} strokeWidth="8" strokeLinecap="round" strokeDasharray={`${c * pct} ${c}`} transform="rotate(-90 38 38)" />
      <text x="38" y="43" textAnchor="middle" fontSize="15" fontWeight="700" fill="var(--text)">{Math.round(pct * 100)}%</text>
    </svg>
  );
}

export function MetasScreen() {
  useStore();
  const lista = metas().map(progressoMeta);
  const temReserva = lista.some((p) => p.m.reserva);
  const [dialogo, setDialogo] = useState<{ meta?: Meta; reserva?: boolean } | null>(null);
  const [mov, setMov] = useState<{ p: ProgressoMeta; tipo: 'guardar' | 'resgatar' } | null>(null);
  const totalGuardado = lista.reduce((s, p) => s + p.guardado, 0);
  const totalMensal = lista.reduce((s, p) => s + p.mensal, 0);
  return (
    <div className="content">
      <div className="page-head">
        <div>
          <h1>Metas</h1>
          <div className="sub">Guarde primeiro, gaste depois. <Info titulo="Como funciona">O valor de cada meta entra no mês como uma conta e já sai do livre para gastar. Assim o dinheiro guardado não se mistura com o do dia a dia.</Info></div>
        </div>
        <span className="spacer" />
        {!temReserva && <button className="btn" onClick={() => setDialogo({ reserva: true })}><LifeBuoy size={16} />Reserva de emergência</button>}
        <button className="btn primary" onClick={() => setDialogo({})}><Plus size={16} />Nova meta</button>
      </div>
      {!lista.length ? (
        <div className="card">
          <Vazio icone={<Target size={30} />} titulo="Nenhuma meta ainda"
            texto="Comece pela reserva de emergência: o Trifena calcula quanto custa um mês da sua vida e sugere quanto guardar. Depois, crie metas para viagem, carro, um instrumento novo."
            acao={<div className="row wrap" style={{ justifyContent: 'center' }}>
              <button className="btn primary" onClick={() => setDialogo({ reserva: true })}><LifeBuoy size={16} />Criar reserva de emergência</button>
              <button className="btn" onClick={() => setDialogo({})}><Plus size={16} />Outra meta</button>
            </div>} />
        </div>
      ) : (
        <>
          <div className="grid grid-3">
            <div className="kpi card destaque"><span className="label">Guardado nas metas</span><span className="value num">{fmtBRL(totalGuardado)}</span></div>
            <div className="kpi card"><span className="label">Guardando por mês</span><span className="value num">{fmtBRL(totalMensal)}</span></div>
            <div className="kpi card"><span className="label">Custo de um mês <Info>Média das saídas dos últimos meses, sem o que foi guardado. É a base da reserva de emergência.</Info></span><span className="value num">{fmtBRL(custoMensalMedio())}</span></div>
          </div>
          <div className="fin-grid">
            {lista.map((p) => (
              <section key={p.m.id} className="card meta" style={{ ['--cor' as string]: p.m.cor }}>
                <div className="row" style={{ padding: '1rem 1rem 0.25rem', gap: '1rem', alignItems: 'flex-start' }}>
                  <Anel pct={p.pct} cor={p.m.cor} />
                  <div className="grow col" style={{ gap: '0.25rem', minWidth: 0 }}>
                    <b className="ellipsis meta-nome">{p.m.icone} {p.m.nome}</b>
                    <span className="num"><b>{fmtBRL(p.guardado)}</b> <span className="muted">de {fmtBRL(p.m.alvo)}</span></span>
                    <span className={`meta-status ${p.falta <= 0 ? 'pos' : p.noPrazo === false ? 'warn-text' : 'muted'}`}>
                      {p.falta <= 0
                        ? 'Meta alcançada!'
                        : p.noPrazo === false
                          ? <>Para chegar em {monthShort(p.m.data_alvo!)}: <Vlr v={p.sugestaoMensal ?? 0} /> por mês</>
                          : p.mensal
                            ? `Chega lá em ${p.previsaoConclusao ? monthShort(p.previsaoConclusao) : '—'}`
                            : 'Sem valor mensal definido'}
                      <Info titulo={p.m.nome}>
                        <PopLinhas linhas={[
                          { r: 'Falta', v: fmtBRL(p.falta) },
                          { r: 'Guardando por mês', v: p.mensal ? fmtBRL(p.mensal) : '—' },
                          ...(p.m.data_alvo ? [{ r: 'Prazo', v: monthShort(p.m.data_alvo) }] : []),
                          ...(p.sugestaoMensal ? [{ r: 'Precisa por mês para o prazo', v: fmtBRL(p.sugestaoMensal) }] : []),
                          ...(p.previsaoConclusao && p.falta > 0 ? [{ r: 'No ritmo atual, chega em', v: monthShort(p.previsaoConclusao) }] : []),
                          ...(p.m.reserva && custoMensalMedio() ? [{ r: 'Cobre do custo de vida', v: `${(p.guardado / custoMensalMedio()).toFixed(1).replace('.', ',')} meses`, forte: true }] : []),
                        ]} />
                      </Info>
                    </span>
                  </div>
                  <button className="icon-btn" onClick={() => setDialogo({ meta: p.m })} aria-label={`Editar ${p.m.nome}`} title="Editar"><Pencil size={16} /></button>
                </div>
                <div className="row wrap" style={{ padding: '0.75rem 1rem 1rem', gap: '0.5rem' }}>
                  <button className="btn sm primary" onClick={() => setMov({ p, tipo: 'guardar' })}><PiggyBank size={15} />Guardar agora</button>
                  <button className="btn sm" onClick={() => setMov({ p, tipo: 'resgatar' })} disabled={p.guardado <= 0}>Usar dinheiro</button>
                </div>
              </section>
            ))}
          </div>
        </>
      )}
      {dialogo && <MetaDialog meta={dialogo.meta} reserva={dialogo.reserva} onClose={() => setDialogo(null)} />}
      {mov && <MovimentarDialog p={mov.p} tipo={mov.tipo} onClose={() => setMov(null)} />}
    </div>
  );
}
