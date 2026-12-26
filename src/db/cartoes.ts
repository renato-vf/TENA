// Cartões de crédito: cada compra (à vista, parcelada ou assinatura) vira itens
// nas faturas certas, e cada fatura vira um lançamento automático no mês do
// vencimento. Assim a fatura entra sozinha no mês, no extrato, no ano e no saldo.
import { store } from './store';
import type { Cartao, Compra, ItemFatura, Lancamento, LancamentoView } from './types';
import { _marcarPago, _secaoSistema, categoriaPorNome, contaPadraoId, horizonte, lancView, limiteFechado } from './ops';
import { addMonths, dateInMonth, dayOf, daysInMonth, nowStamp, todayISO, ymOf } from '../lib/format';

export const MAX_PARCELAS_CARTAO = 48;

export function cartoes(incluirInativos = false): Cartao[] {
  return store.all<Cartao>(`SELECT * FROM cartoes ${incluirInativos ? '' : 'WHERE ativa = 1'} ORDER BY ordem, id`);
}

export function getCartao(id: number): Cartao | undefined {
  return store.get<Cartao>('SELECT * FROM cartoes WHERE id = ?', [id]);
}

export function getCompra(id: number): Compra | undefined {
  return store.get<Compra>('SELECT * FROM compras WHERE id = ?', [id]);
}

type Datas = Pick<Cartao, 'fechamento' | 'vencimento'>;

/** Mês (AAAA-MM) do vencimento da fatura em que cai uma compra feita em `data`. */
export function faturaDaCompra(c: Datas, data: string): string {
  const ym = ymOf(data);
  const fecha = Math.min(c.fechamento, daysInMonth(ym));
  const mesFechamento = dayOf(data) >= fecha ? addMonths(ym, 1) : ym;
  return c.vencimento > c.fechamento ? mesFechamento : addMonths(mesFechamento, 1);
}

/** Data em que fecha a fatura que vence no mês `ym`. */
export function fechamentoDaFatura(c: Datas, ym: string): string {
  return dateInMonth(c.vencimento > c.fechamento ? ym : addMonths(ym, -1), c.fechamento);
}

export function vencimentoDaFatura(c: Datas, ym: string): string {
  return dateInMonth(ym, c.vencimento);
}

/** A fatura que ainda recebe compras hoje. */
export function faturaAtual(c: Datas): string {
  return faturaDaCompra(c, todayISO());
}

/** Divide um total em parcelas inteiras de centavos (a diferença fica na 1ª). */
export function dividir(total: number, n: number): number[] {
  const base = Math.floor(total / n);
  const resto = total - base * n;
  return Array.from({ length: n }, (_, i) => base + (i === 0 ? resto : 0));
}

// ---------- itens e faturas ----------

function _gerarItens(cartaoId: number, ate: string) {
  store.run('DELETE FROM itens_fatura WHERE cartao_id = ?', [cartaoId]);
  const compras = store.all<Compra>('SELECT * FROM compras WHERE cartao_id = ?', [cartaoId]);
  for (const co of compras) {
    if (co.mensal) {
      const ultimo = co.fim && co.fim < ate ? co.fim : ate;
      for (let ym = co.primeira_fatura; ym <= ultimo; ym = addMonths(ym, 1)) {
        store.run('INSERT INTO itens_fatura (compra_id, cartao_id, competencia, parcela, parcelas, valor) VALUES (?, ?, ?, NULL, NULL, ?)', [
          co.id, cartaoId, ym, co.valor,
        ]);
      }
      continue;
    }
    const partes = dividir(co.valor, Math.max(1, co.parcelas));
    partes.forEach((v, i) =>
      store.run('INSERT INTO itens_fatura (compra_id, cartao_id, competencia, parcela, parcelas, valor) VALUES (?, ?, ?, ?, ?, ?)', [
        co.id, cartaoId, addMonths(co.primeira_fatura, i), co.parcelas > 1 ? i + 1 : null, co.parcelas > 1 ? co.parcelas : null, v,
      ]),
    );
  }
}

/** Recalcula os itens e os lançamentos das faturas (de um cartão ou de todos). */
export function _sincronizarFaturas(cartaoId?: number, ateMinimo?: string) {
  const lista = cartaoId ? store.all<Cartao>('SELECT * FROM cartoes WHERE id = ?', [cartaoId]) : store.all<Cartao>('SELECT * FROM cartoes');
  if (!lista.length) return;
  const secao = _secaoSistema('cartoes');
  const categoria = categoriaPorNome(['Cartões', 'Cartão de crédito', 'Cartões de crédito', 'Cartão']);
  const agora = nowStamp();
  const hoje = todayISO();
  const inicioPlanilha = store.meta('data_inicio') || '0000-00-00';
  for (const c of lista) {
    const maiorExistente = String(store.value('SELECT MAX(competencia) FROM lancamentos WHERE cartao_id = ?', [c.id]) ?? '');
    let ate = horizonte();
    if (ateMinimo && ateMinimo > ate) ate = ateMinimo;
    if (maiorExistente > ate) ate = maiorExistente;
    _gerarItens(c.id, ate);
    const totais = new Map(
      store
        .all<{ competencia: string; total: number }>('SELECT competencia, SUM(valor) AS total FROM itens_fatura WHERE cartao_id = ? GROUP BY competencia', [c.id])
        .map((r) => [r.competencia, Number(r.total) || 0]),
    );
    const existentes = store.all<Lancamento>('SELECT * FROM lancamentos WHERE cartao_id = ?', [c.id]);
    const porMes = new Map(existentes.map((l) => [l.competencia, l]));
    const conta = c.conta_id ?? contaPadraoId();
    const descricao = `Fatura ${c.nome}`;
    const travado = limiteFechado();
    for (const [ym, total] of totais) {
      if (travado && ym <= travado) continue; // faturas de anos encerrados ficam como estão
      const venc = vencimentoDaFatura(c, ym);
      const l = porMes.get(ym);
      if (!l) {
        const id = store.insert(
          `INSERT INTO lancamentos (descricao, secao_id, categoria_id, conta_id, competencia, vencimento, valor_previsto, status,
             observacao, criado_em, atualizado_em, cartao_id) VALUES (?, ?, ?, ?, ?, ?, ?, 'aberto', '', ?, ?, ?)`,
          [descricao, secao, categoria, conta, ym, venc, total, agora, agora, c.id],
        );
        // Fatura que já venceu antes de hoje e só apareceu agora (compra antiga lançada depois): já foi paga.
        if (venc < hoje) _marcarPago(id, true, total, venc);
        continue;
      }
      if (l.status === 'cancelado') {
        store.run("UPDATE lancamentos SET status = 'aberto', valor_pago = NULL, data_pagamento = NULL WHERE id = ?", [l.id]);
        l.status = 'aberto';
      }
      if (l.status === 'aberto') {
        store.run('UPDATE lancamentos SET descricao = ?, conta_id = ?, valor_previsto = ?, vencimento = ?, atualizado_em = ? WHERE id = ?', [
          descricao, conta, total, venc, agora, l.id,
        ]);
      } else {
        // Fatura paga: guarda o novo total; antes do início da planilha, o pago acompanha.
        // Fatura antiga paga por inteiro no vencimento (registro de histórico): o pago acompanha o total.
        const pagoAcompanha = l.valor_pago === l.valor_previsto && (l.vencimento < inicioPlanilha || (l.vencimento < hoje && l.data_pagamento === l.vencimento));
        store.run(`UPDATE lancamentos SET descricao = ?, valor_previsto = ? ${pagoAcompanha ? ', valor_pago = ?' : ''} WHERE id = ?`, pagoAcompanha
          ? [descricao, total, total, l.id]
          : [descricao, total, l.id]);
      }
    }
    for (const l of existentes) {
      if (totais.has(l.competencia) || (travado && l.competencia <= travado)) continue;
      if (l.status === 'pago') store.run('UPDATE lancamentos SET valor_previsto = 0 WHERE id = ?', [l.id]);
      else store.run('DELETE FROM lancamentos WHERE id = ?', [l.id]);
    }
  }
}

// ---------- consultas ----------

const ITEM_SQL = `
SELECT i.*, co.descricao AS descricao, co.data AS data, co.mensal AS mensal, co.categoria_id AS categoria_id,
       ca.nome AS categoria_nome, ca.cor AS categoria_cor, ca.icone AS categoria_icone
FROM itens_fatura i JOIN compras co ON co.id = i.compra_id LEFT JOIN categorias ca ON ca.id = co.categoria_id`;

export function itensDaFatura(cartaoId: number, ym: string): ItemFatura[] {
  return store.all<ItemFatura>(`${ITEM_SQL} WHERE i.cartao_id = ? AND i.competencia = ? ORDER BY co.data, co.id`, [cartaoId, ym]);
}

export type StatusFatura = 'paga' | 'aberta' | 'fechada' | 'atrasada' | 'futura' | 'vazia';

export interface Fatura {
  cartao: Cartao;
  ym: string;
  total: number;
  itens: ItemFatura[];
  lanc: LancamentoView | undefined;
  status: StatusFatura;
  fechamento: string;
  vencimento: string;
}

export function fatura(cartaoId: number, ym: string): Fatura | undefined {
  const c = getCartao(cartaoId);
  if (!c) return undefined;
  const itens = itensDaFatura(cartaoId, ym);
  const total = itens.reduce((s, i) => s + i.valor, 0);
  const lanc = lancView('l.cartao_id = ? AND l.competencia = ?', [cartaoId, ym])[0];
  const atual = faturaAtual(c);
  const venc = vencimentoDaFatura(c, ym);
  let status: StatusFatura;
  if (lanc?.status === 'pago') status = 'paga';
  else if (!total) status = 'vazia';
  else if (ym === atual) status = 'aberta';
  else if (ym < atual) status = venc < todayISO() ? 'atrasada' : 'fechada';
  else status = 'futura';
  return { cartao: c, ym, total, itens, lanc, status, fechamento: fechamentoDaFatura(c, ym), vencimento: venc };
}

/** Quanto do limite está tomado: parcelas ainda não pagas e assinaturas já cobradas. */
export function limiteUsado(c: Cartao): number {
  const v = store.value(
    `SELECT COALESCE(SUM(i.valor), 0) FROM itens_fatura i JOIN compras co ON co.id = i.compra_id
     LEFT JOIN lancamentos l ON l.cartao_id = i.cartao_id AND l.competencia = i.competencia
     WHERE i.cartao_id = ? AND (l.id IS NULL OR l.status <> 'pago') AND (co.mensal = 0 OR i.competencia <= ?)`,
    [c.id, faturaAtual(c)],
  );
  return Number(v) || 0;
}

export interface ParcelamentoAndamento {
  compra: Compra;
  pagas: number;
  restante: number;
  valorParcela: number;
  ultima: string;
}

/** Compras parceladas que ainda têm parcelas por pagar. */
export function parcelamentosEmAndamento(cartaoId?: number): ParcelamentoAndamento[] {
  const compras = store.all<Compra>(
    `SELECT * FROM compras WHERE mensal = 0 AND parcelas > 1 ${cartaoId ? 'AND cartao_id = ?' : ''} ORDER BY data`,
    cartaoId ? [cartaoId] : [],
  );
  const out: ParcelamentoAndamento[] = [];
  for (const co of compras) {
    const itens = store.all<{ competencia: string; valor: number; status: string | null }>(
      `SELECT i.competencia, i.valor, l.status FROM itens_fatura i
       LEFT JOIN lancamentos l ON l.cartao_id = i.cartao_id AND l.competencia = i.competencia
       WHERE i.compra_id = ? ORDER BY i.competencia`,
      [co.id],
    );
    const pagas = itens.filter((i) => i.status === 'pago').length;
    if (pagas >= itens.length) continue;
    out.push({
      compra: co,
      pagas,
      restante: itens.filter((i) => i.status !== 'pago').reduce((s, i) => s + i.valor, 0),
      valorParcela: itens[itens.length - 1]?.valor ?? 0,
      ultima: addMonths(co.primeira_fatura, co.parcelas - 1),
    });
  }
  return out;
}

export function assinaturas(cartaoId?: number): Compra[] {
  return store.all<Compra>(
    `SELECT * FROM compras WHERE mensal = 1 ${cartaoId ? 'AND cartao_id = ?' : ''} ORDER BY descricao`,
    cartaoId ? [cartaoId] : [],
  );
}

/** Total das faturas de um cartão (ou de todos) nos próximos meses. */
export function proximasFaturas(meses = 12, cartaoId?: number): { ym: string; valor: number }[] {
  const ini = cartaoId ? faturaAtual(getCartao(cartaoId)!) : addMonths(ymOf(todayISO()), 0);
  const fim = addMonths(ini, meses - 1);
  const rows = store.all<{ competencia: string; total: number }>(
    `SELECT competencia, SUM(valor) AS total FROM itens_fatura WHERE competencia >= ? AND competencia <= ? ${cartaoId ? 'AND cartao_id = ?' : ''}
     GROUP BY competencia`,
    cartaoId ? [ini, fim, cartaoId] : [ini, fim],
  );
  const mapa = new Map(rows.map((r) => [r.competencia, Number(r.total) || 0]));
  const out: { ym: string; valor: number }[] = [];
  for (let ym = ini; ym <= fim; ym = addMonths(ym, 1)) out.push({ ym, valor: mapa.get(ym) ?? 0 });
  return out;
}

// ---------- alterações ----------

export interface DadosCartao {
  id?: number;
  nome: string;
  cor: string;
  limite: number | null;
  fechamento: number;
  vencimento: number;
  conta_id: number | null;
}

export function salvarCartao(c: DadosCartao): number {
  return store.mutate(() => _salvarCartao(c));
}

export function _salvarCartao(c: DadosCartao): number {
  const nome = c.nome.trim() || 'Cartão';
  const fech = Math.min(31, Math.max(1, Math.round(c.fechamento)));
  const venc = Math.min(31, Math.max(1, Math.round(c.vencimento)));
  let id = c.id ?? 0;
  if (id) {
    store.run('UPDATE cartoes SET nome = ?, cor = ?, limite = ?, fechamento = ?, vencimento = ?, conta_id = ? WHERE id = ?', [
      nome, c.cor, c.limite, fech, venc, c.conta_id, id,
    ]);
  } else {
    const ordem = Number(store.value('SELECT COALESCE(MAX(ordem), -1) + 1 FROM cartoes'));
    id = store.insert('INSERT INTO cartoes (nome, cor, limite, fechamento, vencimento, conta_id, ordem, criado_em) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [
      nome, c.cor, c.limite, fech, venc, c.conta_id, ordem, nowStamp(),
    ]);
  }
  _sincronizarFaturas(id);
  return id;
}

export function arquivarCartao(id: number, ativa: boolean) {
  store.mutate(() => store.run('UPDATE cartoes SET ativa = ? WHERE id = ?', [ativa ? 1 : 0, id]));
}

/** Remove o cartão: as faturas já pagas ficam como histórico; o resto sai. */
export function excluirCartao(id: number) {
  store.mutate(() => {
    store.run("DELETE FROM lancamentos WHERE cartao_id = ? AND status <> 'pago' AND competencia > ?", [id, limiteFechado()]);
    store.run('UPDATE lancamentos SET cartao_id = NULL WHERE cartao_id = ?', [id]);
    store.run('DELETE FROM itens_fatura WHERE cartao_id = ?', [id]);
    store.run('DELETE FROM compras WHERE cartao_id = ?', [id]);
    store.run('DELETE FROM cartoes WHERE id = ?', [id]);
  });
}

export interface DadosCompra {
  cartao_id: number;
  descricao: string;
  categoria_id: number | null;
  data: string;
  /** Total da compra (ou o valor de cada mês, numa assinatura). */
  valor: number;
  parcelas: number;
  mensal: boolean;
  /** Mês da fatura da 1ª parcela; se vazio, é calculado pela data. */
  primeira_fatura?: string | null;
  fim?: string | null;
  observacao?: string;
}

function normalizar(d: DadosCompra) {
  const c = getCartao(d.cartao_id);
  if (!c) throw new Error('Cartão não encontrado.');
  const parcelas = d.mensal ? 1 : Math.max(1, Math.min(MAX_PARCELAS_CARTAO, Math.round(d.parcelas || 1)));
  return {
    cartao: c,
    descricao: d.descricao.trim() || 'Compra',
    parcelas,
    primeira: d.primeira_fatura || faturaDaCompra(c, d.data),
  };
}

export function _criarCompra(d: DadosCompra): number {
  const n = normalizar(d);
  const id = store.insert(
    `INSERT INTO compras (cartao_id, descricao, categoria_id, data, valor, parcelas, primeira_fatura, mensal, fim, observacao, criado_em)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [d.cartao_id, n.descricao, d.categoria_id, d.data, Math.abs(d.valor), n.parcelas, n.primeira, d.mensal ? 1 : 0, d.mensal ? d.fim ?? null : null,
      d.observacao ?? '', nowStamp()],
  );
  _sincronizarFaturas(d.cartao_id);
  return id;
}

export function criarCompra(d: DadosCompra): number {
  return store.mutate(() => _criarCompra(d));
}

export function editarCompra(id: number, d: DadosCompra) {
  store.mutate(() => {
    const antes = getCompra(id);
    if (!antes) return;
    const n = normalizar(d);
    store.run(
      `UPDATE compras SET cartao_id = ?, descricao = ?, categoria_id = ?, data = ?, valor = ?, parcelas = ?, primeira_fatura = ?, mensal = ?, fim = ?,
         observacao = ? WHERE id = ?`,
      [d.cartao_id, n.descricao, d.categoria_id, d.data, Math.abs(d.valor), n.parcelas, n.primeira, d.mensal ? 1 : 0, d.mensal ? d.fim ?? null : null,
        d.observacao ?? '', id],
    );
    _sincronizarFaturas(d.cartao_id);
    if (antes.cartao_id !== d.cartao_id) _sincronizarFaturas(antes.cartao_id);
  });
}

export function excluirCompra(id: number) {
  store.mutate(() => {
    const co = getCompra(id);
    if (!co) return;
    store.run('DELETE FROM compras WHERE id = ?', [id]);
    _sincronizarFaturas(co.cartao_id);
  });
}

/** Encerra uma assinatura: a última cobrança é na fatura `ultimoYm`. */
export function encerrarAssinatura(id: number, ultimoYm: string) {
  store.mutate(() => {
    const co = getCompra(id);
    if (!co) return;
    if (ultimoYm < co.primeira_fatura) store.run('DELETE FROM compras WHERE id = ?', [id]);
    else store.run('UPDATE compras SET fim = ? WHERE id = ?', [ultimoYm, id]);
    _sincronizarFaturas(co.cartao_id);
  });
}

export function pagarFatura(cartaoId: number, ym: string, pago: boolean, valor?: number, data?: string) {
  store.mutate(() => {
    const l = store.get<Lancamento>('SELECT * FROM lancamentos WHERE cartao_id = ? AND competencia = ?', [cartaoId, ym]);
    if (l) _marcarPago(l.id, pago, valor, data);
  });
}

/** Ao abrir o arquivo (e ao virar o mês): mantém as faturas das assinaturas em dia, sem ponto de desfazer. */
export function sincronizarAoAbrir() {
  if (!Number(store.value('SELECT count(*) FROM cartoes'))) return;
  const db = store.db!;
  db.exec('BEGIN');
  try {
    _sincronizarFaturas();
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    store.revisao++;
    console.warn('Faturas não atualizadas ao abrir:', e);
  }
}

/** Ao navegar para um mês além do horizonte: estende as assinaturas até ele. */
export function garantirFaturas(ym: string) {
  if (ym <= horizonte()) return;
  const falta = store.value(
    'SELECT count(*) FROM compras co WHERE mensal = 1 AND (fim IS NULL OR fim >= ?) AND NOT EXISTS (SELECT 1 FROM itens_fatura i WHERE i.compra_id = co.id AND i.competencia = ?)',
    [ym, ym],
  );
  if (Number(falta)) store.mutate(() => _sincronizarFaturas(undefined, ym), { undoable: false });
}
