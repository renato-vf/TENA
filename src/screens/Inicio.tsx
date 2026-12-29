// Painel inicial: quanto tenho, quanto vou ter, quanto posso gastar e o que vence.
import { useState } from 'react';
import { AlertTriangle, ArrowRight, CalendarClock, CalendarDays, Landmark, Receipt, TrendingUp, Wallet, CheckCheck, CreditCard, HeartPulse, Scale, Target } from 'lucide-react';
import { store, useStore } from '../db/store';
import { contas, lancView, marcarVariosPagos } from '../db/ops';
import { gastosPorCategoria, livreParaGastar, paraQueFalta, projecaoDiaria, projecaoMeses, proximosVencimentos, resumoMes, saldoDisponivelHoje, saldoHoje, semDados as nadaAinda } from '../db/calc';
import { AbaHorizonte, Horizonte, ValorGrande, useAberturaDoInicio } from '../ui/horizonte';
import { GraficoBarrasMes } from '../ui/charts';
import { Money, MoneyVivo, Progress, Semaforo, Vazio } from '../ui/kit';
import { Info, Pop, PopLinhas } from '../ui/pop';
import { comValores, Vlr } from '../ui/privado';
import { ConferirSaldo } from './Config';
import type { Conta } from '../db/types';
import { PayBox } from './Mes';
import { LancamentoDialog } from './LancamentoDialog';
import { currentYm, diffDays, fmtBRL, fmtDayMonth, lastDay, monthName, plural, todayISO, weekday } from '../lib/format';
import { confirmar } from '../ui/servicos';
import { antesDoPagamento, avisarPagamento } from '../ui/pagamento';
import { saudeFinanceira, type Nivel } from '../db/analise';
import { cartoes, fatura, faturaAtual } from '../db/cartoes';
import { addMonths } from '../lib/format';
import { metas, progressoMeta } from '../db/metas';
import { abrirTutorial, irPara } from '../ui/navegar';
import { useDaTela } from '../ui/voltar';
import { useCelular } from '../ui/celular';
import { CartaoPrimeirosPassos } from './Tutorial';
import { LembreteCopia } from './Copias';
import { FechamentoDialog } from './Memorias';
import { proximoAEncerrar } from '../db/anos';
import { BookHeart } from 'lucide-react';
import { PossoComprarDialog } from './PossoComprar';

const DIA_EXTENSO = ['Domingo', 'Segunda-feira', 'Terça-feira', 'Quarta-feira', 'Quinta-feira', 'Sexta-feira', 'Sábado'];

const COR_NIVEL: Record<Nivel, string> = { otimo: 'var(--good)', bom: '#65a30d', atencao: 'var(--warn)', ruim: 'var(--bad)' };

const PESO: Record<Nivel, number> = { ruim: 0, atencao: 1, bom: 2, otimo: 3 };

function Termometro() {
  const s = saudeFinanceira();
  const celular = useCelular();
  const [aberto, setAberto] = useDaTela<string | null>('saude-aberto', null);
  const [todos, setTodos] = useDaTela('saude-todos', false);
  if (!s) return null;
  const r = 56;
  const pesam = [...s.indicadores].filter((i) => i.nivel === 'ruim' || i.nivel === 'atencao').sort((a, b) => PESO[a.nivel] - PESO[b.nivel]).slice(0, 2);
  const lista = todos ? s.indicadores : pesam;
  return (
    <div className="card saude">
      <div className="card-head">
        <HeartPulse size={18} />
        <h3>Saúde financeira</h3>
        <Info titulo="Como a nota é calculada">Uma nota de 0 a 100 a partir de 6 indicadores: quanto sobra da renda, reserva de emergência, contas em atraso, renda presa em parcelas, dias no vermelho e uso do limite dos cartões. Toque num indicador para ver a dica.</Info>
        <span className="spacer" />
        <button className="btn sm ghost" onClick={() => setTodos((v) => !v)} aria-expanded={todos}>{todos ? 'Ver menos' : celular ? 'Ver todos' : 'Ver os 6 indicadores'}</button>
      </div>
      <div className="saude-corpo">
        <div className="saude-nota">
          <div className="saude-anel" style={{ ['--cor' as string]: COR_NIVEL[s.nivel] }}>
            <svg width="136" height="136" viewBox="0 0 136 136" aria-hidden="true">
              <circle cx="68" cy="68" r={r} fill="none" stroke="var(--surface-3)" strokeWidth="11" />
              <circle className="saude-arco" cx="68" cy="68" r={r} fill="none" stroke="var(--cor)" strokeWidth="11" strokeLinecap="round"
                pathLength={100} strokeDasharray={`${Math.max(0.5, s.nota)} 100`} transform="rotate(-90 68 68)" />
            </svg>
            <div className="saude-num" style={{ color: COR_NIVEL[s.nivel] }}>{s.nota}</div>
          </div>
          <b>{s.rotulo}</b>
        </div>
        <div className={`saude-lista ${todos ? '' : 'compacta'}`}>
          {!todos && (
            <p className="saude-resumo">
              {pesam.length ? (pesam.length === 1 ? 'O que mais pesa na nota agora:' : 'O que mais pesa na nota agora:') : 'Tudo em ordem nos 6 indicadores. Continue assim.'}
            </p>
          )}
          {lista.map((i) => (
            <button key={i.id} className={`saude-item ${aberto === i.id ? 'on' : ''}`} onClick={() => setAberto(aberto === i.id ? null : i.id)} title={i.explica}>
              <span className="saude-dot" style={{ background: COR_NIVEL[i.nivel] }} />
              <span className="grow">{i.nome}</span>
              <b className="num">{i.valor}</b>
              {aberto === i.id && <span className="saude-dica">{i.explica} {i.dica}</span>}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

function ResumoCartoesMetas() {
  const lista = cartoes();
  const ms = metas().map(progressoMeta);
  if (!lista.length && !ms.length) return null;
  return (
    <div className="col" style={{ gap: '1rem' }}>
      {lista.length > 0 && (
        <div className="card">
          <div className="card-head">
            <CreditCard size={18} />
            <h3 className="grow">Faturas dos cartões</h3>
            <button className="btn sm ghost" onClick={() => irPara('cartoes')}>Ver cartões <ArrowRight size={14} /></button>
          </div>
          <div className="lista-simples lista-faturas">
            {lista.map((c) => {
              const atualYm = faturaAtual(c);
              const anterior = fatura(c.id, addMonths(atualYm, -1));
              const atual = anterior && (anterior.status === 'fechada' || anterior.status === 'atrasada') ? anterior.ym : atualYm;
              const f = fatura(c.id, atual);
              return (
                <button className="item clicavel" key={c.id} onClick={() => irPara('cartoes', { cartaoId: c.id, fatura: atual })}>
                  <span className="chip"><span className="bolinha" style={{ background: c.cor }} />{c.nome}</span>
                  <span className={`small grow ${f?.status === 'atrasada' ? 'neg' : 'muted'}`} style={{ textAlign: 'left' }}>
                    {!f ? '' : f.status === 'atrasada' ? `venceu em ${fmtDayMonth(f.vencimento)}` : f.status === 'paga' ? `paga · venceu em ${fmtDayMonth(f.vencimento)}` : `${f.status === 'fechada' ? 'fechada' : 'aberta'} · vence ${fmtDayMonth(f.vencimento)}`}
                  </span>
                  <Money v={f?.total ?? 0} className="bold" />
                </button>
              );
            })}
          </div>
        </div>
      )}
      {ms.length > 0 && (
        <div className="card">
          <div className="card-head">
            <Target size={18} />
            <h3 className="grow">Metas</h3>
            <button className="btn sm ghost" onClick={() => irPara('metas')}>Ver metas <ArrowRight size={14} /></button>
          </div>
          <div className="lista-simples">
            {ms.slice(0, 5).map((p) => (
              <div className="item" key={p.m.id}>
                <span style={{ width: '9rem', flexShrink: 0 }} className="ellipsis small">{p.m.icone} {p.m.nome}</span>
                <div className="grow"><Progress valor={p.guardado} total={p.m.alvo} /></div>
                <span className="num small">{Math.round(p.pct * 100)}%</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/** "32% a mais que em novembro" (ou a menos), só quando a diferença conta. */
function ComparacaoMes({ atual, antes, mes }: { atual: number; antes: number; mes: string }) {
  if (!antes) return atual ? <p className="pop-nota">Em {mes}, nada nesta categoria.</p> : null;
  const dif = atual - antes;
  const pct = Math.round((Math.abs(dif) / antes) * 100);
  if (pct < 5) return <p className="pop-nota">Quase igual a {mes} (<Vlr v={antes} />).</p>;
  return (
    <p className={`pop-nota comp-mes ${dif > 0 ? 'neg' : 'pos'}`}>
      {dif > 0 ? '▲' : '▼'} {pct}% a {dif > 0 ? 'mais' : 'menos'} que em {mes} (<Vlr v={antes} />).
    </p>
  );
}

export function InicioScreen(props: { irMes: (ym?: string) => void; irExtrato: () => void }) {
  useStore();
  const celular = useCelular();
  const [editar, setEditar] = useState<number | null>(null);
  const [simular, setSimular] = useState(false);
  const [encerrar, setEncerrar] = useState<number | null>(null);
  const [conferir, setConferir] = useState<Conta | null>(null);
  const anoParaEncerrar = store.file.isExample ? null : proximoAEncerrar();
  const hoje = todayISO();
  const ym = currentYm();
  const r = resumoMes(ym);
  const livre = livreParaGastar(ym);
  const saldo = saldoHoje();
  const emConta = saldoDisponivelHoje();
  const nomeMes = monthName(ym).toLowerCase();
  const listaContas = contas();
  const temResumo = cartoes().length > 0 || metas().length > 0;
  const proximos = proximosVencimentos(7);
  const atrasados = proximos.filter((l) => l.vencimento < hoje);
  const semana = proximos.filter((l) => l.vencimento >= hoje);
  const aReceber = lancView("l.status = 'aberto' AND l.vencimento <= ? AND s.tipo = 'entrada'", [`${ym}-31`]);
  const projecao = projecaoMeses(12);
  const negativo = projecao.find((p) => p.saldo < 0);
  const categorias = gastosPorCategoria(ym).slice(0, 7);
  // O mesmo gasto no mês anterior, para comparar (aparece nos detalhes de cada categoria).
  const anterior = new Map(gastosPorCategoria(addMonths(ym, -1)).map((g) => [g.id, g.comprometido]));
  const maxCat = Math.max(1, ...categorias.map((c) => Math.max(c.comprometido, c.limite ?? 0)));
  const dono = store.meta('dono');
  const vazio = Number(store.value('SELECT count(*) FROM lancamentos')) === 0;
  const abertura = useAberturaDoInicio();
  const fimMes = lastDay(ym);
  const pontos = projecaoDiaria(30, { semEntradasAbertas: livre.conservador, soDisponivel: true });
  const semDados = nadaAinda(livre);
  const estado = semDados ? 'neutro' : livre.livre <= 0 ? 'aperto' : livre.porDia < 3000 ? 'atencao' : 'folga';
  // O saldo atual é o das contas do dia a dia; esta linha soma todas (com uma conta só, leva o nome dela).
  const nomeDoTotal = listaContas.length === 1 ? listaContas[0].nome : 'Todas as contas';

  const quando = (data: string) => {
    const d = diffDays(hoje, data);
    if (d === 0) return 'hoje';
    if (d === 1) return 'amanhã';
    if (d < 0) return `há ${plural(-d, 'dia', 'dias')}`;
    return `${weekday(data)}, ${fmtDayMonth(data)}`;
  };

  return (
    <div className="content">
      <section className={`horizonte ${estado} ${abertura ? 'abrindo' : ''}`} aria-label="Resumo do mês">
        <div className="hz-brilho" aria-hidden="true" />
        <div className="hz-topo">
          <div>
            <p className="hz-data">{DIA_EXTENSO[new Date(`${hoje}T12:00:00`).getDay()]}, {Number(hoje.slice(8))} de {monthName(ym).toLowerCase()}</p>
            <h1 data-titulo="Início">{dono ? `Olá, ${dono.split(' ')[0]}.` : 'Seu mês'}</h1>
          </div>
          <div className="hz-acoes">
            <button className="btn hz-btn" onClick={() => setSimular(true)}><Scale size={16} /><span>Posso comprar?</span></button>
            <button className="btn hz-btn" onClick={props.irExtrato}><Receipt size={16} className="so-celular-flex" /><span>Extrato de {nomeMes}</span></button>
            <button className="btn hz-btn principal" onClick={() => props.irMes()}><CalendarDays size={16} className="so-celular-flex" /><span>Abrir {nomeMes}</span></button>
          </div>
        </div>
        <div className="hz-valores">
          <div className="hz-valor">
            <p className="hz-rotulo">Saldo atual</p>
            <ValorGrande v={emConta} contar={abertura} />
          </div>
          <div className="hz-livre">
            <p className="hz-rotulo">Livre para gastar até {fmtDayMonth(fimMes)}</p>
            {!semDados && (
              <p className="hz-livre-linha">
                <MoneyVivo v={Math.max(0, livre.livre)} className="hz-livre-valor" />
                <Semaforo livre={livre.livre} porDia={livre.porDia} />
              </p>
            )}
            <p className="hz-frase">
              {semDados ? (
                'Lance suas entradas e contas e o Trifena mostra aqui quanto dá para gastar.'
              ) : livre.livre > 0 ? (
                <>Cerca de <Vlr v={livre.porDia} /> por dia, sem o saldo ficar negativo.</>
              ) : livre.livre < 0 && livre.minimo ? (
                <>Faltam <Vlr v={-livre.livre} /> {comValores(paraQueFalta(livre))} até o fim do mês.</>
              ) : (
                `O saldo chega ao limite${livre.minimo ? ` em ${fmtDayMonth(livre.minimo.data)}` : ''}.`
              )}
            </p>
          </div>
        </div>
        {pontos.length > 1 && (celular
          ? !semDados && <AbaHorizonte pontos={pontos} fimMes={fimMes} minimo={livre.minimo} />
          : <Horizonte pontos={pontos} fimMes={fimMes} minimo={semDados ? null : livre.minimo} animar={abertura} />)}
      </section>

      <div className="card faixa">
        <Pop
          className="kpi"
          interativo
          titulo="Saldo por conta"
          largura={360}
          rotulo={`${nomeDoTotal}: ver o saldo por conta`}
          alvo={
            <>
              <span className="label"><Landmark size={15} /><span className="ellipsis">{nomeDoTotal}</span><span className="kpi-mais" aria-hidden="true" /></span>
              <MoneyVivo v={saldo} className="value" />
            </>
          }
        >
          <div className="pop-contas">
            {listaContas.map((c) => (
              <div key={c.id}>
                <span className="bolinha" style={{ background: c.cor }} />
                <span className="grow ellipsis">{c.nome}</span>
                <Money v={saldoHoje(c.id)} className="bold" />
                <button className="btn sm ghost" onClick={() => setConferir(c)}>Conferir</button>
              </div>
            ))}
          </div>
          <p className="pop-nota">O saldo do banco está diferente? Use <b>Conferir</b> para igualar.</p>
        </Pop>
        <Pop
          className="kpi"
          titulo="Como fecha o mês"
          rotulo="Previsto no fim do mês: ver a conta"
          alvo={
            <>
              <span className="label"><TrendingUp size={15} />Previsto no fim do mês<span className="kpi-mais" aria-hidden="true" /></span>
              <MoneyVivo v={r.fim} className="value" />
            </>
          }
        >
          <PopLinhas linhas={[
            { r: livre.contasFora.length ? 'Hoje, em todas as contas' : 'Saldo atual', v: fmtBRL(saldo) },
            { r: 'Ainda entra', v: `+ ${fmtBRL(r.vaiEntrar)}` },
            { r: 'Ainda sai', v: `− ${fmtBRL(r.vaiSair)}` },
            { r: 'Fim do mês', v: fmtBRL(r.fim), forte: true },
          ]} />
        </Pop>
        <Pop
          className="kpi"
          titulo={aReceber.length ? 'Ainda vai entrar' : undefined}
          rotulo="A receber este mês: ver o quê"
          alvo={
            <>
              <span className="label"><Wallet size={15} />A receber este mês<span className="kpi-mais" aria-hidden="true" /></span>
              <MoneyVivo v={aReceber.reduce((s, l) => s + l.valor_previsto, 0)} className="value pos" />
            </>
          }
        >
          {aReceber.length ? (
            <PopLinhas linhas={aReceber.slice(0, 6).map((l) => ({ r: <>{l.descricao} <span className="muted">· {fmtDayMonth(l.vencimento)}</span></>, v: fmtBRL(l.valor_previsto) }))} />
          ) : (
            <p className="pop-texto">Nenhuma entrada em aberto neste mês.</p>
          )}
        </Pop>
      </div>
      {conferir && <ConferirSaldo conta={conferir} onClose={() => setConferir(null)} />}

      <CartaoPrimeirosPassos abrir={(p) => abrirTutorial(p)} />
      <LembreteCopia />
      {anoParaEncerrar !== null && (
        <div className="alerta info">
          <BookHeart size={18} />
          <span className="grow">
            <b>{anoParaEncerrar} terminou!</b> Encerre o ano para guardar as memórias e ver o relatório de como foi.
            {' '}Se não encerrar, ele é encerrado sozinho depois de 31/01/{anoParaEncerrar + 1}.
          </span>
          <button className="btn primary sm" onClick={() => setEncerrar(anoParaEncerrar)}>Encerrar {anoParaEncerrar}</button>
        </div>
      )}
      {encerrar !== null && <FechamentoDialog ano={encerrar} onClose={(ok) => { const a = encerrar; setEncerrar(null); if (ok) irPara('memorias', { relatorio: a }); }} />}
      {vazio && store.meta('tutorial', '') !== 'pendente' && store.meta('tutorial', '') !== 'andamento' && (
        <div className="card card-pad">
          <Vazio
            icone={<CalendarClock size={36} className="muted" />}
            titulo="Sua planilha está pronta para começar"
            texto="Abra o mês e adicione suas entradas e contas. As contas fixas aparecem sozinhas nos próximos meses."
            acao={<button className="btn primary" onClick={() => props.irMes()}>Adicionar minhas contas</button>}
          />
        </div>
      )}

      {negativo && (
        <div className="alerta erro">
          <AlertTriangle size={18} />
          <span>
            Pela previsão, o saldo fecha <b>negativo em {monthName(negativo.ym).toLowerCase()}</b> (<Vlr v={negativo.saldo} />). Veja a visão do ano para
            se planejar.
          </span>
        </div>
      )}

      <Termometro />
      <div className="grid grid-2">
        <div className="card">
          <div className="card-head">
            <CalendarClock size={18} />
            <h3 className="grow">Vencendo e atrasado</h3>
            {atrasados.length > 1 && (
              <button
                className="btn sm ghost"
                onClick={async () => {
                  const ok = await confirmar({
                    titulo: 'Marcar atrasados como pagos?',
                    mensagem: `${plural(atrasados.length, 'lançamento atrasado será marcado como pago', 'lançamentos atrasados serão marcados como pagos')}, na data de cada vencimento.`,
                    confirmar: 'Marcar como pagos',
                  });
                  if (ok) {
                    const antes = antesDoPagamento();
                    marcarVariosPagos(atrasados.map((l) => l.id));
                    avisarPagamento(antes, `${plural(atrasados.length, 'lançamento marcado', 'lançamentos marcados')} como pago.`);
                  }
                }}
              >
                <CheckCheck size={15} /> Marcar atrasados
              </button>
            )}
          </div>
          {proximos.length ? (
            <div className="lista-simples">
              {[...atrasados, ...semana].map((l) => (
                <div className="item" key={l.id}>
                  <PayBox l={l} />
                  <button className="cell-edit grow" style={{ textAlign: 'left' }} onClick={() => setEditar(l.id)}>
                    <span className="bold">{l.descricao}</span>
                    {l.parcelas ? <span className="tag" style={{ marginLeft: 6 }}>{l.parcela}/{l.parcelas}</span> : null}
                    <br />
                    <span className={`small ${l.vencimento < hoje ? 'neg' : l.vencimento === hoje ? 'warn-text' : 'muted'}`}>
                      {l.vencimento < hoje ? 'venceu ' : 'vence '}
                      {quando(l.vencimento)} · {l.secao_nome}
                    </span>
                  </button>
                  <Money v={l.tipo === 'entrada' ? l.valor_previsto : -l.valor_previsto} colorir={l.tipo === 'entrada'} />
                </div>
              ))}
            </div>
          ) : (
            <p className="muted small" style={{ padding: '1rem 1.25rem' }}>Nada vencendo nos próximos 7 dias. 🎉</p>
          )}
        </div>

        <div className="card">
          <div className="card-head">
            <h3 className="grow">Gastos do mês por categoria</h3>
          </div>
          {categorias.length ? (
            <div className="lista-simples">
              {categorias.map((c) => (
                <Pop
                  key={c.id ?? 'sem'}
                  className="item cat-linha"
                  titulo={`${c.icone ?? ''} ${c.nome}`.trim()}
                  rotulo={`${c.nome}: ${fmtBRL(c.comprometido)}`}
                  alvo={
                    <>
                      <span className="ellipsis cat-nome">{c.icone} {c.nome}</span>
                      <div className="grow" style={{ minWidth: 40 }}><Progress valor={c.comprometido} total={c.limite ?? maxCat} /></div>
                      <span className={`num right cat-valor ${c.limite && c.comprometido > c.limite ? 'neg' : ''}`}>{fmtBRL(c.comprometido)}</span>
                    </>
                  }
                >
                  <PopLinhas linhas={[
                    { r: 'Já pago', v: fmtBRL(c.pago) },
                    { r: 'Ainda vence no mês', v: fmtBRL(Math.max(0, c.comprometido - c.pago)) },
                    ...(c.limite ? [{ r: 'Limite do mês', v: fmtBRL(c.limite) }, { r: c.comprometido > c.limite ? 'Passou do limite' : 'Ainda cabe', v: fmtBRL(Math.abs(c.limite - c.comprometido)), forte: true }] : []),
                  ]} />
                  <ComparacaoMes atual={c.comprometido} antes={anterior.get(c.id) ?? 0} mes={monthName(addMonths(ym, -1)).toLowerCase()} />
                  {!c.limite && <p className="pop-nota">Dá para definir um limite mensal em Configurações › Categorias.</p>}
                </Pop>
              ))}
            </div>
          ) : (
            <p className="muted small" style={{ padding: '1rem 1.25rem' }}>Os gastos com categoria aparecem aqui.</p>
          )}
        </div>
      </div>
      <div className={`grid ${temResumo ? 'grid-2' : ''}`}>
        {!semDados && <div className="card">
          <div className="card-head">
            <h3>Saldo previsto no fim de cada mês</h3>
            <Info>Conta tudo o que já está lançado, inclusive contas fixas e parcelas futuras. {celular ? 'Toque' : 'Passe o mouse ou toque'} numa barra para ver o valor.</Info>
          </div>
          <div className="card-pad">
            <GraficoBarrasMes titulo="Saldo previsto no fim de cada mês" itens={projecao.map((p) => ({ ym: p.ym, valor: p.saldo, destaque: p.ym === ym }))} />
          </div>
        </div>}
        <ResumoCartoesMetas />
      </div>
      {editar !== null && <LancamentoDialog id={editar} onClose={() => setEditar(null)} />}
      {simular && <PossoComprarDialog onClose={() => setSimular(false)} />}
    </div>
  );
}
