// Aba Memórias: cada ano guardado. Quando o ano termina ele é encerrado (não muda
// mais), e dá para rever como foi, tirar o extrato e o relatório do ano em PDF.
import { useMemo, useState, type ReactNode } from 'react';
import { ArrowLeft, BookHeart, CheckCircle2, Lock, Printer, Receipt, RotateCcw, Share, Sparkles, TrendingUp } from 'lucide-react';
import { store, useStore } from '../db/store';
import { resumoAno } from '../db/calc';
import { anosDaPlanilha, encerradoEm, estadoDoAno, fecharAno, pendentesDoAno, proximoAEncerrar, reabrirAno, type AcaoPendentes } from '../db/anos';
import { extratoDoPeriodo, montarRelatorio, noPeriodo, type Periodo, type Relatorio } from '../db/relatorio';
import { GraficoBarrasMes, GraficoEntradasSaidas } from '../ui/charts';
import { Modal, Money, Progress, Seg, Switch } from '../ui/kit';
import { MarcaT, PalavraTrifena } from '../ui/marca';
import { confirmar, toast } from '../ui/servicos';
import { fmtBRL, fmtDate, fmtDayMonth, monthName, monthShort, plural, todayISO } from '../lib/format';
import { Info } from '../ui/pop';
import { enviarPdf, montaPdf } from '../ui/pdf';
import { pdfRelatorio } from '../pdf/documentos';
import { antesDeEntrar, esquecerDaTela, useDaTela, useVoltar } from '../ui/voltar';
import { comValores, usePrivado, Vlr } from '../ui/privado';

// ---------- fechamento do ano ----------

export function FechamentoDialog(props: { ano: number; onClose: (fechou: boolean) => void }) {
  const { ano } = props;
  const pend = pendentesDoAno(ano);
  const saidas = pend.filter((l) => l.tipo === 'saida');
  const entradas = pend.filter((l) => l.tipo === 'entrada');
  const [acao, setAcao] = useState<AcaoPendentes>('manter');
  const [texto, setTexto] = useState('');
  const [ok, setOk] = useState(false);
  const opcoes: { v: AcaoPendentes; titulo: string; texto: string }[] = [
    { v: 'manter', titulo: 'Deixar em aberto', texto: 'Continuam aparecendo como atrasadas. Quando pagar, marque como pago: o pagamento entra com a data do dia.' },
    { v: 'pagar', titulo: 'Já foi tudo pago', texto: 'Marca todas como pagas na data do vencimento, pelo valor previsto.' },
    { v: 'cancelar', titulo: 'Não vão acontecer', texto: 'Marca como canceladas. Elas saem das contas do ano.' },
  ];
  return (
    <Modal
      titulo={`Encerrar ${ano}`}
      onClose={() => props.onClose(false)}
      largo
      fecharNoFundo={false}
      rodape={<>
        <span className="spacer" />
        <button className="btn" onClick={() => props.onClose(false)}>Agora não</button>
        <button className="btn primary" disabled={!ok} onClick={() => {
          fecharAno(ano, pend.length ? acao : 'manter', texto);
          toast(`${ano} encerrado. As memórias do ano estão guardadas.`);
          props.onClose(true);
        }}><Lock size={15} />Encerrar {ano}</button>
      </>}
    >
      <div className="col" style={{ gap: '1rem' }}>
        <div className="tut-explica">
          <span className="tut-icone"><BookHeart size={22} /></span>
          <div className="small" style={{ lineHeight: 1.55 }}>
            Encerrar guarda {ano} como uma memória: nada daquele ano pode mais ser alterado, mas tudo continua visível na aba <b>Memórias</b>,
            com o extrato e o relatório do ano em PDF. Os saldos de {ano + 1} seguem a partir do que ficou.
          </div>
        </div>
        {pend.length > 0 ? (
          <div className="col" style={{ gap: '0.5rem' }}>
            <b>Ficaram {pend.length} {pend.length === 1 ? 'item' : 'itens'} em aberto em {ano}</b>
            <span className="small muted">
              {saidas.length > 0 && <>{plural(saidas.length, 'conta', 'contas')} a pagar (<Vlr v={saidas.reduce((s, l) => s + l.valor_previsto, 0)} />)</>}
              {saidas.length > 0 && entradas.length > 0 && ' e '}
              {entradas.length > 0 && <>{plural(entradas.length, 'entrada', 'entradas')} a receber (<Vlr v={entradas.reduce((s, l) => s + l.valor_previsto, 0)} />)</>}.
              {' '}Exemplos: {pend.slice(0, 4).map((l) => `${l.descricao} (${fmtDayMonth(l.vencimento)})`).join(', ')}{pend.length > 4 ? '…' : ''}
            </span>
            <div className="col" style={{ gap: '0.375rem' }}>
              {opcoes.map((o) => (
                <button key={o.v} type="button" className={`escolha ${acao === o.v ? 'on' : ''}`} onClick={() => setAcao(o.v)}>
                  <b>{o.titulo}</b><span className="small muted">{o.texto}</span>
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="alerta info small"><CheckCircle2 size={16} /><span>Nada ficou em aberto em {ano}.</span></div>
        )}
        <div className="col" style={{ gap: '0.25rem' }}>
          <label className="field-label" htmlFor="fe-texto">Como foi o seu {ano}? (opcional)</label>
          <textarea id="fe-texto" className="input" rows={3} value={texto} onChange={(e) => setTexto(e.target.value)}
            placeholder="Uma lembrança do ano: o que deu certo, o que pesou, o que você quer para o próximo. Aparece na capa do relatório." />
        </div>
        <label className="check">
          <Switch on={ok} onChange={setOk} label="Entendi que o ano não poderá mais ser alterado" />
          <span className="small">Entendi que, depois de encerrado, {ano} não pode mais ser alterado.</span>
        </label>
      </div>
    </Modal>
  );
}

// ---------- relatório ----------

function Kpi({ rotulo, v, dica, cls }: { rotulo: string; v: number; dica?: string; cls?: string }) {
  return (
    <div className="rel-kpi">
      <span className="rel-kpi-r">{rotulo}</span>
      <span className={`rel-kpi-v num ${cls ?? ''}`}>{fmtBRL(v)}</span>
      {dica && <span className="rel-kpi-d">{dica}</span>}
    </div>
  );
}

function Barras({ itens, total }: { itens: { nome: string; icone: string; cor: string; total: number; pct: number }[]; total?: number }) {
  if (!itens.length) return <p className="small muted">Nada lançado no período.</p>;
  const max = Math.max(...itens.map((i) => i.total));
  return (
    <div className="rel-barras">
      {itens.slice(0, 10).map((i) => (
        <div key={i.nome} className="rel-barra">
          <span className="ellipsis">{i.icone} {i.nome}</span>
          <div className="rel-trilho"><span style={{ width: `${(i.total / max) * 100}%`, background: i.cor }} /></div>
          <span className="num">{fmtBRL(i.total)}</span>
          <span className="muted num">{Math.round(i.pct * 100)}%</span>
        </div>
      ))}
      {total !== undefined && <div className="rel-barra total"><span>Total</span><span /><span className="num">{fmtBRL(total)}</span><span /></div>}
    </div>
  );
}

function Pagina({ titulo, children, numero }: { titulo?: string; children: ReactNode; numero: number }) {
  return (
    <section className="rel-pagina">
      {titulo && <h2 className="rel-h2">{titulo}</h2>}
      {children}
      <div className="rel-rodape"><span>Trifena · {store.meta('nome')}</span><span>{numero}</span></div>
    </section>
  );
}


function RelatorioView({ r, comExtrato, soExtrato }: { r: Relatorio; comExtrato: boolean; soExtrato: boolean }) {
  const extrato = useMemo(() => (comExtrato || soExtrato ? extratoDoPeriodo(r.ano, r.periodo) : []), [r, comExtrato, soExtrato]);
  const estado = estadoDoAno(r.ano);
  let pag = 0;
  const capa = (
    <div className="rel-capa">
      <div className="row" style={{ gap: '0.75rem' }}><MarcaT size={40} /><PalavraTrifena altura={29} /></div>
      <div className="rel-capa-titulo">
        <span className="rel-sobre">{soExtrato ? 'Extrato' : 'Memórias'}</span>
        <h1>{soExtrato ? `Extrato de ${r.rotulo}` : r.periodo === 'ano' ? `Como foi o seu ${r.ano}` : `Como foi o ${r.rotulo}`}</h1>
        <span className="muted">
          {r.nome}{r.dono ? ` · ${r.dono}` : ''} · gerado em {fmtDate(todayISO())}
          {estado === 'encerrado' ? ` · ano encerrado em ${fmtDate(encerradoEm(r.ano))}` : r.parcial ? ' · inclui o que ainda está previsto' : ''}
        </span>
      </div>
      {r.anotacaoAno && !soExtrato && <blockquote className="rel-citacao">“{r.anotacaoAno}”</blockquote>}
    </div>
  );
  if (soExtrato) {
    return (
      <div className="rel-folhas">
        <Pagina numero={++pag}>{capa}<ExtratoTabela extrato={extrato} /></Pagina>
      </div>
    );
  }
  const t = r.totais;
  return (
    <div className="rel-folhas">
      <Pagina numero={++pag}>
        {capa}
        <div className="rel-kpis">
          <Kpi rotulo="Entrou" v={t.entradas} cls="pos" />
          <Kpi rotulo="Gastou" v={t.gastos} />
          <Kpi rotulo="Guardou em metas" v={t.guardado} />
          <Kpi rotulo="Sobrou" v={t.resultado} cls={t.resultado < 0 ? 'neg' : 'pos'} dica={t.taxaPoupanca !== null && t.entradas > t.gastos ? `${Math.round(((t.entradas - t.gastos) / Math.max(1, t.entradas)) * 100)}% da renda não foi gasta` : undefined} />
        </div>
        <p className="rel-frase">
          Você começou o período com <b><Vlr v={t.saldoInicio} /></b> e {r.parcial ? 'deve terminar' : 'terminou'} com <b><Vlr v={t.saldoFim} /></b> nas contas
          ({t.saldoFim - t.saldoInicio >= 0 ? '+' : ''}<Vlr v={t.saldoFim - t.saldoInicio} />).
          {r.destaques.melhorMes && <> O melhor mês foi <b>{monthName(r.destaques.melhorMes.ym).toLowerCase()}</b> (<Vlr v={r.destaques.melhorMes.resultado} />).</>}
          {r.destaques.piorMes && r.destaques.piorMes.resultado < 0 && <> O mais apertado foi <b>{monthName(r.destaques.piorMes.ym).toLowerCase()}</b> (<Vlr v={r.destaques.piorMes.resultado} />).</>}
        </p>
        <div className="rel-graficos">
          <div><h3>Entradas e saídas</h3><GraficoEntradasSaidas itens={r.porMes.map((m) => ({ ym: m.ym, entradas: m.entradas, saidas: m.gastos + m.guardado }))} /></div>
          <div><h3>Saldo no fim de cada mês</h3><GraficoBarrasMes titulo="Saldo no fim de cada mês" itens={r.porMes.map((m) => ({ ym: m.ym, valor: m.saldoFim }))} /></div>
        </div>
        <table className="rel-tabela">
          <thead><tr><th>Mês</th><th className="right">Entrou</th><th className="right">Gastou</th><th className="right">Guardou</th><th className="right">Resultado</th><th className="right">Saldo no fim</th></tr></thead>
          <tbody>
            {r.porMes.map((m) => (
              <tr key={m.ym}>
                <td>{monthName(m.ym)}{m.previsto && <span className="muted tiny"> (previsto)</span>}</td>
                <td className="right num">{fmtBRL(m.entradas)}</td><td className="right num">{fmtBRL(m.gastos)}</td><td className="right num">{fmtBRL(m.guardado)}</td>
                <td className={`right num ${m.resultado < 0 ? 'neg' : ''}`}>{fmtBRL(m.resultado)}</td><td className="right num bold">{fmtBRL(m.saldoFim)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="tiny muted">Mês a mês, os valores contam no dia em que o dinheiro entrou ou saiu da conta, como no extrato do banco.</p>
      </Pagina>

      <Pagina numero={++pag} titulo="Para onde foi o dinheiro">
        <p className="small muted">Cada conta conta no mês a que pertence, mesmo se foi paga depois. As faturas de cartão aparecem abertas nas compras, cada uma na sua categoria. O que foi guardado em metas não entra aqui.</p>
        <Barras itens={r.categorias} total={r.categorias.reduce((s, c) => s + c.total, 0)} />
        <h3>De onde veio</h3>
        <Barras itens={r.fontes} />
        {r.maiores.length > 0 && <>
          <h3>Os maiores gastos</h3>
          <table className="rel-tabela rel-maiores">
            <tbody>{r.maiores.map((m, i) => <tr key={i}><td className="num dia">{fmtDate(m.data)}</td><td>{m.descricao}</td><td className="muted">{m.categoria}</td><td className="right num">{fmtBRL(m.valor)}</td></tr>)}</tbody>
          </table>
        </>}
        {r.variacoes.length > 0 && <>
          <h3>O que mais cresceu</h3>
          <table className="rel-tabela">
            <thead><tr><th>Categoria</th><th className="right">Começo (por mês)</th><th className="right">Fim (por mês)</th><th className="right">Diferença</th></tr></thead>
            <tbody>{r.variacoes.map((v) => <tr key={v.nome}><td>{v.nome}</td><td className="right num">{fmtBRL(v.antes)}</td><td className="right num">{fmtBRL(v.depois)}</td><td className="right num neg">+{fmtBRL(v.delta)}</td></tr>)}</tbody>
          </table>
        </>}
      </Pagina>

      <Pagina numero={++pag} titulo="Cartões, financiamentos e metas">
        <div className="rel-colunas">
          <div>
            <h3>Cartões</h3>
            {r.cartoes.length ? r.cartoes.map((c) => (
              <div key={c.nome} className="rel-linha">
                <span><span className="bolinha-inline" style={{ background: c.cor }} />{c.nome}</span>
                <span className="num">{fmtBRL(c.total)}</span>
                <span className="small muted">{comValores(`${c.maior ? `maior fatura: ${monthShort(c.maior.ym)} (${fmtBRL(c.maior.valor)})` : ''}${c.assinaturasAno ? ` · assinaturas: ${fmtBRL(c.assinaturasAno)}` : ''}`)}</span>
              </div>
            )) : <p className="small muted">Nenhum cartão com faturas no período.</p>}
            <h3>Financiamentos</h3>
            {r.financiamentos.length ? r.financiamentos.map((f) => (
              <div key={f.nome} className="rel-linha">
                <span>{f.nome}</span><span className="num">{fmtBRL(f.pago)} pagos</span>
                <span className="small muted">{f.quitado ? 'quitado' : comValores(`faltam ${fmtBRL(f.restante)}${f.termina ? ` · termina em ${monthShort(f.termina)}` : ''}`)}</span>
              </div>
            )) : <p className="small muted">Nenhum financiamento no período.</p>}
          </div>
          <div>
            <h3>Metas</h3>
            {r.metas.length ? r.metas.map((m) => (
              <div key={m.nome} className="rel-linha col" style={{ alignItems: 'stretch' }}>
                <div className="row"><span className="grow">{m.icone} {m.nome}</span><span className="num small">{Math.round(m.pct * 100)}%</span></div>
                <Progress valor={m.total} total={m.alvo} />
                <span className="small muted"><Vlr v={m.guardadoPeriodo} /> guardados no período · <Vlr v={m.total} /> de <Vlr v={m.alvo} /></span>
              </div>
            )) : <p className="small muted">Nenhuma meta criada.</p>}
            <h3>Destaques</h3>
            <ul className="rel-lista">
              <li>Dias com a conta no vermelho: <b>{r.destaques.diasNoVermelho}</b></li>
              <li>Contas pagas com atraso: <b>{r.destaques.pagosComAtraso}</b>{r.destaques.jurosEMultas > 0 && <> (<Vlr v={r.destaques.jurosEMultas} /> em juros e multas)</>}</li>
              {r.destaques.emAberto > 0 && <li>Contas vencidas ainda em aberto: <b>{r.destaques.emAberto}</b></li>}
              {r.destaques.assinaturasAno > 0 && <li>Assinaturas no cartão: <b><Vlr v={r.destaques.assinaturasAno} /></b></li>}
            </ul>
          </div>
        </div>
      </Pagina>

      <Pagina numero={++pag} titulo={`O que melhorar ${noPeriodo(r.proximoRotulo)}`}>
        <div className="rel-recs">
          {r.recomendacoes.map((x) => (
            <div key={x.titulo} className="rel-rec">
              <b>{x.titulo}</b>
              <span>{comValores(x.texto)}</span>
              {x.meta && <span className="rel-meta"><TrendingUp size={13} /> {comValores(x.meta)}</span>}
            </div>
          ))}
        </div>
        <h3>Plano para {r.proximoRotulo}</h3>
        <ol className="rel-plano">{r.plano.map((p) => <li key={p}><span className="rel-caixa" />{comValores(p)}</li>)}</ol>
        {r.notas.length > 0 && <>
          <h3>Suas anotações</h3>
          <div className="rel-notas">{r.notas.map((n) => <div key={n.ym}><b>{monthName(n.ym)}</b><span>{n.texto}</span></div>)}</div>
        </>}
        <p className="small muted" style={{ marginTop: '1.25rem' }}>Recomendações feitas pelo Trifena a partir dos seus lançamentos. Não substituem a orientação de um profissional.</p>
      </Pagina>

      {comExtrato && <Pagina numero={++pag} titulo={`Extrato de ${r.rotulo}`}><ExtratoTabela extrato={extrato} /></Pagina>}
    </div>
  );
}

function ExtratoTabela({ extrato }: { extrato: ReturnType<typeof extratoDoPeriodo> }) {
  return (
    <div className="col" style={{ gap: '0.75rem' }}>
      {extrato.filter((m) => m.itens.length).map((m) => {
        const ent = m.itens.filter((l) => l.tipo === 'entrada').reduce((s, l) => s + (l.status === 'pago' ? l.valor_pago ?? 0 : l.valor_previsto), 0);
        const sai = m.itens.filter((l) => l.tipo === 'saida').reduce((s, l) => s + (l.status === 'pago' ? l.valor_pago ?? 0 : l.valor_previsto), 0);
        return (
          <div key={m.ym} className="rel-extrato-mes">
            <h3>{monthName(m.ym)} <span className="small muted">entrou <Vlr v={ent} /> · saiu <Vlr v={sai} /></span></h3>
            <table className="rel-tabela compacta">
              <thead><tr><th>Venc.</th><th>Descrição</th><th>Seção</th><th className="right">Valor</th><th>Situação</th></tr></thead>
              <tbody>
                {m.itens.map((l) => (
                  <tr key={l.id}>
                    <td className="num dia">{fmtDayMonth(l.vencimento)}</td>
                    <td>{l.descricao}{l.parcelas ? ` (${l.parcela}/${l.parcelas})` : ''}</td>
                    <td className="muted">{l.secao_nome}</td>
                    <td className={`right num ${l.tipo === 'entrada' ? 'pos' : ''}`}>{l.tipo === 'entrada' ? '' : '−'}{fmtBRL(l.status === 'pago' ? l.valor_pago : l.valor_previsto)}</td>
                    <td className="small">{l.status === 'pago' ? `${l.tipo === 'entrada' ? 'recebido' : 'pago'} ${l.data_pagamento!.slice(0, 4) === l.vencimento.slice(0, 4) ? fmtDayMonth(l.data_pagamento!) : fmtDate(l.data_pagamento!)}` : l.vencimento < todayISO() ? 'em aberto' : 'previsto'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      })}
    </div>
  );
}

function RelatorioTela(props: { ano: number; periodo: Periodo; soExtrato: boolean; voltar: () => void }) {
  useStore();
  useVoltar(true, props.voltar);
  const [periodo, setPeriodo] = useDaTela<Periodo>('rel-periodo', props.periodo);
  const [comExtrato, setComExtrato] = useState(false);
  const r = useMemo(() => montarRelatorio(props.ano, periodo), [props.ano, periodo, store.version]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="content relatorio">
      <div className="page-head no-print">
        <button className="btn ghost sem-celular" onClick={props.voltar}><ArrowLeft size={16} />Memórias</button>
        <h1 className="so-celular">{props.soExtrato ? 'Extrato' : 'Relatório'} de {props.ano}</h1>
        <span className="spacer" />
        <Seg<Periodo> value={periodo} onChange={setPeriodo} options={[{ value: 'ano', label: 'Ano inteiro' }, { value: 's1', label: '1º semestre' }, { value: 's2', label: '2º semestre' }]} />
        {!props.soExtrato && (
          <label className="check small">
            <Switch on={comExtrato} onChange={setComExtrato} label="Incluir o extrato completo" />
            <span>Incluir o extrato completo</span>
          </label>
        )}
        {montaPdf() ? (
          <button className="btn primary" disabled={!r.meses.length} onClick={() => enviarPdf(() => pdfRelatorio(props.ano, periodo, { comExtrato, soExtrato: props.soExtrato }))}><Share size={16} />Compartilhar em PDF</button>
        ) : <button className="btn primary" onClick={() => window.print()}><Printer size={16} />Imprimir / salvar PDF</button>}
      </div>
      {!r.meses.length ? <div className="alerta">Este período é anterior ao início da planilha.</div> : <RelatorioView r={r} comExtrato={comExtrato} soExtrato={props.soExtrato} />}
    </div>
  );
}

// ---------- a aba ----------

function CartaoAno({ ano, abrir, encerrar }: { ano: number; abrir: (soExtrato: boolean) => void; encerrar: () => void }) {
  const estado = estadoDoAno(ano);
  const linhas = resumoAno(ano);
  const inicio = (store.meta('data_inicio') || '').slice(0, 7);
  const validas = linhas.filter((l) => !inicio || l.ym >= inicio);
  const entrou = validas.reduce((s, l) => s + l.resumo.entrou + l.resumo.vaiEntrar, 0);
  const saiu = validas.reduce((s, l) => s + l.resumo.saiu + l.resumo.vaiSair, 0);
  const fim = validas.length ? validas[validas.length - 1].resumo.fim : 0;
  const maior = Math.max(1, ...validas.map((l) => Math.abs(l.resumo.fim)));
  const privado = usePrivado();
  const ultimoFechado = estado === 'encerrado' && Number(store.value("SELECT valor FROM meta WHERE chave = 'ano_fechado'")) === ano;
  return (
    <section className={`card ano-card ${estado}`}>
      <div className="ano-topo">
        <span className="ano-num">{ano}</span>
        <span className={`tag ${estado === 'encerrado' ? 'pago' : estado === 'pronto-para-encerrar' ? 'hoje' : ''}`}>
          {estado === 'encerrado' ? <><Lock size={11} /> encerrado em {fmtDate(encerradoEm(ano))}</> : estado === 'em-andamento' ? 'em andamento' : 'terminou: pronto para encerrar'}
        </span>
      </div>
      <div className="ano-numeros">
        <div><span className="label">Entrou</span><Money v={entrou} className="pos" /></div>
        <div><span className="label">Saiu</span><Money v={saiu} /></div>
        <div><span className="label">Resultado</span><Money v={entrou - saiu} colorir /></div>
        <div><span className="label">{estado === 'em-andamento' ? 'Previsto no fim do ano' : 'Saldo no fim do ano'}</span><Money v={fim} className="bold" /></div>
      </div>
      <div className="ano-mini">
        {validas.map((l) => (
          <span key={l.ym} title={privado ? monthName(l.ym) : `${monthName(l.ym)}: ${fmtBRL(l.resumo.fim)}`} className={l.resumo.fim < 0 ? 'neg' : ''} style={{ height: `${Math.max(6, (Math.abs(l.resumo.fim) / maior) * 100)}%` }} />
        ))}
      </div>
      <div className="row wrap" style={{ gap: '0.5rem' }}>
        <button className="btn primary sm" onClick={() => abrir(false)}><Sparkles size={15} />{estado === 'em-andamento' ? 'Relatório até agora' : 'Relatório do ano'}</button>
        <button className="btn sm" onClick={() => abrir(true)}><Receipt size={15} />Extrato do ano</button>
        {estado === 'pronto-para-encerrar' && proximoAEncerrar() === ano && <button className="btn sm" onClick={encerrar}><Lock size={15} />Encerrar {ano}</button>}
        {ultimoFechado && (
          <button className="btn ghost sm" title="Para corrigir um erro" onClick={async () => {
            const ok = await confirmar({ titulo: `Reabrir ${ano}?`, mensagem: `Use só para corrigir um erro. ${ano} volta a aceitar alterações até ser encerrado de novo.`, confirmar: `Reabrir ${ano}`, perigo: true });
            if (ok) { reabrirAno(ano); toast(`${ano} reaberto. Encerre de novo quando terminar a correção.`); }
          }}><RotateCcw size={14} />Reabrir</button>
        )}
      </div>
    </section>
  );
}

export function MemoriasScreen() {
  useStore();
  const [rel, setRel] = useDaTela<{ ano: number; periodo: Periodo; soExtrato: boolean } | null>('relatorio', () => {
    try {
      const pedido = sessionStorage.getItem('tena:relatorio');
      sessionStorage.removeItem('tena:relatorio');
      return pedido ? { ano: Number(pedido), periodo: 'ano', soExtrato: false } : null;
    } catch {
      return null;
    }
  });
  const [fechar, setFechar] = useState<number | null>(null);
  const abrirRel = (ano: number, soExtrato: boolean) => {
    antesDeEntrar();
    esquecerDaTela('rel-periodo');
    setRel({ ano, periodo: 'ano', soExtrato });
  };
  if (rel) return <RelatorioTela ano={rel.ano} periodo={rel.periodo} soExtrato={rel.soExtrato} voltar={() => setRel(null)} />;
  const anos = anosDaPlanilha();
  return (
    <div className="content">
      <div className="page-head">
        <div>
          <h1>Memórias</h1>
          <div className="sub">Cada ano guardado, para rever quando quiser. <Info titulo="Como funciona">Quando o ano termina, ele é encerrado e não muda mais. Dá para rever tudo, tirar o extrato e gerar o relatório do ano ou de um semestre em PDF, com um plano para o próximo período.</Info></div>
        </div>
      </div>
      <div className="anos-grid">
        {anos.map((a) => <CartaoAno key={a} ano={a} abrir={(so) => abrirRel(a, so)} encerrar={() => setFechar(a)} />)}
      </div>
      {fechar && <FechamentoDialog ano={fechar} onClose={(ok) => { const a = fechar; setFechar(null); if (ok) abrirRel(a, false); }} />}
    </div>
  );
}
