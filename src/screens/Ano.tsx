// Visão do ano: os 12 meses lado a lado, com saldo no fim de cada mês e
// tabelas por seção e por categoria (como uma tabela dinâmica).
import { useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { store, useStore } from '../db/store';
import { secoes } from '../db/ops';
import { resumoAno, totaisPorCategoriaNoAno, totaisPorSecaoNoAno } from '../db/calc';
import type { Categoria } from '../db/types';
import { GraficoBarrasMes, GraficoEntradasSaidas } from '../ui/charts';
import { Money } from '../ui/kit';
import { MESES_CURTOS, currentYm, fmtBRL, monthName } from '../lib/format';
import { Info } from '../ui/pop';

export function AnoScreen(props: { ano: number; setAno: (a: number) => void; irMes: (ym: string) => void }) {
  useStore();
  const { ano } = props;
  const [aba, setAba] = useState<'secao' | 'categoria'>('secao');
  const linhas = resumoAno(ano);
  const atual = currentYm();
  const totEntradas = linhas.reduce((s, l) => s + l.resumo.entrou + l.resumo.vaiEntrar, 0);
  const totSaidas = linhas.reduce((s, l) => s + l.resumo.saiu + l.resumo.vaiSair, 0);
  const meses = linhas.map((l) => l.ym);
  const inicioYm = store.meta('data_inicio').slice(0, 7);
  const antes = (ym: string) => !!inicioYm && ym < inicioYm;
  const linhasValidas = linhas.filter((l) => !antes(l.ym));
  const colunas = meses.map((m, i) => ({ m, i })).filter((c) => !antes(c.m));

  const listaSecoes = secoes();
  const porSecao = totaisPorSecaoNoAno(ano);
  const categorias = store.all<Categoria>('SELECT * FROM categorias ORDER BY tipo, ordem, nome');
  const porCategoria = totaisPorCategoriaNoAno(ano);

  type LinhaPivot = { chave: string; nome: string; cor: string; tipo: string; valores: number[] };
  const pivot: LinhaPivot[] =
    aba === 'secao'
      ? listaSecoes.map((s) => ({
          chave: `s${s.id}`, nome: s.nome, cor: s.cor, tipo: s.tipo,
          valores: meses.map((m) => porSecao.filter((x) => x.secao_id === s.id && x.competencia === m).reduce((a, x) => a + Number(x.total), 0)),
        }))
      : [
          ...categorias.map((c) => ({
            chave: `c${c.id}`, nome: `${c.icone} ${c.nome}`, cor: c.cor, tipo: c.tipo,
            valores: meses.map((m) => porCategoria.filter((x) => x.categoria_id === c.id && x.competencia === m).reduce((a, x) => a + Number(x.total), 0)),
          })),
          ...(['entrada', 'saida'] as const).map((t) => ({
            chave: `sem-${t}`, nome: t === 'entrada' ? 'Entradas sem categoria' : 'Saídas sem categoria', cor: '#94a3b8', tipo: t,
            valores: meses.map((m) => porCategoria.filter((x) => x.categoria_id === null && x.tipo === t && x.competencia === m).reduce((a, x) => a + Number(x.total), 0)),
          })),
        ].filter((l) => l.valores.some((v) => v !== 0));

  return (
    <div className="content">
      <div className="page-head">
        <div className="mes-nav">
          <button className="icon-btn" onClick={() => props.setAno(ano - 1)} aria-label="Ano anterior"><ChevronLeft size={20} /></button>
          <div className="mes-titulo">{ano}</div>
          <button className="icon-btn" onClick={() => props.setAno(ano + 1)} aria-label="Próximo ano"><ChevronRight size={20} /></button>
        </div>
        <Info titulo="Como ler esta tela">Meses que já passaram mostram o que de fato aconteceu. O mês atual e os seguintes mostram o previsto, com base no que está lançado. Clique num mês para abri-lo.</Info>
        <span className="spacer" />
      </div>

      <div className="grid grid-4">
        <div className="card kpi"><span className="label">Entradas no ano</span><Money v={totEntradas} className="value pos" /></div>
        <div className="card kpi"><span className="label">Saídas no ano</span><Money v={-totSaidas} className="value" /></div>
        <div className="card kpi"><span className="label">Resultado</span><Money v={totEntradas - totSaidas} className="value" colorir sinal /></div>
        <div className="card kpi destaque">
          <span className="label">Saldo no fim do ano</span>
          {antes(linhas[11].ym) ? <span className="value faint">—</span> : <Money v={linhas[11].resumo.fim} className="value" />}
        </div>
      </div>

      <div className="grid grid-2">
        <div className="card">
          <div className="card-head"><h3 className="grow">Entradas × saídas</h3></div>
          <div className="card-pad">
            {linhasValidas.length ? (
              <GraficoEntradasSaidas itens={linhasValidas.map((l) => ({ ym: l.ym, entradas: l.resumo.entrou + l.resumo.vaiEntrar, saidas: l.resumo.saiu + l.resumo.vaiSair, destaque: l.ym === atual }))} />
            ) : (
              <p className="small muted">A planilha começa depois deste ano.</p>
            )}
            <div className="legenda"><span><i style={{ background: 'var(--good)' }} />entradas</span><span><i style={{ background: 'var(--bad)' }} />saídas</span></div>
          </div>
        </div>
        <div className="card">
          <div className="card-head"><h3 className="grow">Saldo no fim de cada mês</h3></div>
          <div className="card-pad">
            {linhasValidas.length ? (
              <GraficoBarrasMes titulo="Saldo no fim de cada mês" itens={linhasValidas.map((l) => ({ ym: l.ym, valor: l.resumo.fim, destaque: l.ym === atual }))} />
            ) : (
              <p className="small muted">A planilha começa depois deste ano.</p>
            )}
          </div>
        </div>
      </div>

      <div className="card">
        <div className="card-head"><h3 className="grow">Mês a mês</h3><span className="small muted">clique num mês para abrir</span></div>
        <div className="tabela-scroll">
          <table className="grade pivot">
            <thead>
              <tr>
                <th>Mês</th>
                <th className="valor">Saldo no início</th>
                <th className="valor">Entradas</th>
                <th className="valor">Saídas</th>
                <th className="valor">Resultado</th>
                <th className="valor">Saldo no fim</th>
                <th>Situação</th>
              </tr>
            </thead>
            <tbody>
              {linhas.map(({ ym, resumo }) => {
                const e = resumo.entrou + resumo.vaiEntrar;
                const s = resumo.saiu + resumo.vaiSair;
                if (antes(ym)) {
                  if (ym !== meses.find(antes)) return null;
                  const ultimoAntes = [...meses].filter(antes).pop()!;
                  return (
                    <tr key={ym} className="antes-inicio">
                      <td colSpan={7}>{ym === ultimoAntes ? monthName(ym) : `${monthName(ym)} a ${monthName(ultimoAntes).toLowerCase()}`}: antes do início da planilha</td>
                    </tr>
                  );
                }
                return (
                  <tr key={ym} style={{ cursor: 'pointer' }} onClick={() => props.irMes(ym)} className={ym === atual ? 'mes-atual' : ''}>
                    <td className="bold">{monthName(ym)}</td>
                    <td className="valor"><Money v={resumo.inicio + resumo.ajustes} /></td>
                    <td className="valor"><Money v={e} className="pos" /></td>
                    <td className="valor"><Money v={-s} /></td>
                    <td className="valor"><Money v={e - s} colorir sinal /></td>
                    <td className="valor bold"><Money v={resumo.fim} /></td>
                    <td><span className={`tag ${resumo.fase === 'passado' ? 'pago' : resumo.fase === 'atual' ? 'hoje' : ''}`}>{resumo.fase === 'passado' ? 'realizado' : resumo.fase === 'atual' ? 'mês atual' : 'previsto'}</span></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <div className="card">
        <div className="tabs" style={{ padding: '0 0.75rem' }}>
          <button className={aba === 'secao' ? 'on' : ''} onClick={() => setAba('secao')}>Por seção</button>
          <button className={aba === 'categoria' ? 'on' : ''} onClick={() => setAba('categoria')}>Por categoria</button>
          <span className="spacer" />
          <Info>Cada valor fica no mês a que a conta pertence: o pago quando já foi pago, o previsto quando ainda está em aberto.</Info>
        </div>
        <div className="tabela-scroll">
          <table className="grade pivot">
            <thead>
              <tr>
                <th>{aba === 'secao' ? 'Seção' : 'Categoria'}</th>
                {colunas.map(({ m, i }) => <th key={m} className={`valor ${m === atual ? 'mes-atual' : ''}`}>{MESES_CURTOS[i]}</th>)}
                <th className="valor">Total</th>
              </tr>
            </thead>
            <tbody>
              {pivot.map((l) => (
                <tr key={l.chave}>
                  <td><span className="pivot-nome"><span className="bolinha" style={{ background: l.cor }} />{l.nome}</span></td>
                  {colunas.map(({ m, i }) => (
                    <td key={m} className={`valor small ${m === atual ? 'mes-atual' : ''}`}>
                      {l.valores[i] ? <span className={`num ${l.tipo === 'entrada' ? 'pos' : ''}`}>{fmtBRL(l.valores[i])}</span> : <span className="faint">—</span>}
                    </td>
                  ))}
                  <td className="valor bold"><span className="num">{fmtBRL(l.valores.reduce((a, b) => a + b, 0))}</span></td>
                </tr>
              ))}
              {!pivot.length && <tr><td colSpan={colunas.length + 2} className="muted small">Nada lançado neste ano.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
