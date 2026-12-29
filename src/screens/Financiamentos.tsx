// Aba Financiamentos: carro, casa, empréstimos e consórcios, com a taxa de juros
// descoberta sozinha, saldo devedor, simulação de antecipação e quitação.
import { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, FastForward, Landmark, Pencil, Plus, Trash2 } from 'lucide-react';
import { store, useStore } from '../db/store';
import { contas } from '../db/ops';
import {
  TIPOS_FIN, anteciparParcelas, categoriaSugerida, compromissoMensal, criarFinanciamento, editarFinanciamento, excluirFinanciamento, financiamentos,
  atualizarSaldoReal, parcelasDoFinanciamento, resumoFinanciamento, simularAntecipacao, tipoFin, type ResumoFinanciamento,
} from '../db/financiamentos';
import type { Categoria, Financiamento, TipoFinanciamento } from '../db/types';
import { ColorPicker, Field, Modal, MoneyInput, Progress, Vazio } from '../ui/kit';
import { dicaDesfazer } from '../ui/celular';
import { GraficoBarrasMes } from '../ui/charts';
import { confirmar, toast } from '../ui/servicos';
import { addMonths, currentYm, dateInMonth, fmtBRL, fmtDate, monthShort, plural, todayISO, ymOf } from '../lib/format';
import { Info, PopLinhas } from '../ui/pop';
import { toastDesfazer } from '../ui/desfazer';
import { Vlr } from '../ui/privado';
import { useCelular } from '../ui/celular';

function FinanciamentoDialog(props: { f?: Financiamento; onClose: () => void }) {
  const f = props.f;
  const listaContas = contas();
  const categorias = store.all<Categoria>("SELECT * FROM categorias WHERE ativa = 1 AND tipo = 'saida' ORDER BY ordem, nome");
  const [nome, setNome] = useState(f?.nome ?? '');
  const [tipo, setTipo] = useState<TipoFinanciamento>(f?.tipo ?? 'veiculo');
  const [credor, setCredor] = useState(f?.credor ?? '');
  const [saldoReal, setSaldoReal] = useState<number | null>(f?.saldo_real ?? null);
  const [parcela, setParcela] = useState<number | null>(f?.valor_parcela ?? null);
  const [total, setTotal] = useState(f?.parcelas ?? 48);
  const [pagas, setPagas] = useState(f?.pagas_antes ?? 0);
  const [primeira, setPrimeira] = useState(f?.primeira ?? dateInMonth(addMonths(currentYm(), 1), 10));
  const [contaId, setContaId] = useState<number | null>(f?.conta_id ?? listaContas[0]?.id ?? null);
  const [categoriaId, setCategoriaId] = useState<number | null>(f ? f.categoria_id : categoriaSugerida('veiculo'));
  const [cor, setCor] = useState(f?.cor ?? '#0891b2');
  const [obs, setObs] = useState(f?.observacao ?? '');
  const [erro, setErro] = useState('');

  const restantes = Math.max(0, total - pagas);
  const somaRestante = (parcela ?? 0) * restantes;
  const ultima = addMonths(ymOf(primeira), restantes - 1);

  const salvar = () => {
    if (!nome.trim()) return setErro('Dê um nome (ex.: Carro, Apartamento, Empréstimo do banco).');
    if (!parcela || parcela <= 0) return setErro('Informe o valor da parcela.');
    if (!(total >= 1)) return setErro('Informe o número total de parcelas.');
    if (pagas >= total) return setErro('As parcelas já pagas precisam ser menos que o total. Se já terminou, não precisa cadastrar.');
    const dados = { nome, tipo, credor, saldo_real: saldoReal, valor_parcela: parcela, parcelas: total, pagas_antes: pagas, primeira, conta_id: contaId, categoria_id: categoriaId, cor, observacao: obs };
    if (f) editarFinanciamento(f.id, dados);
    else criarFinanciamento(dados);
    toast(f ? 'Financiamento atualizado.' : `Financiamento criado: ${restantes} parcelas lançadas nos meses.`);
    props.onClose();
  };

  return (
    <Modal
      titulo={f ? `Editar ${f.nome}` : 'Novo financiamento ou empréstimo'}
      onClose={props.onClose}
      largo
      rodape={
        <>
          {f && (
            <button className="btn ghost" onClick={async () => {
              const ok = await confirmar({ titulo: `Excluir ${f.nome}?`, mensagem: `As parcelas em aberto saem dos meses. As já pagas ficam como histórico. ${dicaDesfazer()}`, confirmar: 'Excluir', perigo: true });
              if (!ok) return;
              excluirFinanciamento(f.id);
              toastDesfazer('Financiamento excluído.');
              props.onClose();
            }}><Trash2 size={16} />Excluir</button>
          )}
          <span className="spacer" />
          <button className="btn" onClick={props.onClose}>Cancelar</button>
          <button className="btn primary" onClick={salvar}>{f ? 'Salvar' : 'Criar'}</button>
        </>
      }
    >
      <div className="form-grid">
        <Field label="Nome" htmlFor="fi-nome">
          <input id="fi-nome" className="input" autoFocus value={nome} placeholder="Ex.: Carro, Apartamento" onChange={(e) => { setNome(e.target.value); setErro(''); }} />
        </Field>
        <Field label="Tipo" htmlFor="fi-tipo">
          <select id="fi-tipo" className="input" value={tipo} onChange={(e) => {
            const t = e.target.value as TipoFinanciamento;
            setTipo(t);
            if (!f) setCategoriaId(categoriaSugerida(t));
          }}>
            {TIPOS_FIN.map((t) => <option key={t.id} value={t.id}>{t.icone} {t.nome}</option>)}
          </select>
        </Field>
        <Field label="Banco ou financeira" htmlFor="fi-credor">
          <input id="fi-credor" className="input" value={credor} placeholder="Opcional" onChange={(e) => setCredor(e.target.value)} />
        </Field>
        <Field label="Valor da parcela" htmlFor="fi-parcela">
          <MoneyInput id="fi-parcela" value={parcela} onChange={(v) => { setParcela(v); setErro(''); }} />
        </Field>
        <Field label="Total de parcelas do contrato" htmlFor="fi-total">
          <input id="fi-total" type="number" min={1} max={600} className="input" value={total} onChange={(e) => setTotal(Math.max(1, Math.min(600, Number(e.target.value) || 1)))} />
        </Field>
        <Field label="Parcelas já pagas" htmlFor="fi-pagas" hint="Antes de começar a usar o Trifena.">
          <input id="fi-pagas" type="number" min={0} max={599} className="input" value={pagas} onChange={(e) => setPagas(Math.max(0, Number(e.target.value) || 0))} />
        </Field>
        <Field label={`Vencimento da próxima parcela (${pagas + 1}ª)`} htmlFor="fi-prim">
          <input id="fi-prim" type="date" className="input" value={primeira} onChange={(e) => setPrimeira(e.target.value)} />
        </Field>
        <Field label="Quanto falta pagar hoje (valor real)" htmlFor="fi-real"
          hint="Opcional. É o valor para quitar que aparece no app do banco ou no boleto de quitação. Com ele, o Trifena mostra quanto você economiza adiantando parcelas.">
          <MoneyInput id="fi-real" value={saldoReal} onChange={setSaldoReal} placeholder="Opcional" />
        </Field>
        {listaContas.length > 1 && (
          <Field label="Sai de qual conta" htmlFor="fi-conta">
            <select id="fi-conta" className="input" value={contaId ?? ''} onChange={(e) => setContaId(Number(e.target.value))}>
              {listaContas.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
            </select>
          </Field>
        )}
        <Field label="Categoria" htmlFor="fi-cat">
          <select id="fi-cat" className="input" value={categoriaId ?? ''} onChange={(e) => setCategoriaId(e.target.value ? Number(e.target.value) : null)}>
            <option value="">Sem categoria</option>
            {categorias.map((c) => <option key={c.id} value={c.id}>{c.icone ? `${c.icone} ` : ''}{c.nome}</option>)}
          </select>
        </Field>
        <div className="full col"><span className="field-label">Cor</span><ColorPicker value={cor} onChange={setCor} /></div>
        <Field label="Observação" className="full" htmlFor="fi-obs">
          <input id="fi-obs" className="input" value={obs} placeholder="Ex.: número do contrato" onChange={(e) => setObs(e.target.value)} />
        </Field>
      </div>
      {parcela ? (
        <div className="alerta info small">
          <Landmark size={16} />
          <span>
            {restantes} {restantes === 1 ? 'parcela' : 'parcelas'} de <Vlr v={parcela} /> entram nos meses, de {monthShort(ymOf(primeira))} a {monthShort(ultima)}.
            {' '}Somando as que faltam: <b><Vlr v={somaRestante} /></b>.
            {saldoReal && saldoReal < somaRestante ? (
              <> Quitando hoje por <b><Vlr v={saldoReal} /></b>, você deixa de pagar <b className="pos"><Vlr v={somaRestante - saldoReal} /></b>.</>
            ) : null}
          </span>
        </div>
      ) : null}
      {erro && <div className="alerta erro small">{erro}</div>}
    </Modal>
  );
}

function AnteciparDialog(props: { r: ResumoFinanciamento; onClose: () => void }) {
  const { r } = props;
  const [qtd, setQtd] = useState(Math.min(3, r.restantes));
  const a = useMemo(() => simularAntecipacao(r, qtd), [r, qtd]);
  const [valor, setValor] = useState<number | null>(null);
  const [data, setData] = useState(todayISO());
  const pago = valor ?? a.valorComDesconto;
  return (
    <Modal
      titulo={`Adiantar parcelas — ${r.f.nome}`}
      onClose={props.onClose}
      largo
      rodape={
        <>
          <span className="spacer" />
          <button className="btn" onClick={props.onClose}>Fechar</button>
          <button className="btn primary" onClick={async () => {
            const ok = await confirmar({
              titulo: a.quita ? 'Registrar a quitação?' : `Registrar a antecipação de ${a.qtd} parcelas?`,
              mensagem: `Entra um pagamento de ${fmtBRL(pago)} em ${fmtDate(data)} e ${a.quita ? 'todas as parcelas em aberto saem' : `as ${a.qtd} últimas parcelas saem`} dos meses. Faça isso depois de pagar no banco.`,
              confirmar: 'Registrar',
            });
            if (!ok) return;
            anteciparParcelas(r.f.id, a.qtd, pago, data);
            toastDesfazer(a.quita ? 'Financiamento quitado. Parabéns!' : 'Antecipação registrada.');
            props.onClose();
          }}>{a.quita ? 'Registrar quitação' : 'Registrar antecipação'}</button>
        </>
      }
    >
      <p className="small muted" style={{ marginTop: 0 }}>
        Adiantar parcelas tira juros: o banco desconta as parcelas do fim do contrato. Simule aqui e, depois de pagar no banco, registre.
      </p>
      <div className="col" style={{ gap: '0.375rem' }}>
        <label className="field-label" htmlFor="an-qtd">Quantas parcelas adiantar: <b>{qtd}</b> de {r.restantes}</label>
        <input id="an-qtd" type="range" min={1} max={r.restantes} value={qtd} onChange={(e) => { setQtd(Number(e.target.value)); setValor(null); }} />
      </div>
      <div className="grid grid-3" style={{ margin: '0.75rem 0' }}>
        <div className="kpi card"><span className="label">Valor cheio</span><span className="value num">{fmtBRL(a.valorCheio)}</span></div>
        <div className="kpi card destaque"><span className="label">Pagando hoje (estimado)</span><span className="value num">{fmtBRL(a.valorComDesconto)}</span></div>
        <div className="kpi card"><span className="label">Você economiza</span><span className="value num pos">{fmtBRL(a.economia)}</span></div>
      </div>
      <div className="form-grid">
        <Field label="Valor que o banco cobrou" htmlFor="an-valor" hint="Use o valor do boleto de antecipação.">
          <MoneyInput id="an-valor" value={pago} onChange={setValor} />
        </Field>
        <Field label="Data do pagamento" htmlFor="an-data">
          <input id="an-data" type="date" className="input" max={todayISO()} value={data} onChange={(e) => setData(e.target.value)} />
        </Field>
      </div>
    </Modal>
  );
}

function ValorRealDialog(props: { r: ResumoFinanciamento; onClose: () => void }) {
  const [valor, setValor] = useState<number | null>(props.r.f.saldo_real && props.r.f.saldo_real_em === todayISO() ? props.r.f.saldo_real : null);
  const salvar = () => {
    atualizarSaldoReal(props.r.f.id, valor);
    toast(valor ? 'Valor real atualizado.' : 'Valor real removido.');
    props.onClose();
  };
  return (
    <Modal titulo={`Quanto falta pagar — ${props.r.f.nome}`} onClose={props.onClose} rodape={<>
      <span className="spacer" />
      <button className="btn" onClick={props.onClose}>Cancelar</button>
      <button className="btn primary" onClick={salvar}>Salvar</button>
    </>}>
      <p className="small muted" style={{ marginTop: 0 }}>
        Veja no app do banco o valor para quitar hoje (às vezes chamado de "saldo devedor" ou "valor de quitação"). As {props.r.restantes} parcelas que faltam somam <Vlr v={props.r.valorRestante} />.
      </p>
      <Field label="Valor para quitar hoje" htmlFor="vr-valor">
        <MoneyInput id="vr-valor" value={valor} onChange={setValor} autoFocus onEnter={salvar} />
      </Field>
      {valor && valor < props.r.valorRestante ? (
        <p className="small" style={{ marginBottom: 0 }}>Quitando hoje, você deixa de pagar <b className="pos"><Vlr v={props.r.valorRestante - valor} /></b>.</p>
      ) : null}
    </Modal>
  );
}

function CardFinanciamento({ r, editar, antecipar, atualizar }: { r: ResumoFinanciamento; editar: () => void; antecipar: () => void; atualizar: () => void }) {
  const celular = useCelular();
  const [aberto, setAberto] = useState(false);
  const t = tipoFin(r.f.tipo);
  const total = r.pagas + r.restantes;
  return (
    <section className="card fin" style={{ ['--cor' as string]: r.f.cor }}>
      <div className="fin-head">
        <span className="fin-icone" aria-hidden="true">{t.icone}</span>
        <div className="grow col" style={{ gap: 0, minWidth: 0 }}>
          <b className="ellipsis">{r.f.nome}</b>
          <span className="small muted">{t.nome}{r.f.credor ? ` · ${r.f.credor}` : ''}</span>
        </div>
        {r.f.quitado_em ? <span className="tag pago">Quitado em {fmtDate(r.f.quitado_em)}</span> : r.atrasadas ? <span className="tag atrasado">{plural(r.atrasadas, 'parcela atrasada', 'parcelas atrasadas')}</span> : null}
        <button className="icon-btn" onClick={editar} aria-label={`Editar ${r.f.nome}`} title="Editar"><Pencil size={16} /></button>
      </div>
      <div style={{ padding: '0 1rem' }}>
        <Progress valor={r.pagas} total={total} />
        <div className="row small" style={{ marginTop: '0.25rem' }}>
          <span className="grow"><b>{r.pagas}</b> de {total} pagas ({total ? Math.round((r.pagas / total) * 100) : 0}%)</span>
          {r.f.antecipadas > 0 && <span className="muted">{plural(r.f.antecipadas, 'adiantada', 'adiantadas')}</span>}
        </div>
      </div>
      <div className="fin-numeros">
        <div><span className="label">Parcela</span><span className="num">{fmtBRL(r.f.valor_parcela)}</span></div>
        <div><span className="label">Falta pagar</span><span className="num">{fmtBRL(r.valorRestante)}</span></div>
        <div><span className="label">Termina em</span><span className="num dia">{r.ultima ? monthShort(r.ultima) : '—'}</span></div>
      </div>
      {!r.f.quitado_em && r.restantes > 0 && (
        <p className="fin-economia">
          {r.origemSaldo === 'soma' ? (
            <span className="muted">Informe quanto falta pagar hoje para ver quanto economiza quitando.</span>
          ) : r.economiaQuitando > 0 ? (
            <span>Quitando hoje, você deixaria de pagar {r.origemSaldo === 'estimado' ? 'cerca de ' : ''}<b className="pos num">{fmtBRL(r.economiaQuitando)}</b>.</span>
          ) : <span className="muted">Quitar hoje não traz desconto.</span>}
          <Info titulo="De onde vem esse valor">
            {r.f.saldo_real_em
              ? `Usa o valor de quitação que você informou em ${fmtDate(r.f.saldo_real_em)}. Nos dias seguintes ele vira uma estimativa: atualize quando olhar o app do banco.`
              : 'Informe o valor de quitação que o banco mostra hoje. O Trifena compara com a soma das parcelas que faltam.'}
          </Info>
        </p>
      )}
      <div className="row wrap" style={{ padding: '0 1rem 1rem', gap: '0.5rem' }}>
        {!r.f.quitado_em && r.restantes > 0 && <button className="btn sm" onClick={antecipar}><FastForward size={15} />Adiantar ou quitar</button>}
        <button className="btn ghost sm" onClick={() => setAberto((v) => !v)} aria-expanded={aberto}>{aberto ? <ChevronUp size={15} /> : <ChevronDown size={15} />}{aberto ? 'Menos detalhes' : 'Mais detalhes'}</button>
      </div>
      {aberto && (
        <div className="fin-detalhes">
          <PopLinhas linhas={[
            { r: 'Próxima parcela', v: r.proxima ? fmtDate(r.proxima.vencimento) : '—' },
            { r: r.origemSaldo === 'estimado' ? 'Para quitar hoje (estimado)' : 'Para quitar hoje', v: r.origemSaldo === 'soma' ? '—' : fmtBRL(r.saldoDevedor) },
            { r: 'Já pago', v: fmtBRL(r.totalPago) },
            ...(r.f.antecipadas > 0 ? [{ r: 'Parcelas adiantadas', v: String(r.f.antecipadas) }] : []),
          ]} />
          {!r.f.quitado_em && r.restantes > 0 && (
            <button type="button" className="btn sm ghost" onClick={atualizar}>{r.f.saldo_real ? 'Atualizar o valor para quitar' : 'Informar o valor para quitar'}</button>
          )}
        </div>
      )}
      {aberto && (
        <div className="tabela-scroll" style={{ maxHeight: '22rem', borderTop: '1px solid var(--border)' }}>
          <table className="grade fin-parcelas">
            <thead><tr><th>Parcela</th><th>Vencimento</th><th className="right">Valor</th><th>Situação</th></tr></thead>
            <tbody>
              {parcelasDoFinanciamento(r.f.id).map((l) => (
                <tr key={l.id} className={l.status === 'pago' ? 'pago' : l.vencimento < todayISO() ? 'atrasado' : ''}>
                  <td>{l.parcela ? `${l.parcela}/${l.parcelas}` : l.descricao}</td>
                  <td className="num dia">{fmtDate(l.vencimento)}</td>
                  <td className="right num">{fmtBRL(l.status === 'pago' ? l.valor_pago : l.valor_previsto)}</td>
                  <td className="small">{l.status === 'pago' ? (celular ? 'Paga' : `Paga em ${fmtDate(l.data_pagamento)}`) : l.vencimento < todayISO() ? 'Atrasada' : 'A pagar'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export function FinanciamentosScreen() {
  useStore();
  const lista = financiamentos();
  const resumos = lista.map(resumoFinanciamento);
  const ativos = resumos.filter((r) => !r.f.quitado_em && r.restantes > 0);
  const encerrados = resumos.filter((r) => r.f.quitado_em || r.restantes === 0);
  const [dialogo, setDialogo] = useState<{ f?: Financiamento } | null>(null);
  const [antecipar, setAntecipar] = useState<ResumoFinanciamento | null>(null);
  const [valorReal, setValorReal] = useState<ResumoFinanciamento | null>(null);
  const comp = compromissoMensal(12);
  const devido = ativos.reduce((s, r) => s + r.saldoDevedor, 0);
  const restante = ativos.reduce((s, r) => s + r.valorRestante, 0);
  const porMes = comp[0]?.valor ?? 0;
  const livreEm = ativos.reduce<string | null>((m, r) => (r.ultima && (!m || r.ultima > m) ? r.ultima : m), null);

  return (
    <div className="content">
      <div className="page-head">
        <div>
          <h1>Financiamentos e empréstimos</h1>
          <div className="sub">Parcelas que entram sozinhas em cada mês. <Info titulo="Como funciona">Carro, casa, empréstimo, consignado ou consórcio. Informe quanto falta pagar hoje (o valor de quitação que o banco mostra) para ver quanto você economiza adiantando parcelas.</Info></div>
        </div>
        <span className="spacer" />
        <button className="btn primary" onClick={() => setDialogo({})}><Plus size={16} />Novo financiamento</button>
      </div>

      {!lista.length ? (
        <div className="card">
          <Vazio icone={<Landmark size={30} />} titulo="Nenhum financiamento cadastrado"
            texto="Informe a parcela, o número de parcelas e quantas já pagou. Se souber quanto falta pagar hoje (o valor de quitação do banco), o Trifena mostra quanto você economiza quitando ou adiantando parcelas."
            acao={<button className="btn primary" onClick={() => setDialogo({})}><Plus size={16} />Cadastrar financiamento</button>} />
        </div>
      ) : (
        <>
          <div className="grid grid-4">
            <div className="kpi card destaque"><span className="label">Sai por mês agora</span><span className="value num">{fmtBRL(porMes)}</span></div>
            <div className="kpi card"><span className="label">Falta pagar</span><span className="value num">{fmtBRL(restante)}</span></div>
            <div className="kpi card"><span className="label">Para quitar tudo hoje <Info>Pelo valor de quitação que você informou em cada financiamento. Sem ele, o Trifena estima.</Info></span><span className="value num">{fmtBRL(devido)}</span></div>
            <div className="kpi card"><span className="label">Livre das parcelas em</span><span className="value">{livreEm ? monthShort(livreEm) : '—'}</span></div>
          </div>
          <div className="fin-grid">
            {ativos.map((r) => <CardFinanciamento key={r.f.id} r={r} editar={() => setDialogo({ f: r.f })} antecipar={() => setAntecipar(r)} atualizar={() => setValorReal(r)} />)}
          </div>
          {ativos.length > 1 && (
            <div className="grid grid-2">
              <section className="card">
                <div className="card-head"><h3>Quanto sai por mês</h3><Info>Soma das parcelas de todos os financiamentos nos próximos 12 meses.</Info></div>
                <div style={{ padding: '0.375rem 0.75rem' }}><GraficoBarrasMes itens={comp.map((c) => ({ ym: c.ym, valor: c.valor }))} titulo="Financiamentos por mês" /></div>
              </section>
              <section className="card">
                <div className="card-head"><h3>Quando cada um termina</h3><Info>Quando um financiamento termina, a parcela vira folga no mês: um bom momento para aumentar uma meta.</Info></div>
                <div className="lista-simples">
                  {[...ativos].sort((a, b) => (a.ultima ?? '').localeCompare(b.ultima ?? '')).map((r) => (
                    <div className="item" key={r.f.id}>
                      <span aria-hidden="true">{tipoFin(r.f.tipo).icone}</span>
                      <span className="grow ellipsis"><b>{r.f.nome}</b> <span className="small muted">· <Vlr v={r.f.valor_parcela} />/mês</span></span>
                      <span className="small">{plural(r.restantes, 'parcela', 'parcelas')}</span>
                      <b className="num dia">{r.ultima ? monthShort(r.ultima) : '—'}</b>
                    </div>
                  ))}
                </div>
              </section>
            </div>
          )}
          {encerrados.length > 0 && (
            <>
              <h3 style={{ marginTop: '0.5rem' }}>Encerrados</h3>
              <div className="fin-grid">
                {encerrados.map((r) => <CardFinanciamento key={r.f.id} r={r} editar={() => setDialogo({ f: r.f })} antecipar={() => setAntecipar(r)} atualizar={() => setValorReal(r)} />)}
              </div>
            </>
          )}
        </>
      )}
      {dialogo && <FinanciamentoDialog f={dialogo.f} onClose={() => setDialogo(null)} />}
      {antecipar && <AnteciparDialog r={antecipar} onClose={() => setAntecipar(null)} />}
      {valorReal && <ValorRealDialog r={valorReal} onClose={() => setValorReal(null)} />}
    </div>
  );
}
