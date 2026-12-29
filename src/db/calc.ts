// Cálculos de saldo, projeção e "quanto posso gastar".
//
// Regra única para qualquer data D:
//   saldo no início do dia D = saldos iniciais das contas (que já existiam em D)
//                             + tudo o que foi pago/recebido antes de D
//                             + (se D é depois de hoje) tudo o que está em aberto com vencimento antes de D
// Contas em atraso entram na previsão como se fossem pagas hoje.
import type { SqlValue } from 'sql.js';
import { store } from './store';
import type { Categoria, LancamentoView, Tipo } from './types';
import { lancView } from './ops';
import { addDays, addMonths, currentYm, daysInMonth, firstDay, fmtBRL, lastDay, todayISO } from '../lib/format';

export interface OpcoesSaldo {
  /** Ignora entradas ainda não recebidas (modo conservador). */
  semEntradasAbertas?: boolean;
  contaId?: number;
  /** Só contas de uso do dia a dia (sem poupança e investimentos). */
  soDisponivel?: boolean;
}

const DISPONIVEL = "AND c.tipo NOT IN ('poupanca','investimento')";

const SINAL = "CASE s.tipo WHEN 'entrada' THEN 1 ELSE -1 END";

// Somas acumuladas por dia, calculadas uma vez e guardadas até a próxima mudança nos dados.
// Antes, cada dia de um gráfico ou de um extrato fazia a sua própria consulta (150 por tela, com
// milhares de lançamentos); agora é uma consulta por tipo de soma, e cada dia vira uma busca rápida.
interface Serie {
  datas: string[];
  acum: number[];
}
const series = new Map<string, Serie>();
let seriesRevisao = -1;

function serie(chave: string, sql: string, params: SqlValue[]): Serie {
  if (seriesRevisao !== store.revisao) {
    series.clear();
    seriesRevisao = store.revisao;
  }
  let s = series.get(chave);
  if (!s) {
    const datas: string[] = [];
    const acum: number[] = [];
    let total = 0;
    for (const r of store.all<{ d: string; v: number }>(sql, params)) {
      total += Number(r.v) || 0;
      datas.push(r.d);
      acum.push(total);
    }
    s = { datas, acum };
    series.set(chave, s);
  }
  return s;
}

/** Soma de tudo o que tem data anterior a `data` (ou até `data`, inclusive). */
function somaAntes(s: Serie, data: string, inclusive = false): number {
  let lo = 0;
  let hi = s.datas.length;
  while (lo < hi) {
    const m = (lo + hi) >> 1;
    if (s.datas[m] < data || (inclusive && s.datas[m] === data)) lo = m + 1;
    else hi = m;
  }
  return lo === 0 ? 0 : s.acum[lo - 1];
}

function baseContas(ateInclusive: string, o: OpcoesSaldo = {}): number {
  const s = serie(
    `base|${o.contaId ?? ''}|${o.soDisponivel ? 1 : 0}`,
    `SELECT c.data_inicial AS d, SUM(c.saldo_inicial) AS v FROM contas c
     WHERE c.ativa = 1 AND c.data_inicial IS NOT NULL ${o.contaId ? 'AND c.id = ?' : ''} ${o.soDisponivel ? DISPONIVEL : ''}
     GROUP BY c.data_inicial ORDER BY c.data_inicial`,
    o.contaId ? [o.contaId] : [],
  );
  return somaAntes(s, ateInclusive, true);
}

function pagosAntes(dataExclusiva: string, o: OpcoesSaldo = {}): number {
  const s = serie(
    `pagos|${o.contaId ?? ''}|${o.soDisponivel ? 1 : 0}`,
    `SELECT l.data_pagamento AS d, SUM(${SINAL} * l.valor_pago) AS v
     FROM lancamentos l JOIN secoes s ON s.id = l.secao_id JOIN contas c ON c.id = l.conta_id
     WHERE l.status = 'pago' AND c.ativa = 1 AND l.data_pagamento IS NOT NULL AND l.data_pagamento >= c.data_inicial
     ${o.contaId ? 'AND c.id = ?' : ''} ${o.soDisponivel ? DISPONIVEL : ''}
     GROUP BY l.data_pagamento ORDER BY l.data_pagamento`,
    o.contaId ? [o.contaId] : [],
  );
  return somaAntes(s, dataExclusiva);
}

function abertosAntes(dataExclusiva: string, o: OpcoesSaldo = {}): number {
  const s = serie(
    `abertos|${o.contaId ?? ''}|${o.soDisponivel ? 1 : 0}|${o.semEntradasAbertas ? 1 : 0}`,
    `SELECT l.vencimento AS d, SUM(${SINAL} * l.valor_previsto) AS v
     FROM lancamentos l JOIN secoes s ON s.id = l.secao_id JOIN contas c ON c.id = l.conta_id
     WHERE l.status = 'aberto' AND c.ativa = 1 AND l.vencimento IS NOT NULL AND l.vencimento >= c.data_inicial
     ${o.semEntradasAbertas ? "AND s.tipo = 'saida'" : ''} ${o.contaId ? 'AND c.id = ?' : ''} ${o.soDisponivel ? DISPONIVEL : ''}
     GROUP BY l.vencimento ORDER BY l.vencimento`,
    o.contaId ? [o.contaId] : [],
  );
  return somaAntes(s, dataExclusiva);
}

/** Saldo no começo do dia `data` (realizado até hoje; previsto depois de hoje). */
export function saldoInicioDoDia(data: string, o: OpcoesSaldo = {}): number {
  const hoje = todayISO();
  const base = baseContas(data, o);
  if (data <= hoje) return base + pagosAntes(data, o);
  return base + pagosAntes(data, o) + abertosAntes(data, o);
}

/** Saldo no fim do dia `data` (realizado antes de hoje; de hoje em diante, previsto). */
export function saldoFimDoDia(data: string, o: OpcoesSaldo = {}): number {
  const hoje = todayISO();
  const proximo = addDays(data, 1);
  const base = baseContas(data, o) + pagosAntes(proximo, o);
  if (data < hoje) return base;
  return base + abertosAntes(proximo, o);
}

/** Saldo real de hoje (só o que já foi pago ou recebido). */
export function saldoHoje(contaId?: number): number {
  const amanha = addDays(todayISO(), 1);
  return baseContas(todayISO(), { contaId }) + pagosAntes(amanha, { contaId });
}

/** O que está nas contas do dia a dia hoje (sem poupança e investimentos): a mesma base do "livre para gastar". */
export function saldoDisponivelHoje(): number {
  const amanha = addDays(todayISO(), 1);
  return baseContas(todayISO(), { soDisponivel: true }) + pagosAntes(amanha, { soDisponivel: true });
}

export interface ResumoMes {
  ym: string;
  fase: 'passado' | 'atual' | 'futuro';
  inicio: number;
  entrou: number;
  saiu: number;
  vaiEntrar: number;
  vaiSair: number;
  atrasoAnterior: { entradas: number; saidas: number; qtd: number };
  emAbertoNoMes: { entradas: number; saidas: number; qtd: number }; // passado: o que ficou sem pagar
  ajustes: number;
  /** Data em que uma conta começou dentro do mês (saldo inicial informado no meio do mês). */
  inicioConta: string | null;
  fim: number;
  saldoHoje: number | null;
  porCompetencia: { entradasPrevisto: number; entradasPago: number; saidasPrevisto: number; saidasPago: number };
}

function somaPorTipo(sql: string, params: (string | number)[]): { entrada: number; saida: number; qtd: number } {
  const rows = store.all<{ tipo: Tipo; total: number; qtd: number }>(sql, params);
  const out = { entrada: 0, saida: 0, qtd: 0 };
  for (const r of rows) {
    out[r.tipo] = Number(r.total) || 0;
    out.qtd += Number(r.qtd) || 0;
  }
  return out;
}

export function faseDoMes(ym: string): 'passado' | 'atual' | 'futuro' {
  const atual = currentYm();
  return ym < atual ? 'passado' : ym > atual ? 'futuro' : 'atual';
}

export function resumoMes(ym: string): ResumoMes {
  const ini = firstDay(ym);
  const fimDia = lastDay(ym);
  const fase = faseDoMes(ym);
  const inicio = saldoInicioDoDia(ini);
  const fim = saldoFimDoDia(fimDia);
  const inicioConta = store.value('SELECT MIN(data_inicial) FROM contas WHERE ativa = 1 AND data_inicial > ? AND data_inicial <= ?', [ini, fimDia]);

  const pagos = somaPorTipo(
    `SELECT s.tipo AS tipo, SUM(l.valor_pago) AS total, count(*) AS qtd
     FROM lancamentos l JOIN secoes s ON s.id = l.secao_id JOIN contas c ON c.id = l.conta_id
     WHERE l.status = 'pago' AND c.ativa = 1 AND l.data_pagamento >= ? AND l.data_pagamento <= ? AND l.data_pagamento >= c.data_inicial
     GROUP BY s.tipo`,
    [ini, fimDia],
  );

  let vai = { entrada: 0, saida: 0, qtd: 0 };
  let atraso = { entrada: 0, saida: 0, qtd: 0 };
  let emAberto = { entrada: 0, saida: 0, qtd: 0 };
  const abertoSql = (cond: string) => `SELECT s.tipo AS tipo, SUM(l.valor_previsto) AS total, count(*) AS qtd
     FROM lancamentos l JOIN secoes s ON s.id = l.secao_id JOIN contas c ON c.id = l.conta_id
     WHERE l.status = 'aberto' AND c.ativa = 1 AND l.vencimento >= c.data_inicial AND ${cond}
     GROUP BY s.tipo`;
  if (fase === 'futuro') {
    vai = somaPorTipo(abertoSql('l.vencimento >= ? AND l.vencimento <= ?'), [ini, fimDia]);
  } else if (fase === 'atual') {
    vai = somaPorTipo(abertoSql('l.vencimento <= ?'), [fimDia]);
    atraso = somaPorTipo(abertoSql('l.vencimento < ?'), [ini]);
  } else {
    emAberto = somaPorTipo(abertoSql('l.vencimento >= ? AND l.vencimento <= ?'), [ini, fimDia]);
  }

  const comp = store.all<{ tipo: Tipo; previsto: number; pago: number }>(
    `SELECT s.tipo AS tipo, SUM(l.valor_previsto) AS previsto, SUM(COALESCE(l.valor_pago, 0)) AS pago
     FROM lancamentos l JOIN secoes s ON s.id = l.secao_id
     WHERE l.competencia = ? AND l.status <> 'cancelado' GROUP BY s.tipo`,
    [ym],
  );
  const pc = { entradasPrevisto: 0, entradasPago: 0, saidasPrevisto: 0, saidasPago: 0 };
  for (const r of comp) {
    if (r.tipo === 'entrada') {
      pc.entradasPrevisto = Number(r.previsto) || 0;
      pc.entradasPago = Number(r.pago) || 0;
    } else {
      pc.saidasPrevisto = Number(r.previsto) || 0;
      pc.saidasPago = Number(r.pago) || 0;
    }
  }

  const fluxo = pagos.entrada - pagos.saida + vai.entrada - vai.saida;
  return {
    ym,
    fase,
    inicio,
    entrou: pagos.entrada,
    saiu: pagos.saida,
    vaiEntrar: vai.entrada,
    vaiSair: vai.saida,
    atrasoAnterior: { entradas: atraso.entrada, saidas: atraso.saida, qtd: atraso.qtd },
    emAbertoNoMes: { entradas: emAberto.entrada, saidas: emAberto.saida, qtd: emAberto.qtd },
    ajustes: fim - inicio - fluxo,
    inicioConta: inicioConta ? String(inicioConta) : null,
    fim,
    saldoHoje: fase === 'atual' ? saldoHoje() : null,
    porCompetencia: pc,
  };
}

export interface PontoDia {
  data: string;
  dia: number;
  saldo: number;
  previsto: boolean;
}

export function serieDiaria(ym: string, o: OpcoesSaldo = {}): PontoDia[] {
  const hoje = todayISO();
  const n = daysInMonth(ym);
  const out: PontoDia[] = [];
  for (let d = 1; d <= n; d++) {
    const data = `${ym}-${String(d).padStart(2, '0')}`;
    out.push({ data, dia: d, saldo: saldoFimDoDia(data, o), previsto: data >= hoje });
  }
  return out;
}

export interface Livre {
  aplicavel: boolean;
  livre: number;
  porDia: number;
  dias: number;
  minimo: { data: string; saldo: number } | null;
  margem: number;
  conservador: boolean;
  fimDoMes: number;
  /** Contas que ficam de fora (poupança e investimentos). */
  contasFora: string[];
}

/** Quanto dá para gastar até o fim do mês sem que o saldo previsto fique abaixo da margem. */
export function livreParaGastar(ym: string): Livre {
  const hoje = todayISO();
  const margem = Number(store.meta('margem', '0')) || 0;
  const conservador = store.meta('conservador', '0') === '1';
  const fimDia = lastDay(ym);
  const fase = faseDoMes(ym);
  if (fase === 'passado') {
    return { aplicavel: false, livre: 0, porDia: 0, dias: 0, minimo: null, margem, conservador, fimDoMes: 0, contasFora: [] };
  }
  const inicio = fase === 'atual' ? hoje : firstDay(ym);
  const o: OpcoesSaldo = { semEntradasAbertas: conservador, soDisponivel: true };
  let min: { data: string; saldo: number } | null = null;
  let dias = 0;
  for (let d = inicio; d <= fimDia; d = addDays(d, 1)) {
    const s = saldoFimDoDia(d, o);
    dias++;
    if (!min || s < min.saldo) min = { data: d, saldo: s };
  }
  const livre = (min ? min.saldo : 0) - margem;
  return {
    aplicavel: true,
    livre,
    porDia: livre > 0 && dias > 0 ? Math.floor(livre / dias) : 0,
    dias,
    minimo: min,
    margem,
    conservador,
    fimDoMes: saldoFimDoDia(fimDia, o),
    contasFora: store.all<{ nome: string }>("SELECT nome FROM contas WHERE ativa = 1 AND tipo IN ('poupanca','investimento') ORDER BY ordem").map((c) => c.nome),
  };
}

/** Ainda não há o que dizer sobre o mês: nada foi lançado, ou tudo é zero ("Sem folga" só assustaria). */
export function semDados(l: Livre): boolean {
  return Number(store.value('SELECT count(*) FROM lancamentos')) === 0 || (l.livre === 0 && !l.minimo?.saldo && saldoHoje() === 0);
}

/** Para que é o valor que falta quando não há folga: "Faltam R$ 50,00 para o saldo não ficar negativo". */
export function paraQueFalta(l: Livre): string {
  return l.margem > 0 ? `para manter a margem de ${fmtBRL(l.margem)}` : 'para o saldo não ficar negativo';
}

export interface ItemExtrato {
  id: number;
  data: string;
  descricao: string;
  parcela: string;
  secao: string;
  secaoCor: string;
  categoria: string | null;
  categoriaIcone: string | null;
  tipo: Tipo;
  valor: number; // com sinal
  situacao: 'pago' | 'previsto' | 'atrasado' | 'saldo-inicial';
  vencimentoOriginal: string;
  saldo: number;
}

/** Lista do mês como um extrato de banco, com o saldo depois de cada linha. */
export function extratoDoMes(ym: string): ItemExtrato[] {
  const hoje = todayISO();
  const ini = firstDay(ym);
  const fimDia = lastDay(ym);
  const fase = faseDoMes(ym);
  const pagos = lancView(
    `l.status = 'pago' AND l.data_pagamento >= ? AND l.data_pagamento <= ?
     AND EXISTS (SELECT 1 FROM contas c WHERE c.id = l.conta_id AND c.ativa = 1 AND l.data_pagamento >= c.data_inicial)`,
    [ini, fimDia],
  );
  let abertos: readonly LancamentoView[] = [];
  if (fase === 'futuro') {
    abertos = lancView(
      `l.status = 'aberto' AND l.vencimento >= ? AND l.vencimento <= ?
       AND EXISTS (SELECT 1 FROM contas c WHERE c.id = l.conta_id AND c.ativa = 1 AND l.vencimento >= c.data_inicial)`,
      [ini, fimDia],
    );
  } else if (fase === 'atual') {
    abertos = lancView(
      `l.status = 'aberto' AND l.vencimento <= ?
       AND EXISTS (SELECT 1 FROM contas c WHERE c.id = l.conta_id AND c.ativa = 1 AND l.vencimento >= c.data_inicial)`,
      [fimDia],
    );
  }
  type Bruto = Omit<ItemExtrato, 'saldo'> & { ordem: number };
  const parc = (l: LancamentoView) => (l.parcelas ? `${l.parcela}/${l.parcelas}` : '');
  const brutos: Bruto[] = [
    ...pagos.map((l) => ({
      id: l.id, data: l.data_pagamento!, descricao: l.descricao, parcela: parc(l), secao: l.secao_nome, secaoCor: l.secao_cor,
      categoria: l.categoria_nome, categoriaIcone: l.categoria_icone, tipo: l.tipo,
      valor: (l.tipo === 'entrada' ? 1 : -1) * (l.valor_pago ?? 0), situacao: 'pago' as const, vencimentoOriginal: l.vencimento, ordem: 0,
    })),
    ...abertos.map((l) => {
      const atrasado = l.vencimento < hoje;
      return {
        id: l.id, data: atrasado ? hoje : l.vencimento, descricao: l.descricao, parcela: parc(l), secao: l.secao_nome,
        secaoCor: l.secao_cor, categoria: l.categoria_nome, categoriaIcone: l.categoria_icone, tipo: l.tipo,
        valor: (l.tipo === 'entrada' ? 1 : -1) * l.valor_previsto,
        situacao: (atrasado ? 'atrasado' : 'previsto') as 'atrasado' | 'previsto', vencimentoOriginal: l.vencimento,
        ordem: l.tipo === 'entrada' ? 1 : 2,
      };
    }),
  ];
  const contasNoMes = store.all<{ id: number; nome: string; saldo_inicial: number; data_inicial: string }>(
    'SELECT id, nome, saldo_inicial, data_inicial FROM contas WHERE ativa = 1 AND data_inicial > ? AND data_inicial <= ?',
    [ini, fimDia],
  );
  for (const c of contasNoMes) {
    brutos.push({
      id: -c.id, data: c.data_inicial, descricao: `Saldo inicial — ${c.nome}`, parcela: '', secao: '', secaoCor: '', categoria: null,
      categoriaIcone: null, tipo: 'entrada', valor: c.saldo_inicial, situacao: 'saldo-inicial', vencimentoOriginal: c.data_inicial, ordem: -1,
    });
  }
  brutos.sort((a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : a.ordem - b.ordem || a.id - b.id));
  let saldo = saldoInicioDoDia(ini);
  return brutos.map(({ ordem, ...b }) => {
    saldo += b.valor;
    return { ...b, saldo };
  });
}

export interface GastoCategoria {
  id: number | null;
  nome: string;
  cor: string;
  icone: string;
  comprometido: number; // pago + em aberto no mês (por competência)
  pago: number;
  limite: number | null;
}

/** Gastos do mês por categoria (o que foi pago + o que ainda vence no mês).
 *  As faturas de cartão são abertas nas compras, cada uma na sua categoria. */
export function gastosPorCategoria(ym: string): GastoCategoria[] {
  const rows = store.all<{ id: number | null; nome: string | null; cor: string | null; icone: string | null; comprometido: number; pago: number; limite: number | null }>(
    `SELECT c.id AS id, c.nome AS nome, c.cor AS cor, c.icone AS icone, c.limite_mensal AS limite,
            SUM(x.comprometido) AS comprometido, SUM(x.pago) AS pago
     FROM (
       SELECT l.categoria_id AS cat,
              CASE WHEN l.status = 'pago' THEN l.valor_pago ELSE l.valor_previsto END AS comprometido,
              CASE WHEN l.status = 'pago' THEN l.valor_pago ELSE 0 END AS pago
       FROM lancamentos l JOIN secoes s ON s.id = l.secao_id
       WHERE l.competencia = ? AND l.status <> 'cancelado' AND s.tipo = 'saida' AND l.cartao_id IS NULL AND l.meta_id IS NULL
       UNION ALL
       SELECT co.categoria_id AS cat, i.valor AS comprometido, CASE WHEN f.status = 'pago' THEN i.valor ELSE 0 END AS pago
       FROM itens_fatura i JOIN compras co ON co.id = i.compra_id
       LEFT JOIN lancamentos f ON f.cartao_id = i.cartao_id AND f.competencia = i.competencia
       WHERE i.competencia = ?
     ) x LEFT JOIN categorias c ON c.id = x.cat
     GROUP BY c.id ORDER BY comprometido DESC`,
    [ym, ym],
  );
  const out: GastoCategoria[] = rows.map((r) => ({
    id: r.id, nome: r.nome ?? 'Sem categoria', cor: r.cor ?? '#94a3b8', icone: r.icone ?? '', comprometido: Number(r.comprometido) || 0,
    pago: Number(r.pago) || 0, limite: r.limite,
  }));
  // Categorias com limite e sem gasto também aparecem (gasto zero).
  const comLimite = store.all<Categoria>("SELECT * FROM categorias WHERE ativa = 1 AND tipo = 'saida' AND limite_mensal IS NOT NULL");
  for (const c of comLimite) {
    if (!out.some((o) => o.id === c.id)) out.push({ id: c.id, nome: c.nome, cor: c.cor, icone: c.icone, comprometido: 0, pago: 0, limite: c.limite_mensal });
  }
  return out;
}

export interface LinhaAno {
  ym: string;
  resumo: ResumoMes;
}

export function resumoAno(ano: number): LinhaAno[] {
  const out: LinhaAno[] = [];
  for (let m = 1; m <= 12; m++) {
    const ym = `${ano}-${String(m).padStart(2, '0')}`;
    out.push({ ym, resumo: resumoMes(ym) });
  }
  return out;
}

/** Saldo previsto no fim de cada um dos próximos `n` meses (a partir do atual). */
export function projecaoMeses(n = 12): { ym: string; saldo: number }[] {
  const out: { ym: string; saldo: number }[] = [];
  let ym = currentYm();
  for (let i = 0; i < n; i++) {
    out.push({ ym, saldo: saldoFimDoDia(lastDay(ym)) });
    ym = addMonths(ym, 1);
  }
  return out;
}

export function proximosVencimentos(dias = 7): readonly LancamentoView[] {
  const hoje = todayISO();
  return lancView("l.status = 'aberto' AND l.vencimento <= ?", [addDays(hoje, dias)], 'l.vencimento, s.tipo, l.id');
}

/** Totais por seção e por mês, para a visão do ano. */
export function totaisPorSecaoNoAno(ano: number): readonly { secao_id: number; competencia: string; total: number }[] {
  return store.all(
    `SELECT l.secao_id AS secao_id, l.competencia AS competencia,
            SUM(CASE WHEN l.status = 'pago' THEN l.valor_pago ELSE l.valor_previsto END) AS total
     FROM lancamentos l WHERE l.status <> 'cancelado' AND l.competencia >= ? AND l.competencia <= ?
     GROUP BY l.secao_id, l.competencia`,
    [`${ano}-01`, `${ano}-12`],
  );
}

export function totaisPorCategoriaNoAno(ano: number): readonly { categoria_id: number | null; competencia: string; tipo: Tipo; total: number }[] {
  const ini = `${ano}-01`;
  const fim = `${ano}-12`;
  return store.all(
    `SELECT cat AS categoria_id, competencia, tipo, SUM(v) AS total FROM (
       SELECT l.categoria_id AS cat, l.competencia AS competencia, s.tipo AS tipo,
              CASE WHEN l.status = 'pago' THEN l.valor_pago ELSE l.valor_previsto END AS v
       FROM lancamentos l JOIN secoes s ON s.id = l.secao_id
       WHERE l.status <> 'cancelado' AND l.competencia >= ? AND l.competencia <= ? AND l.cartao_id IS NULL
       UNION ALL
       SELECT co.categoria_id, i.competencia, 'saida', i.valor
       FROM itens_fatura i JOIN compras co ON co.id = i.compra_id WHERE i.competencia >= ? AND i.competencia <= ?
     ) GROUP BY cat, competencia, tipo`,
    [ini, fim, ini, fim],
  );
}

// ---------- projeção rápida (dia a dia, de hoje em diante) ----------

/** Saldo previsto no fim de cada dia, de hoje até `dias` dias à frente (uma consulta só). */
export function projecaoDiaria(dias: number, o: OpcoesSaldo = {}): PontoDia[] {
  const hoje = todayISO();
  const fim = addDays(hoje, dias);
  let saldo = saldoFimDoDia(hoje, o);
  const filtro = `${o.semEntradasAbertas ? "AND s.tipo = 'saida'" : ''} ${o.contaId ? 'AND c.id = ?' : ''} ${o.soDisponivel ? DISPONIVEL : ''}`;
  const p = (a: (string | number)[]) => (o.contaId ? [...a, o.contaId] : a);
  const mov = new Map(
    store
      .all<{ d: string; v: number }>(
        `SELECT l.vencimento AS d, SUM(${SINAL} * l.valor_previsto) AS v
         FROM lancamentos l JOIN secoes s ON s.id = l.secao_id JOIN contas c ON c.id = l.conta_id
         WHERE l.status = 'aberto' AND c.ativa = 1 AND l.vencimento > ? AND l.vencimento <= ? AND l.vencimento >= c.data_inicial ${filtro}
         GROUP BY l.vencimento`,
        p([hoje, fim]),
      )
      .map((r) => [r.d, Number(r.v) || 0]),
  );
  const novas = new Map(
    store
      .all<{ d: string; v: number }>(
        `SELECT c.data_inicial AS d, SUM(c.saldo_inicial) AS v FROM contas c WHERE c.ativa = 1 AND c.data_inicial > ? AND c.data_inicial <= ?
         ${o.contaId ? 'AND c.id = ?' : ''} ${o.soDisponivel ? DISPONIVEL : ''} GROUP BY c.data_inicial`,
        p([hoje, fim]),
      )
      .map((r) => [r.d, Number(r.v) || 0]),
  );
  const out: PontoDia[] = [{ data: hoje, dia: Number(hoje.slice(8)), saldo, previsto: true }];
  for (let d = addDays(hoje, 1); d <= fim; d = addDays(d, 1)) {
    saldo += (mov.get(d) ?? 0) + (novas.get(d) ?? 0);
    out.push({ data: d, dia: Number(d.slice(8)), saldo, previsto: true });
  }
  return out;
}
