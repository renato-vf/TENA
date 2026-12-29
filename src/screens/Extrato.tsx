// Extrato do mês: como estão as finanças, quanto ainda dá para gastar, o saldo
// dia a dia e a lista em ordem de data, como num extrato de banco. Imprime em PDF.
import { FileText, Printer, Info, Wallet } from 'lucide-react';
import { store, useStore } from '../db/store';
import { extratoDoMes, gastosPorCategoria, livreParaGastar, paraQueFalta, resumoMes, semDados, serieDiaria } from '../db/calc';
import { GraficoSaldoDiario } from '../ui/charts';
import { Money, Progress, Semaforo } from '../ui/kit';
import { MesNav } from './Mes';
import { dayOf, fmtBRL, fmtDate, fmtDayMonth, lastDay, monthLabel, monthName, plural, todayISO, weekday } from '../lib/format';
import { Info as InfoPop } from '../ui/pop';
import { useCelular } from '../ui/celular';
import { enviarPdf, montaPdf } from '../ui/pdf';
import { comValores, Vlr } from '../ui/privado';
import { pdfExtrato } from '../pdf/documentos';

export function ExtratoScreen(props: { ym: string; setYm: (ym: string) => void }) {
  useStore();
  const celular = useCelular();
  const { ym } = props;
  const r = resumoMes(ym);
  const livre = livreParaGastar(ym);
  const nada = semDados(livre);
  const pontos = serieDiaria(ym, { soDisponivel: true });
  const linhas = extratoDoMes(ym);
  const categorias = gastosPorCategoria(ym);
  const hoje = todayISO();
  const movimentos = linhas.filter((l) => l.situacao !== 'saldo-inicial');
  const totalEntradas = movimentos.filter((l) => l.valor > 0).reduce((s, l) => s + l.valor, 0);
  const totalSaidas = movimentos.filter((l) => l.valor < 0).reduce((s, l) => s - l.valor, 0);
  const dono = store.meta('dono');
  const pdf = () => (montaPdf() ? enviarPdf(() => pdfExtrato(ym)) : window.print());
  const maxCat = Math.max(1, ...categorias.map((c) => Math.max(c.comprometido, c.limite ?? 0)));

  return (
    <div className="content">
      <div className="page-head no-print">
        <MesNav ym={ym} setYm={props.setYm} />
        <span className="spacer" />
        {!celular && (
          <button className="btn" onClick={pdf} title="Imprimir ou salvar em PDF">
            <Printer size={16} /> Imprimir / PDF
          </button>
        )}
      </div>

      <div className="extrato-head">
        <div>
          <h1 data-titulo={`Extrato de ${monthName(ym).toLowerCase()}`}>Extrato de {monthLabel(ym).toLowerCase()}</h1>
          <p className="muted">
            {store.meta('nome')}
            {dono ? ` · ${dono}` : ''} · gerado em {fmtDate(hoje)}
            {r.fase === 'atual' ? ' · até hoje é realizado; depois de hoje é previsão' : r.fase === 'futuro' ? ' · previsão' : ' · mês encerrado'}
          </p>
        </div>
      </div>

      <div className="grid grid-4">
        <div className="card kpi">
          <span className="label">{r.inicioConta ? 'Saldo inicial' : 'Saldo no início'}</span>
          <Money v={r.inicio + r.ajustes} className="value" />
          <span className="hint">{r.inicioConta ? `em ${fmtDayMonth(r.inicioConta)}` : 'dia 1º'}</span>
        </div>
        <div className="card kpi">
          <span className="label">Entradas</span>
          <Money v={totalEntradas} className="value pos" />
          <span className="hint">{r.fase === 'atual' ? <><Vlr v={r.entrou} /> já recebido</> : r.fase === 'passado' ? 'recebidas' : 'previstas'}</span>
        </div>
        <div className="card kpi">
          <span className="label">Saídas</span>
          <Money v={-totalSaidas} className="value" />
          <span className="hint">{r.fase === 'atual' ? <><Vlr v={r.saiu} /> já pago</> : r.fase === 'passado' ? 'pagas' : 'previstas'}</span>
        </div>
        <div className="card kpi destaque">
          <span className="label">{r.fase === 'passado' ? 'Saldo no fim' : 'Previsto no fim do mês'}</span>
          <Money v={r.fim} className="value" />
          <span className="hint">{r.fase === 'atual' && r.saldoHoje !== null ? <>hoje: <Vlr v={r.saldoHoje} /></> : `em ${fmtDate(lastDay(ym))}`}</span>
        </div>
      </div>

      {livre.aplicavel && (
        <div className="card card-pad">
          <div className="livre-box">
            <div className="col" style={{ gap: '0.25rem' }}>
              <span className="row muted bold" style={{ gap: '0.375rem' }}>
                <Wallet size={18} /> Quanto ainda posso gastar
                <InfoPop titulo="Como é calculado" largura={360}>
                  <p>Somando tudo o que ainda vai entrar e sair até {fmtDate(lastDay(ym))}, o Trifena acha o dia em que o saldo fica mais baixo. O livre para gastar é esse menor saldo: o quanto dá para gastar sem a conta ficar negativa em nenhum dia.</p>
                  <p className="pop-nota">
                    {livre.margem ? <>Já descontada a margem de segurança de <Vlr v={livre.margem} />. </> : ''}
                    {livre.conservador ? 'Modo conservador: só conta o dinheiro que já entrou.' : 'Conta também as entradas previstas que ainda não chegaram.'}{' '}
                    {livre.contasFora.length ? `Não entram: ${livre.contasFora.join(', ')}. ` : ''}
                    Dá para ajustar em Configurações › Quanto posso gastar.
                  </p>
                </InfoPop>
              </span>
              <span className={`livre-num num ${livre.livre <= 0 && !nada ? 'neg' : ''}`}>{fmtBRL(Math.max(0, livre.livre))}</span>
              <span className="row wrap">
                {!nada && <Semaforo livre={livre.livre} porDia={livre.porDia} />}
                {livre.livre > 0 && <span className="muted">≈ <b><Vlr v={livre.porDia} /></b> por dia nos {livre.dias} dias que faltam</span>}
              </span>
            </div>
            {livre.minimo && !nada && (
              <p className="livre-minimo">
                Menor saldo previsto: <b className={`num ${livre.minimo.saldo < 0 ? 'neg' : ''}`}>{fmtBRL(livre.minimo.saldo)}</b>, no dia {dayOf(livre.minimo.data)} ({weekday(livre.minimo.data)}).
                {livre.livre < 0 && <span className="neg"> Faltam <Vlr v={-livre.livre} />{livre.margem ? comValores(` ${paraQueFalta(livre)}`) : ''}: segure os gastos extras ou antecipe uma entrada.</span>}
              </p>
            )}
          </div>
        </div>
      )}

      {!nada && <div className="card">
        <div className="card-head">
          <h3 className="grow">Saldo dia a dia{livre.contasFora.length ? <span className="small muted"> · sem {livre.contasFora.join(', ')}</span> : null}</h3>
          <div className="legenda">
            <span><i style={{ background: 'var(--accent)' }} />realizado</span>
            <span><i style={{ background: 'var(--accent)', opacity: 0.5 }} />previsto</span>
            <span><i style={{ background: 'var(--bad)', opacity: 0.35, height: 8 }} />abaixo de zero</span>
          </div>
        </div>
        <div className="card-pad">
          <GraficoSaldoDiario pontos={pontos} hoje={hoje} margem={livre.margem || undefined} />
        </div>
      </div>}

      <div className="card">
        <div className="card-head">
          <h3 className="grow">Movimentação</h3>
          <span className="small muted">{plural(movimentos.length, 'lançamento', 'lançamentos')}</span>
          {celular && <button className="btn sm ghost no-print" onClick={pdf} aria-label="Extrato em PDF"><FileText size={15} />PDF</button>}
        </div>
        {linhas.length ? (
          <div className="tabela-scroll">
            <table className="grade extrato-grade">
              <thead>
                <tr>
                  <th className="w-dia">Data</th>
                  <th>Descrição</th>
                  <th className="sem-impressao">Seção</th>
                  <th className="w-valor right">Entrada</th>
                  <th className="w-valor right">Saída</th>
                  <th className="w-valor right">Saldo</th>
                  <th>Situação</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td className="num dia muted">{fmtDayMonth(`${ym}-01`)}</td>
                  <td className="muted">{celular ? 'Saldo no dia 1º' : 'Saldo no início do mês'}</td>
                  <td className="sem-impressao" />
                  <td />
                  <td />
                  <td className="valor"><Money v={r.inicio} /></td>
                  <td />
                </tr>
                {linhas.map((l) => l.situacao === 'saldo-inicial' ? (
                  <tr key={`conta${l.id}`}>
                    <td className="num dia">{fmtDayMonth(l.data)}</td>
                    <td className="bold">{l.descricao}</td>
                    <td className="sem-impressao" />
                    <td />
                    <td />
                    <td className="valor saldo"><Money v={l.saldo} /></td>
                    <td><span className="tag">saldo informado</span></td>
                  </tr>
                ) : (
                  <tr key={`${l.id}-${l.situacao}`} className={`linha-saldo ${l.situacao !== 'pago' ? 'previsto' : 'feito'}`}>
                    <td className="num dia">{fmtDayMonth(l.data)}</td>
                    <td>
                      {l.descricao}
                      {l.parcela && !celular && <span className="tag" style={{ marginLeft: 6 }}>{l.parcela}</span>}
                      {(l.categoria || (celular && l.parcela)) && (
                        <span className="small faint">{celular ? '' : ' · '}{l.categoria && `${l.categoriaIcone ?? ''} ${l.categoria}`}{celular && l.parcela ? `${l.categoria ? ' · ' : ''}${l.parcela}` : ''}</span>
                      )}
                      {celular && l.situacao !== 'pago' && (
                        <span className={`small ${l.situacao === 'atrasado' ? 'neg' : 'faint'}`}>{l.situacao === 'atrasado' ? `atrasado, venceu ${fmtDayMonth(l.vencimentoOriginal)}` : 'previsto'}</span>
                      )}
                    </td>
                    <td className="small muted sem-impressao">{l.secao}</td>
                    <td className="valor">{l.valor > 0 && <Money v={l.valor} className="pos" />}</td>
                    <td className="valor">{l.valor < 0 && <Money v={l.valor} />}</td>
                    <td className="valor saldo"><Money v={l.saldo} /></td>
                    <td>
                      {l.situacao === 'pago' ? (
                        <span className="situacao-ok">{l.tipo === 'entrada' ? 'recebido' : 'pago'}</span>
                      ) : l.situacao === 'atrasado' ? (
                        <span className="tag atrasado" title={`Venceu em ${fmtDate(l.vencimentoOriginal)}`}>atrasado · {fmtDayMonth(l.vencimentoOriginal)}</span>
                      ) : (
                        <span className="tag">previsto</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td />
                  <td>Total do mês</td>
                  <td className="sem-impressao" />
                  <td className="valor"><Money v={totalEntradas} className="pos" /></td>
                  <td className="valor"><Money v={-totalSaidas} /></td>
                  <td className="valor"><Money v={r.fim} /></td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>
        ) : (
          <p className="muted small" style={{ padding: '1rem' }}>Nenhuma movimentação neste mês.</p>
        )}
        {r.fase === 'passado' && r.emAbertoNoMes.qtd > 0 && (
          <div className="alerta" style={{ margin: '0.75rem' }}>
            <Info size={16} />
            <span className="small">
              {plural(r.emAbertoNoMes.qtd, 'lançamento deste mês ficou', 'lançamentos deste mês ficaram')} sem marcar como pago. Eles aparecem como atrasados no mês atual.
            </span>
          </div>
        )}
      </div>

      {categorias.length > 0 && (
        <div className="card">
          <div className="card-head">
            <h3 className="grow">Gastos por categoria</h3>
            <span className="small muted">pago + o que ainda vence no mês</span>
          </div>
          <div className="lista-simples ext-categorias">
            {categorias.map((c) => (
              <div className="item" key={c.id ?? 'sem'}>
                <span style={{ width: '12rem' }} className="ellipsis">{c.icone} {c.nome}</span>
                <div className="grow">
                  {c.limite ? <Progress valor={c.comprometido} total={c.limite} /> : <Progress valor={c.comprometido} total={maxCat} />}
                </div>
                <span className="num right" style={{ width: '13rem' }}>
                  {fmtBRL(c.comprometido)}
                  {c.limite ? <span className={`small ${c.comprometido > c.limite ? 'neg' : 'muted'}`}> de {fmtBRL(c.limite)}</span> : null}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
