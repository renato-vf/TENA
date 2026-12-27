// Monta a planilha do Excel a partir dos dados do Trifena: resumo do ano, uma
// aba por mês (no mesmo formato da planilha antiga, com fórmulas que conferem),
// todos os lançamentos, as contas fixas e as contas bancárias.
import { store } from '../db/store';
import { contas, lancView, secoes } from '../db/ops';
import { resumoMes, saldoHoje } from '../db/calc';
import type { Recorrencia } from '../db/types';
import { MESES, MESES_CURTOS, fmtDate, todayISO } from '../lib/format';
import { gerarXlsx, dataExcel, ref, type Aba, type Celula, type Estilo } from './writer';
import { cartoes, itensDaFatura, limiteUsado } from '../db/cartoes';
import { financiamentos, resumoFinanciamento, tipoFin } from '../db/financiamentos';
import { metas, progressoMeta } from '../db/metas';

const T = (v: string, e?: Estilo): Celula => ({ v, e });
const N = (v: number | null, e?: Estilo): Celula => ({ v, e });
const F = (formula: string, valor: number | undefined, e?: Estilo): Celula => ({ v: { formula, valor }, e });

const moeda: Estilo = { formato: 'moeda', borda: true };
const moedaNeg: Estilo = { formato: 'moeda', borda: true, negrito: true };
const cab: Estilo = { negrito: true, fundo: '#e2f0ee', corFonte: '#003d50', borda: true, alinhar: 'center' };
const txt: Estilo = { borda: true };
const data: Estilo = { formato: 'data', borda: true, alinhar: 'center' };
const titulo: Estilo = { negrito: true, tamanho: 16, corFonte: '#003d50' };
const sub: Estilo = { italico: true, corFonte: '#5b6676' };

const reais = (c: number | null | undefined) => (c === null || c === undefined ? null : Math.round(c) / 100);

function situacaoTexto(status: string, vencimento: string): string {
  if (status === 'pago') return 'Pago';
  return vencimento < todayISO() ? 'Atrasado' : 'Em aberto';
}

export function montarExcel(ano: number): Uint8Array {
  const abas: Aba[] = [];
  const nomePlanilha = store.meta('nome');
  const listaSecoes = secoes();

  // ---------- Resumo do ano ----------
  {
    const linhas: (Celula | null)[][] = [];
    linhas.push([T(`${nomePlanilha} — resumo de ${ano}`, titulo)]);
    linhas.push([T(`Gerado pelo Trifena em ${fmtDate(todayISO())}. Meses passados mostram o realizado; o mês atual e os seguintes, o previsto.`, sub)]);
    linhas.push([]);
    linhas.push(['Mês', 'Saldo no início', 'Entradas', 'Saídas', 'Resultado', 'Saldo no fim', 'Situação'].map((h) => T(h, cab)));
    const r0 = linhas.length;
    for (let m = 1; m <= 12; m++) {
      const ym = `${ano}-${String(m).padStart(2, '0')}`;
      const r = resumoMes(ym);
      const linha = linhas.length;
      const entradas = r.entrou + r.vaiEntrar;
      const saidas = r.saiu + r.vaiSair;
      linhas.push([
        T(MESES[m - 1].charAt(0).toUpperCase() + MESES[m - 1].slice(1), txt),
        N(reais(r.inicio + r.ajustes), moeda),
        N(reais(entradas), moeda),
        N(reais(saidas), moeda),
        F(`${ref(linha, 2)}-${ref(linha, 3)}`, reais(entradas - saidas) ?? 0, moeda),
        N(reais(r.fim), moedaNeg),
        T(r.fase === 'passado' ? 'Realizado' : r.fase === 'atual' ? 'Mês atual' : 'Previsto', { ...txt, alinhar: 'center' }),
      ]);
    }
    const rN = linhas.length - 1;
    linhas.push([
      T('Total do ano', { ...cab, alinhar: 'left' }),
      null,
      F(`SUM(${ref(r0, 2)}:${ref(rN, 2)})`, undefined, { ...moeda, negrito: true }),
      F(`SUM(${ref(r0, 3)}:${ref(rN, 3)})`, undefined, { ...moeda, negrito: true }),
      F(`SUM(${ref(r0, 4)}:${ref(rN, 4)})`, undefined, { ...moeda, negrito: true }),
    ]);
    abas.push({ nome: `Resumo ${ano}`, linhas, larguras: [16, 17, 16, 16, 16, 17, 13], congelarLinhas: 4, corAba: '#02505b', mesclar: ['A1:G1', 'A2:G2'] });
  }

  // ---------- Uma aba por mês ----------
  const LARG_BLOCO = [12, 30, 20, 14, 14, 12];
  for (let m = 1; m <= 12; m++) {
    const ym = `${ano}-${String(m).padStart(2, '0')}`;
    const r = resumoMes(ym);
    const linhas: (Celula | null)[][] = [];
    const mesclar: string[] = [];
    const larguras: number[] = [];
    const nomeMes = MESES[m - 1].toUpperCase();
    linhas[0] = [T(`${nomeMes} ${ano}`, titulo)];
    linhas[1] = [T(nomePlanilha, sub)];
    const totaisEntradas: { prev: string; pago: string }[] = [];
    const totaisSaidas: { prev: string; pago: string }[] = [];
    let col = 0;
    const setCel = (rr: number, cc: number, cel: Celula | null) => {
      if (!linhas[rr]) linhas[rr] = [];
      linhas[rr][cc] = cel;
    };
    for (const s of listaSecoes) {
      const itens = lancView("l.competencia = ? AND l.secao_id = ? AND l.status <> 'cancelado'", [ym, s.id], 'l.vencimento, l.id');
      const c0 = col;
      setCel(3, c0, T(s.nome.toUpperCase(), { negrito: true, corFonte: '#ffffff', fundo: s.cor, alinhar: 'center', borda: true }));
      for (let k = 1; k < 6; k++) setCel(3, c0 + k, T('', { fundo: s.cor, borda: true }));
      mesclar.push(`${ref(3, c0)}:${ref(3, c0 + 5)}`);
      ['VENCIMENTO', 'DESCRIÇÃO', 'CATEGORIA', 'PREVISTO', s.tipo === 'entrada' ? 'RECEBIDO' : 'PAGO', 'SITUAÇÃO'].forEach((h, k) =>
        setCel(4, c0 + k, T(h, cab)),
      );
      let rr = 5;
      for (const l of itens) {
        setCel(rr, c0, N(dataExcel(l.vencimento), data));
        setCel(rr, c0 + 1, T(l.parcelas ? `${l.descricao} (${l.parcela}/${l.parcelas})` : l.descricao, txt));
        setCel(rr, c0 + 2, T(l.categoria_nome ?? '', txt));
        setCel(rr, c0 + 3, N(reais(l.valor_previsto), moeda));
        setCel(rr, c0 + 4, l.status === 'pago' ? N(reais(l.valor_pago), moeda) : T('', moeda));
        setCel(rr, c0 + 5, T(situacaoTexto(l.status, l.vencimento), { ...txt, alinhar: 'center', corFonte: l.status === 'pago' ? '#15803d' : l.vencimento < todayISO() ? '#c62828' : '#5b6676' }));
        rr++;
      }
      if (!itens.length) {
        setCel(rr, c0 + 1, T('(nada lançado)', { ...txt, italico: true, corFonte: '#8a94a3' }));
        for (const k of [0, 2, 3, 4, 5]) setCel(rr, c0 + k, T('', txt));
        rr++;
      }
      const prevTot = itens.reduce((a, l) => a + l.valor_previsto, 0);
      const pagoTot = itens.reduce((a, l) => a + (l.status === 'pago' ? l.valor_pago ?? 0 : 0), 0);
      setCel(rr, c0 + 1, T('TOTAL', { ...cab, alinhar: 'left' }));
      setCel(rr, c0, T('', cab));
      setCel(rr, c0 + 2, T('', cab));
      setCel(rr, c0 + 3, F(`SUM(${ref(5, c0 + 3)}:${ref(rr - 1, c0 + 3)})`, reais(prevTot) ?? 0, { ...moeda, negrito: true, fundo: '#e8edf5' }));
      setCel(rr, c0 + 4, F(`SUM(${ref(5, c0 + 4)}:${ref(rr - 1, c0 + 4)})`, reais(pagoTot) ?? 0, { ...moeda, negrito: true, fundo: '#e8edf5' }));
      setCel(rr, c0 + 5, T('', cab));
      (s.tipo === 'entrada' ? totaisEntradas : totaisSaidas).push({ prev: ref(rr, c0 + 3), pago: ref(rr, c0 + 4) });
      larguras.push(...LARG_BLOCO, 3);
      col += 7;
    }
    // Situação do mês
    const cs = col;
    const somar = (lista: { prev: string; pago: string }[], campo: 'prev' | 'pago') => (lista.length ? lista.map((x) => x[campo]).join('+') : '0');
    setCel(3, cs, T('SITUAÇÃO DO MÊS', { negrito: true, corFonte: '#ffffff', fundo: '#1f2937', alinhar: 'center', borda: true }));
    setCel(3, cs + 1, T('', { fundo: '#1f2937', borda: true }));
    mesclar.push(`${ref(3, cs)}:${ref(3, cs + 1)}`);
    const linhaSit = (rr: number, rotulo: string, cel: Celula, destaque = false) => {
      setCel(rr, cs, T(rotulo, { borda: true, negrito: destaque }));
      setCel(rr, cs + 1, cel);
    };
    linhaSit(4, r.inicioConta ? 'Saldo inicial (informado)' : 'Saldo no início do mês', N(reais(r.inicio + r.ajustes), moeda));
    linhaSit(5, 'Entradas previstas', F(somar(totaisEntradas, 'prev'), reais(r.porCompetencia.entradasPrevisto) ?? 0, moeda));
    linhaSit(6, 'Recebido', F(somar(totaisEntradas, 'pago'), reais(r.porCompetencia.entradasPago) ?? 0, moeda));
    linhaSit(7, 'Saídas previstas', F(somar(totaisSaidas, 'prev'), reais(r.porCompetencia.saidasPrevisto) ?? 0, moeda));
    linhaSit(8, 'Pago', F(somar(totaisSaidas, 'pago'), reais(r.porCompetencia.saidasPago) ?? 0, moeda));
    linhaSit(9, 'Resultado previsto do mês', F(`${ref(5, cs + 1)}-${ref(7, cs + 1)}`, reais(r.porCompetencia.entradasPrevisto - r.porCompetencia.saidasPrevisto) ?? 0, moedaNeg), true);
    linhaSit(10, r.fase === 'passado' ? 'Saldo no fim do mês' : 'Saldo previsto no fim do mês', N(reais(r.fim), moedaNeg), true);
    setCel(12, cs, T('O saldo no fim considera a data em que cada conta foi paga e o que ficou em atraso.', { ...sub, quebrar: true }));
    mesclar.push(`${ref(12, cs)}:${ref(14, cs + 1)}`);
    larguras.push(30, 17);
    abas.push({ nome: MESES_CURTOS[m - 1].toUpperCase(), linhas, larguras, mesclar, congelarLinhas: 5, corAba: '#64748b' });
  }

  // ---------- Lançamentos ----------
  {
    const itens = lancView("l.competencia >= ? AND l.competencia <= ? AND l.status <> 'cancelado'", [`${ano}-01`, `${ano}-12`], 'l.vencimento, l.id');
    const linhas: (Celula | null)[][] = [];
    const cabecalho = ['Mês', 'Vencimento', 'Seção', 'Tipo', 'Descrição', 'Parcela', 'Categoria', 'Conta', 'Previsto', 'Pago', 'Data do pagamento', 'Situação', 'Observação'];
    linhas.push(cabecalho.map((h) => T(h, cab)));
    for (const l of itens) {
      const [y, mm] = l.competencia.split('-');
      linhas.push([
        T(`${MESES_CURTOS[Number(mm) - 1]}/${y.slice(2)}`, txt),
        N(dataExcel(l.vencimento), data),
        T(l.secao_nome, txt),
        T(l.tipo === 'entrada' ? 'Entrada' : 'Saída', txt),
        T(l.descricao, txt),
        T(l.parcelas ? `${l.parcela}/${l.parcelas}` : '', { ...txt, alinhar: 'center' }),
        T(l.categoria_nome ?? '', txt),
        T(l.conta_nome ?? '', txt),
        N(reais(l.valor_previsto), moeda),
        l.status === 'pago' ? N(reais(l.valor_pago), moeda) : T('', moeda),
        l.data_pagamento ? N(dataExcel(l.data_pagamento), data) : T('', data),
        T(situacaoTexto(l.status, l.vencimento), txt),
        T(l.observacao ?? '', txt),
      ]);
    }
    abas.push({
      nome: 'Lançamentos', linhas, larguras: [9, 12, 18, 9, 32, 8, 20, 18, 14, 14, 13, 11, 30], congelarLinhas: 1,
      filtro: `A1:${ref(Math.max(1, linhas.length - 1), cabecalho.length - 1)}`, corAba: '#16a34a',
    });
  }

  // ---------- Contas fixas e parcelas ----------
  {
    const recs = store.all<Recorrencia & { secao_nome: string; categoria_nome: string | null }>(
      `SELECT r.*, s.nome AS secao_nome, c.nome AS categoria_nome FROM recorrencias r JOIN secoes s ON s.id = r.secao_id
       LEFT JOIN categorias c ON c.id = r.categoria_id ORDER BY r.parcelas IS NOT NULL, s.ordem, r.descricao`,
    );
    const linhas: (Celula | null)[][] = [];
    linhas.push(['Descrição', 'Seção', 'Categoria', 'Valor', 'Dia', 'Começa', 'Termina', 'Parcelas'].map((h) => T(h, cab)));
    const mes = (ymv: string | null) => (ymv ? `${MESES_CURTOS[Number(ymv.slice(5, 7)) - 1]}/${ymv.slice(2, 4)}` : '');
    for (const r of recs) {
      const termina = r.parcelas ? (() => {
        const [y, mm] = r.inicio.split('-').map(Number);
        const total = y * 12 + (mm - 1) + r.parcelas - 1;
        return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, '0')}`;
      })() : r.fim;
      linhas.push([
        T(r.descricao, txt), T(r.secao_nome, txt), T(r.categoria_nome ?? '', txt), N(reais(r.valor), moeda),
        N(r.dia, { ...txt, alinhar: 'center' }), T(mes(r.inicio), { ...txt, alinhar: 'center' }),
        T(termina ? mes(termina) : 'sem data', { ...txt, alinhar: 'center' }), T(r.parcelas ? `${r.parcelas}x` : '', { ...txt, alinhar: 'center' }),
      ]);
    }
    abas.push({ nome: 'Fixas e parcelas', linhas, larguras: [30, 18, 20, 14, 6, 10, 11, 10], congelarLinhas: 1, corAba: '#7c3aed' });
  }

  // ---------- Contas bancárias ----------
  {
    const linhas: (Celula | null)[][] = [];
    linhas.push(['Conta', 'Tipo', 'Saldo inicial', 'Desde', 'Saldo hoje'].map((h) => T(h, cab)));
    for (const c of contas()) {
      linhas.push([T(c.nome, txt), T(c.tipo, txt), N(reais(c.saldo_inicial), moeda), N(dataExcel(c.data_inicial), data), N(reais(saldoHoje(c.id)), moedaNeg)]);
    }
    abas.push({ nome: 'Contas', linhas, larguras: [24, 14, 15, 12, 15], congelarLinhas: 1, corAba: '#0d9488' });
  }

  // ---------- Cartões: faturas do ano e cada compra destrinchada ----------
  const listaCartoes = cartoes(true);
  if (listaCartoes.length) {
    const linhas: (Celula | null)[][] = [];
    linhas.push([T(`Cartões de crédito — faturas de ${ano}`, titulo)]);
    linhas.push([T('Cada fatura soma as compras e parcelas abaixo. As faturas também aparecem nas abas dos meses, na seção Cartões de crédito.', sub)]);
    linhas.push([]);
    linhas.push(['Cartão', ...MESES_CURTOS.map((m) => m.toUpperCase()), 'TOTAL'].map((h) => T(h, cab)));
    const ini = linhas.length + 1;
    for (const c of listaCartoes) {
      const linha: (Celula | null)[] = [T(c.nome, txt)];
      for (let m = 1; m <= 12; m++) {
        const ym = `${ano}-${String(m).padStart(2, '0')}`;
        linha.push(N(reais(itensDaFatura(c.id, ym).reduce((t, i) => t + i.valor, 0)), moeda));
      }
      const r = linhas.length + 1;
      linha.push(F(`SUM(B${r}:M${r})`, undefined, moedaNeg));
      linhas.push(linha);
    }
    const fim = linhas.length;
    linhas.push([T('Total', { ...cab, alinhar: 'left' }), ...Array.from({ length: 13 }, (_, k) => {
      const col = String.fromCharCode(66 + k);
      return F(`SUM(${col}${ini}:${col}${fim})`, undefined, moedaNeg);
    })]);
    linhas.push([]);
    linhas.push(['Cartão', 'Data da compra', 'Compra', 'Categoria', 'Fatura', 'Parcela', 'Valor na fatura', 'Limite usado hoje'].map((h) => T(h, cab)));
    for (const c of listaCartoes) {
      let primeira = true;
      for (let m = 1; m <= 12; m++) {
        const ym = `${ano}-${String(m).padStart(2, '0')}`;
        for (const i of itensDaFatura(c.id, ym)) {
          linhas.push([
            T(c.nome, txt), N(dataExcel(i.data), data), T(i.descricao, txt), T(i.categoria_nome ?? '', txt), T(`${MESES_CURTOS[m - 1]}/${ano}`, txt),
            T(i.parcelas ? `${i.parcela}/${i.parcelas}` : i.mensal ? 'mensal' : 'à vista', txt), N(reais(i.valor), moeda),
            primeira ? N(reais(limiteUsado(c)), moeda) : null,
          ]);
          primeira = false;
        }
      }
    }
    abas.push({ nome: 'Cartões', linhas, larguras: [20, 13, 28, 18, 11, 10, 14, 15, 12, 12, 12, 12, 12, 14], congelarLinhas: 4, corAba: '#be185d', mesclar: ['A1:N1', 'A2:N2'] });
  }

  // ---------- Financiamentos ----------
  const listaFin = financiamentos();
  if (listaFin.length) {
    const linhas: (Celula | null)[][] = [];
    linhas.push(['Financiamento', 'Tipo', 'Banco', 'Parcela', 'Pagas', 'Total', 'Soma das parcelas que faltam', 'Para quitar hoje', 'Última parcela'].map((h) => T(h, cab)));
    for (const f of listaFin) {
      const r = resumoFinanciamento(f);
      linhas.push([
        T(f.nome, txt), T(tipoFin(f.tipo).nome, txt), T(f.credor, txt), N(reais(f.valor_parcela), moeda), N(r.pagas, txt), N(r.pagas + r.restantes, txt),
        N(reais(r.valorRestante), moeda), N(reais(r.saldoDevedor), moedaNeg),
        T(r.ultima ? `${MESES_CURTOS[Number(r.ultima.slice(5)) - 1]}/${r.ultima.slice(0, 4)}` : 'quitado', txt),
      ]);
    }
    linhas.push([]);
    linhas.push(['Financiamento', 'Parcela', 'Vencimento', 'Valor', 'Situação'].map((h) => T(h, cab)));
    for (const f of listaFin) {
      for (const l of lancView('l.financiamento_id = ?', [f.id], 'l.vencimento')) {
        linhas.push([T(f.nome, txt), T(l.parcela ? `${l.parcela}/${l.parcelas}` : l.descricao, txt), N(dataExcel(l.vencimento), data),
          N(reais(l.status === 'pago' ? l.valor_pago : l.valor_previsto), moeda), T(situacaoTexto(l.status, l.vencimento), txt)]);
      }
    }
    abas.push({ nome: 'Financiamentos', linhas, larguras: [24, 18, 18, 13, 8, 8, 18, 16, 13], congelarLinhas: 1, corAba: '#0891b2' });
  }

  // ---------- Metas ----------
  const listaMetas = metas(true);
  if (listaMetas.length) {
    const linhas: (Celula | null)[][] = [];
    linhas.push(['Meta', 'Objetivo', 'Guardado', 'Falta', 'Guardando por mês', 'Prazo'].map((h) => T(h, cab)));
    listaMetas.forEach((m, k) => {
      const p = progressoMeta(m);
      const r = k + 2;
      linhas.push([T(`${m.icone} ${m.nome}`, txt), N(reais(m.alvo), moeda), N(reais(p.guardado), moeda), F(`MAX(0,B${r}-C${r})`, reais(p.falta) ?? 0, moedaNeg),
        N(reais(p.mensal), moeda), T(m.data_alvo ? `${MESES_CURTOS[Number(m.data_alvo.slice(5)) - 1]}/${m.data_alvo.slice(0, 4)}` : '—', txt)]);
    });
    abas.push({ nome: 'Metas', linhas, larguras: [28, 14, 14, 14, 17, 10], congelarLinhas: 1, corAba: '#16a34a' });
  }

  return gerarXlsx(abas);
}

/** Todos os lançamentos em CSV (separado por ponto e vírgula, como o Excel em português espera). */
export function montarCsv(): string {
  const itens = lancView("l.status <> 'cancelado'", [], 'l.vencimento, l.id');
  const q = (s: string) => `"${String(s ?? '').replace(/"/g, '""')}"`;
  const num = (c: number | null) => (c === null ? '' : (c / 100).toFixed(2).replace('.', ','));
  const linhas = [
    ['Mês', 'Vencimento', 'Seção', 'Tipo', 'Descrição', 'Parcela', 'Categoria', 'Conta', 'Previsto', 'Pago', 'Data do pagamento', 'Situação', 'Observação'].map(q).join(';'),
    ...itens.map((l) =>
      [
        l.competencia, fmtDate(l.vencimento), l.secao_nome, l.tipo === 'entrada' ? 'Entrada' : 'Saída', l.descricao,
        l.parcelas ? `${l.parcela}/${l.parcelas}` : '', l.categoria_nome ?? '', l.conta_nome ?? '', num(l.valor_previsto),
        l.status === 'pago' ? num(l.valor_pago) : '', fmtDate(l.data_pagamento), situacaoTexto(l.status, l.vencimento), l.observacao ?? '',
      ].map((v) => q(String(v))).join(';'),
    ),
  ];
  return '﻿' + linhas.join('\r\n');
}
