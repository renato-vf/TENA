// Todos os lançamentos numa grade, como uma planilha: filtros, busca,
// ordenação por coluna, edição e exportação do que está filtrado.
import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Download, LayoutList, Search, SlidersHorizontal } from 'lucide-react';
import { store, useStore } from '../db/store';
import { lancView, secoes } from '../db/ops';
import type { Categoria, LancamentoView } from '../db/types';
import { Money, Vazio } from '../ui/kit';
import { PayBox } from './Mes';
import { LancamentoDialog } from './LancamentoDialog';
import { salvarExportacao } from '../db/file';
import { currentYm, fmtBRL, fmtDate, plural, todayISO } from '../lib/format';
import { Info } from '../ui/pop';
import { useDaTela } from '../ui/voltar';
import { useCelular, verboTocar } from '../ui/celular';
import { Vlr } from '../ui/privado';

type Coluna = 'vencimento' | 'descricao' | 'secao' | 'categoria' | 'conta' | 'previsto' | 'pago' | 'pagamento' | 'situacao';

const situacao = (l: LancamentoView, hoje: string) =>
  l.status === 'pago' ? 'pago' : l.status === 'cancelado' ? 'cancelado' : l.vencimento < hoje ? 'atrasado' : 'em aberto';

/** Linhas desenhadas de cada vez: a lista cresce sozinha quando a pessoa chega perto do fim. */
const LEVA = 80;

/** "05/10/26": no celular, a data cabe na linha da categoria. */
const dataCurta = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(2, 4)}`;

export function LancamentosScreen() {
  useStore();
  const celular = useCelular();
  const ano = currentYm().slice(0, 4);
  const [de, setDe] = useDaTela('l-de', `${ano}-01`);
  const [ate, setAte] = useDaTela('l-ate', `${ano}-12`);
  const [tipo, setTipo] = useDaTela<'' | 'entrada' | 'saida'>('l-tipo', '');
  const [secaoId, setSecaoId] = useDaTela('l-secaoId', '');
  const [categoriaId, setCategoriaId] = useDaTela('l-categoriaId', '');
  const [status, setStatus] = useDaTela('l-status', '');
  const [busca, setBusca] = useDaTela('l-busca', '');
  const [filtrosAbertos, setFiltrosAbertos] = useDaTela('l-filtrosAbertos', false);
  const filtrosAtivos = [de !== `${ano}-01`, ate !== `${ano}-12`, tipo, secaoId, categoriaId, status].filter(Boolean).length;
  const [ordem, setOrdem] = useDaTela<{ col: Coluna; asc: boolean }>('l-ordem', { col: 'vencimento', asc: true });
  const [limite, setLimite] = useDaTela('l-limite', LEVA);
  const fimDaLista = useRef<HTMLDivElement>(null);
  const [editar, setEditar] = useState<number | null>(null);
  const hoje = todayISO();

  const listaSecoes = secoes(true);
  const variasContas = Number(store.value('SELECT count(*) FROM contas WHERE ativa = 1')) > 1;
  const categorias = store.all<Categoria>('SELECT * FROM categorias ORDER BY tipo, ordem, nome');

  const todos = lancView('l.competencia >= ? AND l.competencia <= ?', [de || '0000-00', ate || '9999-99'], 'l.vencimento, l.id');
  const filtrados = useMemo(() => {
    const q = busca.trim().toLowerCase();
    let lista = todos.filter((l) => {
      if (tipo && l.tipo !== tipo) return false;
      if (secaoId && String(l.secao_id) !== secaoId) return false;
      if (categoriaId === 'nenhuma' ? l.categoria_id !== null : categoriaId && String(l.categoria_id) !== categoriaId) return false;
      const sit = situacao(l, hoje);
      if (status ? sit !== status : sit === 'cancelado') return false;
      if (q && !`${l.descricao} ${l.observacao} ${l.categoria_nome ?? ''} ${l.secao_nome}`.toLowerCase().includes(q)) return false;
      return true;
    });
    const val = (l: LancamentoView): string | number => {
      switch (ordem.col) {
        case 'vencimento': return l.vencimento;
        case 'descricao': return l.descricao.toLowerCase();
        case 'secao': return l.secao_nome;
        case 'categoria': return l.categoria_nome ?? '';
        case 'conta': return l.conta_nome ?? '';
        case 'previsto': return (l.tipo === 'entrada' ? 1 : -1) * l.valor_previsto;
        case 'pago': return (l.tipo === 'entrada' ? 1 : -1) * (l.valor_pago ?? 0);
        case 'pagamento': return l.data_pagamento ?? '';
        case 'situacao': return situacao(l, hoje);
      }
    };
    lista = [...lista].sort((a, b) => {
      const va = val(a);
      const vb = val(b);
      const c = va < vb ? -1 : va > vb ? 1 : a.id - b.id;
      return ordem.asc ? c : -c;
    });
    return lista;
  }, [todos, tipo, secaoId, categoriaId, status, busca, ordem, hoje]);

  const faltam = filtrados.length - limite;
  useEffect(() => {
    const el = fimDaLista.current;
    if (!el || faltam <= 0) return;
    const io = new IntersectionObserver((vistos) => vistos.some((v) => v.isIntersecting) && setLimite((l) => l + LEVA), { rootMargin: '900px 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, [faltam, setLimite]);

  const totPrev = filtrados.reduce((s, l) => s + (l.tipo === 'entrada' ? 1 : -1) * l.valor_previsto, 0);
  const totPago = filtrados.reduce((s, l) => s + (l.status === 'pago' ? (l.tipo === 'entrada' ? 1 : -1) * (l.valor_pago ?? 0) : 0), 0);

  const th = (col: Coluna, rotulo: string, cls = '') => (
    <th className={`sort ${cls}`} onClick={() => setOrdem((o) => ({ col, asc: o.col === col ? !o.asc : true }))}>
      <span className="row" style={{ gap: 4, justifyContent: cls.includes('right') ? 'flex-end' : undefined }}>
        {rotulo}
        {ordem.col === col && (ordem.asc ? <ArrowUp size={12} /> : <ArrowDown size={12} />)}
      </span>
    </th>
  );

  const exportar = () => {
    const q = (s: string) => `"${String(s ?? '').replace(/"/g, '""')}"`;
    const num = (c: number | null) => (c === null ? '' : (c / 100).toFixed(2).replace('.', ','));
    const linhas = [
      ['Vencimento', 'Descrição', 'Parcela', 'Seção', 'Tipo', 'Categoria', 'Conta', 'Previsto', 'Pago', 'Data do pagamento', 'Situação', 'Observação'].map(q).join(';'),
      ...filtrados.map((l) =>
        [fmtDate(l.vencimento), l.descricao, l.parcelas ? `${l.parcela}/${l.parcelas}` : '', l.secao_nome, l.tipo === 'entrada' ? 'Entrada' : 'Saída',
          l.categoria_nome ?? '', l.conta_nome ?? '', num(l.valor_previsto), l.status === 'pago' ? num(l.valor_pago) : '', fmtDate(l.data_pagamento),
          situacao(l, hoje), l.observacao].map((v) => q(String(v))).join(';'),
      ),
    ];
    void salvarExportacao(new Blob(['﻿' + linhas.join('\r\n')], { type: 'text/csv;charset=utf-8' }), 'Lancamentos.csv', 'Planilha CSV', 'text/csv', '.csv');
  };

  return (
    <div className="content">
      <div className="page-head">
        <div>
          <h1>Lançamentos</h1>
          <p className="sub">Tudo o que está na planilha. <Info>Use os filtros e a busca para achar qualquer lançamento. {verboTocar(true)} numa linha para editar.</Info></p>
        </div>
        <span className="spacer" />
        {!celular && <button className="btn" onClick={exportar}><Download size={16} /> Exportar CSV</button>}
      </div>

      <div className="card card-pad">
        <div className={`lanc-filtros ${filtrosAbertos ? 'abertos' : ''}`}>
          <div className="field f-filtro f-data">
            <label htmlFor="f-de">De</label>
            <input id="f-de" type="month" className="input" value={de} onChange={(e) => setDe(e.target.value)} />
          </div>
          <div className="field f-filtro f-data">
            <label htmlFor="f-ate">Até</label>
            <input id="f-ate" type="month" className="input" value={ate} onChange={(e) => setAte(e.target.value)} />
          </div>
          <div className="field f-filtro">
            <label htmlFor="f-tipo">Tipo</label>
            <select id="f-tipo" className="input" value={tipo} onChange={(e) => setTipo(e.target.value as '' | 'entrada' | 'saida')}>
              <option value="">Todos</option>
              <option value="entrada">Entradas</option>
              <option value="saida">Saídas</option>
            </select>
          </div>
          <div className="field f-filtro">
            <label htmlFor="f-secao">Seção</label>
            <select id="f-secao" className="input" value={secaoId} onChange={(e) => setSecaoId(e.target.value)}>
              <option value="">Todas</option>
              {listaSecoes.map((s) => <option key={s.id} value={s.id}>{s.nome}</option>)}
            </select>
          </div>
          <div className="field f-filtro">
            <label htmlFor="f-cat">Categoria</label>
            <select id="f-cat" className="input" value={categoriaId} onChange={(e) => setCategoriaId(e.target.value)}>
              <option value="">Todas</option>
              <option value="nenhuma">Sem categoria</option>
              {categorias.map((c) => <option key={c.id} value={c.id}>{c.icone} {c.nome}</option>)}
            </select>
          </div>
          <div className="field f-filtro">
            <label htmlFor="f-status">Situação</label>
            <select id="f-status" className="input" value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">Todas</option>
              <option value="em aberto">Em aberto</option>
              <option value="atrasado">Atrasados</option>
              <option value="pago">Pagos</option>
              <option value="cancelado">Removidos do mês</option>
            </select>
          </div>
          <div className="field f-busca">
            <label htmlFor="f-busca" className={celular ? 'sr-only' : ''}>Buscar</label>
            <div className="row" style={{ position: 'relative' }}>
              <Search size={16} className="faint" style={{ position: 'absolute', left: 10 }} />
              <input id="f-busca" className="input" style={{ paddingLeft: '2rem' }} placeholder={celular ? 'Buscar' : 'Descrição, categoria, observação…'} value={busca} onChange={(e) => setBusca(e.target.value)} />
              <button type="button" className={`btn so-celular-flex ${filtrosAtivos ? 'ativo' : ''}`} onClick={() => setFiltrosAbertos((v) => !v)} aria-expanded={filtrosAbertos} aria-controls="f-de">
                <SlidersHorizontal size={16} /> Filtros{filtrosAtivos ? ` (${filtrosAtivos})` : ''}
              </button>
            </div>
          </div>
        </div>
      </div>

      <div className="card">
        <div className="card-head">
          <span className="bold">{plural(filtrados.length, 'lançamento', 'lançamentos')}</span>
          <span className="spacer" />
          {celular && <button className="btn sm ghost" onClick={exportar}><Download size={15} />CSV</button>}
          <span className="small muted">previsto <b className="num">{fmtBRL(totPrev)}</b> · pago/recebido <b className="num">{fmtBRL(totPago)}</b></span>
        </div>
        {!filtrados.length && (Number(store.value('SELECT count(*) FROM lancamentos')) ? (
          <Vazio icone={<Search size={28} />} titulo="Nada com esses filtros" texto="Mude o período, a busca ou os filtros para ver outros lançamentos." />
        ) : (
          <Vazio icone={<LayoutList size={28} />} titulo="Nenhum lançamento ainda" texto={celular ? 'O botão + lança o primeiro.' : 'Use "Novo lançamento" para lançar o primeiro.'} />
        ))}
        {filtrados.length > 0 && <div className="tabela-scroll">
          <table className="grade lanc-grade">
            <thead>
              <tr>
                <th className="w-check"><span className="sr-only">Pago</span></th>
                {th('vencimento', 'Vencimento')}
                {th('descricao', 'Descrição')}
                {variasContas && th('conta', 'Conta')}
                {th('previsto', 'Valor', 'right')}
                {th('situacao', 'Situação')}
              </tr>
            </thead>
            <tbody>
              {filtrados.slice(0, limite).map((l) => {
                const sit = situacao(l, hoje);
                return (
                  <tr key={l.id} className={`${l.status === 'pago' ? 'pago' : ''} ${sit === 'atrasado' ? 'atrasado' : ''}`} style={{ cursor: 'pointer' }} onClick={(e) => {
                    if ((e.target as HTMLElement).closest('.paybox')) return;
                    setEditar(l.id);
                  }}>
                    <td className="w-check">{l.status !== 'cancelado' && <PayBox l={l} />}</td>
                    {!celular && <td className="num dia">{fmtDate(l.vencimento)}</td>}
                    <td>
                      <div className="lanc-desc">
                        <span className="desc-text">{l.descricao}</span>
                        {l.parcelas ? <span className="tag">{l.parcela}/{l.parcelas}</span> : null}
                      </div>
                      {celular ? (
                        <span className="lanc-meta"><span className="bolinha" style={{ background: l.secao_cor }} /><span className="num dia">{dataCurta(l.vencimento)}</span> · {l.categoria_nome ? `${l.categoria_icone ?? ''} ${l.categoria_nome}` : l.secao_nome}</span>
                      ) : (
                        <span className="lanc-meta"><span className="bolinha" style={{ background: l.secao_cor }} />{l.secao_nome}{l.categoria_nome ? ` · ${l.categoria_icone ?? ''} ${l.categoria_nome}` : ''}</span>
                      )}
                    </td>
                    {variasContas && !celular && <td className="small muted" style={{ whiteSpace: 'nowrap' }}>{l.conta_nome}</td>}
                    <td className="valor">
                      <Money v={(l.tipo === 'entrada' ? 1 : -1) * (l.status === 'pago' ? l.valor_pago ?? 0 : l.valor_previsto)} colorir={l.tipo === 'entrada'} />
                      {l.status === 'pago' && l.valor_pago !== l.valor_previsto && <span className="pago-dif">previsto <Vlr v={l.valor_previsto} /></span>}
                    </td>
                    <td className="lanc-sit">
                      {/* No celular o círculo marcado já diz que foi pago. */}
                      {celular && sit === 'pago' ? null : sit === 'pago' ? <span className="situacao-ok">{l.tipo === 'entrada' ? 'recebido' : 'pago'} em {fmtDate(l.data_pagamento)}</span>
                        : sit === 'atrasado' ? <span className="tag atrasado">atrasado</span>
                        : <span className="situacao-ok">{sit}</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>}
        {faltam > 0 && (
          <div ref={fimDaLista} style={{ padding: '0.75rem' }}>
            <button className="btn" onClick={() => setLimite((l) => l + 500)}>Mostrar mais ({faltam} restantes)</button>
          </div>
        )}
      </div>
      {editar !== null && <LancamentoDialog id={editar} onClose={() => setEditar(null)} />}
    </div>
  );
}
