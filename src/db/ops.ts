// Operações que alteram a planilha. Cada função exportada é uma única
// alteração (com ponto de desfazer); as funções com "_" rodam dentro dela.
import { store } from './store';
import type { Conta, Lancamento, LancamentoView, Recorrencia, Secao, Tipo } from './types';
import { addMonths, currentYm, dateInMonth, dayOf, nowStamp, todayISO, ymOf } from '../lib/format';

export const HORIZONTE_MESES = 24;

// ---------- anos encerrados ----------

/** Último ano encerrado (somente leitura), ou null. */
export function anoFechado(): number | null {
  const v = store.value("SELECT valor FROM meta WHERE chave = 'ano_fechado'");
  return v ? Number(v) : null;
}

/** Último mês travado (AAAA-12 do ano encerrado), ou '' se nenhum. */
export function limiteFechado(): string {
  const a = anoFechado();
  return a ? `${a}-12` : '';
}

export function mesFechado(ym: string): boolean {
  const l = limiteFechado();
  return !!l && ym <= l;
}

export function horizonte(): string {
  return addMonths(currentYm(), HORIZONTE_MESES);
}

const LANC_VIEW_SQL = `
SELECT l.*, s.tipo AS tipo, s.nome AS secao_nome, s.cor AS secao_cor,
       c.nome AS categoria_nome, c.cor AS categoria_cor, c.icone AS categoria_icone,
       ct.nome AS conta_nome
FROM lancamentos l
JOIN secoes s ON s.id = l.secao_id
LEFT JOIN categorias c ON c.id = l.categoria_id
LEFT JOIN contas ct ON ct.id = l.conta_id`;

export function lancView(where: string, params: (string | number | null)[] = [], order = 'l.vencimento, l.id'): readonly LancamentoView[] {
  return store.all<LancamentoView>(`${LANC_VIEW_SQL} WHERE ${where} ORDER BY ${order}`, params);
}

export function getLanc(id: number): LancamentoView | undefined {
  return lancView('l.id = ?', [id])[0];
}

export function getRec(id: number): Recorrencia | undefined {
  return store.get<Recorrencia>('SELECT * FROM recorrencias WHERE id = ?', [id]);
}

export function secoes(incluirInativas = false): readonly Secao[] {
  return store.all<Secao>(`SELECT * FROM secoes ${incluirInativas ? '' : 'WHERE ativa = 1'} ORDER BY ordem, id`);
}

/** Seção criada pelo app (Cartões de crédito, Financiamentos, Metas). Cria se ainda não existir. */
const SECOES_SISTEMA: Record<string, { nome: string; cor: string }> = {
  cartoes: { nome: 'Cartões de crédito', cor: '#be185d' },
  financiamentos: { nome: 'Financiamentos e empréstimos', cor: '#0891b2' },
  metas: { nome: 'Guardar dinheiro (metas)', cor: '#16a34a' },
};

export function _secaoSistema(sistema: 'cartoes' | 'financiamentos' | 'metas'): number {
  const v = store.value('SELECT id FROM secoes WHERE sistema = ? ORDER BY id LIMIT 1', [sistema]);
  if (v !== undefined) {
    store.run('UPDATE secoes SET ativa = 1 WHERE id = ?', [Number(v)]);
    return Number(v);
  }
  const d = SECOES_SISTEMA[sistema];
  const ordem = Number(store.value('SELECT COALESCE(MAX(ordem), -1) + 1 FROM secoes'));
  return store.insert('INSERT INTO secoes (nome, tipo, cor, ordem, sistema) VALUES (?, ?, ?, ?, ?)', [d.nome, 'saida', d.cor, ordem, sistema]);
}

/** Categoria cujo nome bate com um dos nomes dados (para sugerir automaticamente). */
export function categoriaPorNome(nomes: string[], tipo: Tipo = 'saida'): number | null {
  for (const n of nomes) {
    const v = store.value('SELECT id FROM categorias WHERE ativa = 1 AND tipo = ? AND lower(nome) = lower(?) LIMIT 1', [tipo, n]);
    if (v !== undefined) return Number(v);
  }
  return null;
}

export function contas(incluirInativas = false): readonly Conta[] {
  return store.all<Conta>(`SELECT * FROM contas ${incluirInativas ? '' : 'WHERE ativa = 1'} ORDER BY ordem, id`);
}

export function contaPadraoId(): number | null {
  const v = store.value('SELECT id FROM contas WHERE ativa = 1 ORDER BY ordem, id LIMIT 1');
  return v === undefined ? null : Number(v);
}

export function tipoDaSecao(secaoId: number): Tipo {
  return (store.value('SELECT tipo FROM secoes WHERE id = ?', [secaoId]) as Tipo) ?? 'saida';
}

/** Data de pagamento padrão: o vencimento, se já passou; senão, hoje. */
export function dataPagamentoPadrao(vencimento: string): string {
  const hoje = todayISO();
  return vencimento <= hoje ? vencimento : hoje;
}

// ---------- recorrências ----------

/** Cria os lançamentos das contas fixas e parcelas até o mês `ate`. */
export function _materializar(ate: string = horizonte(), recId?: number): number {
  const recs = store.all<Recorrencia>(
    `SELECT * FROM recorrencias WHERE ativa = 1 ${recId ? 'AND id = ?' : ''}`,
    recId ? [recId] : [],
  );
  const agora = nowStamp();
  const contaPadrao = contaPadraoId();
  let criados = 0;
  for (const r of recs) {
    let ultimo = r.parcelas ? addMonths(r.inicio, r.parcelas - 1) : ate;
    if (r.fim && r.fim < ultimo) ultimo = r.fim;
    if (!r.parcelas && ultimo > ate) ultimo = ate;
    const existentes = new Set(
      store.all<{ competencia: string }>('SELECT competencia FROM lancamentos WHERE recorrencia_id = ?', [r.id]).map((x) => x.competencia),
    );
    let ym = r.inicio;
    let n = 1;
    const travado = limiteFechado();
    while (ym <= ultimo) {
      if (!existentes.has(ym) && !(travado && ym <= travado)) {
        store.run(
          `INSERT INTO lancamentos (descricao, secao_id, categoria_id, conta_id, competencia, vencimento, valor_previsto,
             status, recorrencia_id, parcela, parcelas, observacao, criado_em, atualizado_em, meta_id)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'aberto', ?, ?, ?, ?, ?, ?, ?)`,
          [r.descricao, r.secao_id, r.categoria_id, r.conta_id ?? contaPadrao, ym, dateInMonth(ym, r.dia), r.valor,
            r.id, r.parcelas ? n : null, r.parcelas, r.observacao, agora, agora, r.meta_id ?? null],
        );
        criados++;
      }
      ym = addMonths(ym, 1);
      n++;
    }
  }
  return criados;
}

/** Ao abrir o arquivo: garante as contas fixas até o horizonte, sem ponto de desfazer. */
export function materializarAoAbrir(): number {
  const pendentes = store.value('SELECT count(*) FROM recorrencias WHERE ativa = 1');
  if (!Number(pendentes)) return 0;
  const db = store.db!;
  db.exec('BEGIN');
  try {
    const n = _materializar();
    db.exec('COMMIT');
    return n;
  } catch (e) {
    db.exec('ROLLBACK');
    store.revisao++;
    console.warn('Contas fixas não atualizadas ao abrir:', e);
    return 0;
  }
}

export function garantirMes(ym: string) {
  if (ym <= horizonte()) return;
  const falta = store.value(
    `SELECT count(*) FROM recorrencias r WHERE ativa = 1 AND (fim IS NULL OR fim >= ?) AND inicio <= ?
       AND NOT EXISTS (SELECT 1 FROM lancamentos l WHERE l.recorrencia_id = r.id AND l.competencia = ?)
       AND (parcelas IS NULL)`,
    [ym, ym, ym],
  );
  if (Number(falta)) store.mutate(() => _materializar(ym), { undoable: false });
}

export type Repeticao = 'nao' | 'mensal' | 'parcelado';

export interface NovoLancamento {
  descricao: string;
  secao_id: number;
  categoria_id: number | null;
  conta_id: number | null;
  valor: number; // centavos (valor de cada parcela, no parcelado)
  vencimento: string; // AAAA-MM-DD
  repetir: Repeticao;
  parcelas?: number;
  fim?: string | null; // AAAA-MM, só para "mensal"
  observacao?: string;
  pago?: boolean;
}

export function criarLancamento(n: NovoLancamento): number {
  return store.mutate(() => _criarLancamento(n));
}

export function _criarLancamento(n: NovoLancamento): number {
  const conta = n.conta_id ?? contaPadraoId();
  const agora = nowStamp();
  const desc = n.descricao.trim() || 'Sem descrição';
  if (n.repetir === 'nao') {
    const id = store.insert(
      `INSERT INTO lancamentos (descricao, secao_id, categoria_id, conta_id, competencia, vencimento, valor_previsto,
         status, observacao, criado_em, atualizado_em) VALUES (?, ?, ?, ?, ?, ?, ?, 'aberto', ?, ?, ?)`,
      [desc, n.secao_id, n.categoria_id, conta, ymOf(n.vencimento), n.vencimento, n.valor, n.observacao ?? '', agora, agora],
    );
    if (n.pago) _marcarPago(id, true);
    return id;
  }
  const parcelas = n.repetir === 'parcelado' ? Math.max(2, Math.min(480, Math.round(n.parcelas || 2))) : null;
  const recId = store.insert(
    `INSERT INTO recorrencias (descricao, secao_id, categoria_id, conta_id, valor, dia, inicio, fim, parcelas, observacao, ativa, criado_em)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`,
    [desc, n.secao_id, n.categoria_id, conta, n.valor, dayOf(n.vencimento), ymOf(n.vencimento),
      n.repetir === 'mensal' ? n.fim ?? null : null, parcelas, n.observacao ?? '', agora],
  );
  _materializar(horizonte(), recId);
  const primeiro = store.value('SELECT id FROM lancamentos WHERE recorrencia_id = ? ORDER BY competencia LIMIT 1', [recId]);
  if (n.pago && primeiro !== undefined) _marcarPago(Number(primeiro), true);
  return primeiro !== undefined ? Number(primeiro) : 0;
}

export interface EdicaoLancamento {
  descricao?: string;
  secao_id?: number;
  categoria_id?: number | null;
  conta_id?: number | null;
  valor_previsto?: number;
  vencimento?: string;
  observacao?: string;
}

export type Escopo = 'este' | 'proximos';

export function editarLancamento(id: number, ch: EdicaoLancamento, escopo: Escopo = 'este') {
  store.mutate(() => _editarLancamento(id, ch, escopo));
}

function _editarLancamento(id: number, ch: EdicaoLancamento, escopo: Escopo) {
  const l = store.get<Lancamento>('SELECT * FROM lancamentos WHERE id = ?', [id]);
  if (!l) return;
  const agora = nowStamp();
  const sets: string[] = [];
  const vals: (string | number | null)[] = [];
  const add = (col: string, v: string | number | null) => {
    sets.push(`${col} = ?`);
    vals.push(v);
  };
  if (ch.descricao !== undefined) add('descricao', ch.descricao.trim() || 'Sem descrição');
  if (ch.secao_id !== undefined) add('secao_id', ch.secao_id);
  if (ch.categoria_id !== undefined) add('categoria_id', ch.categoria_id);
  if (ch.conta_id !== undefined) add('conta_id', ch.conta_id);
  if (ch.valor_previsto !== undefined) add('valor_previsto', ch.valor_previsto);
  if (ch.observacao !== undefined) add('observacao', ch.observacao);
  if (ch.vencimento !== undefined) {
    add('vencimento', ch.vencimento);
    // Lançamento avulso acompanha a data; o de conta fixa continua no mês dele.
    if (!l.recorrencia_id) add('competencia', ymOf(ch.vencimento));
  }
  if (!sets.length) return;
  add('atualizado_em', agora);

  if (escopo === 'este' || !l.recorrencia_id) {
    store.run(`UPDATE lancamentos SET ${sets.join(', ')} WHERE id = ?`, [...vals, id]);
    return;
  }

  // "Este e os próximos": muda a conta fixa e os meses ainda em aberto a partir deste.
  const r = getRec(l.recorrencia_id);
  if (!r) return;
  const rSets: string[] = [];
  const rVals: (string | number | null)[] = [];
  const radd = (col: string, v: string | number | null) => {
    rSets.push(`${col} = ?`);
    rVals.push(v);
  };
  if (ch.descricao !== undefined) radd('descricao', ch.descricao.trim() || 'Sem descrição');
  if (ch.secao_id !== undefined) radd('secao_id', ch.secao_id);
  if (ch.categoria_id !== undefined) radd('categoria_id', ch.categoria_id);
  if (ch.conta_id !== undefined) radd('conta_id', ch.conta_id);
  if (ch.valor_previsto !== undefined) radd('valor', ch.valor_previsto);
  if (ch.observacao !== undefined) radd('observacao', ch.observacao);
  const novoDia = ch.vencimento !== undefined ? dayOf(ch.vencimento) : null;
  if (novoDia !== null) radd('dia', novoDia);
  if (rSets.length) store.run(`UPDATE recorrencias SET ${rSets.join(', ')} WHERE id = ?`, [...rVals, r.id]);

  // O próprio lançamento recebe tudo (inclusive a data exata escolhida).
  store.run(`UPDATE lancamentos SET ${sets.join(', ')} WHERE id = ?`, [...vals, id]);

  const futuros = store.all<Lancamento>(
    "SELECT * FROM lancamentos WHERE recorrencia_id = ? AND competencia > ? AND status = 'aberto'",
    [r.id, l.competencia],
  );
  for (const f of futuros) {
    const fs: string[] = [];
    const fv: (string | number | null)[] = [];
    const fadd = (col: string, v: string | number | null) => {
      fs.push(`${col} = ?`);
      fv.push(v);
    };
    if (ch.descricao !== undefined) fadd('descricao', ch.descricao.trim() || 'Sem descrição');
    if (ch.secao_id !== undefined) fadd('secao_id', ch.secao_id);
    if (ch.categoria_id !== undefined) fadd('categoria_id', ch.categoria_id);
    if (ch.conta_id !== undefined) fadd('conta_id', ch.conta_id);
    if (ch.valor_previsto !== undefined) fadd('valor_previsto', ch.valor_previsto);
    if (ch.observacao !== undefined) fadd('observacao', ch.observacao);
    if (novoDia !== null) fadd('vencimento', dateInMonth(f.competencia, novoDia));
    fadd('atualizado_em', agora);
    store.run(`UPDATE lancamentos SET ${fs.join(', ')} WHERE id = ?`, [...fv, f.id]);
  }
}

export function marcarPago(id: number, pago: boolean, valor?: number, data?: string) {
  store.mutate(() => _marcarPago(id, pago, valor, data));
}

export function _marcarPago(id: number, pago: boolean, valor?: number, data?: string) {
  const l = store.get<Lancamento>('SELECT * FROM lancamentos WHERE id = ?', [id]);
  if (!l) return;
  const agora = nowStamp();
  if (pago) {
    const hoje = todayISO();
    let dt = data ?? dataPagamentoPadrao(l.vencimento);
    if (dt > hoje) dt = hoje;
    // Conta de um ano encerrado paga agora: o pagamento fica com a data de hoje.
    const travado = limiteFechado();
    if (travado && dt <= `${travado}-31`) dt = hoje;
    store.run(
      "UPDATE lancamentos SET status = 'pago', valor_pago = ?, data_pagamento = ?, atualizado_em = ? WHERE id = ?",
      [valor ?? l.valor_previsto, dt, agora, id],
    );
  } else {
    store.run(
      "UPDATE lancamentos SET status = 'aberto', valor_pago = NULL, data_pagamento = NULL, atualizado_em = ? WHERE id = ?",
      [agora, id],
    );
  }
}

export function reativar(id: number) {
  store.mutate(() =>
    store.run("UPDATE lancamentos SET status = 'aberto', valor_pago = NULL, data_pagamento = NULL, atualizado_em = ? WHERE id = ?", [nowStamp(), id]),
  );
}

export type EscopoExclusao = 'este' | 'proximos' | 'tudo';

export function excluirLancamento(id: number, escopo: EscopoExclusao = 'este') {
  store.mutate(() => {
    const l = store.get<Lancamento>('SELECT * FROM lancamentos WHERE id = ?', [id]);
    if (!l) return;
    if (!l.recorrencia_id) {
      store.run('DELETE FROM lancamentos WHERE id = ?', [id]);
      return;
    }
    if (escopo === 'este') {
      // Fica guardado como "cancelado" para a conta fixa não recriá-lo.
      store.run(
        "UPDATE lancamentos SET status = 'cancelado', valor_pago = NULL, data_pagamento = NULL, atualizado_em = ? WHERE id = ?",
        [nowStamp(), id],
      );
      return;
    }
    if (escopo === 'proximos') {
      _encerrarRecorrencia(l.recorrencia_id, addMonths(l.competencia, -1));
      return;
    }
    _excluirRecorrencia(l.recorrencia_id);
  });
}

export function duplicarLancamento(id: number): number {
  return store.mutate(() => {
    const l = store.get<Lancamento>('SELECT * FROM lancamentos WHERE id = ?', [id]);
    if (!l) return 0;
    const agora = nowStamp();
    return store.insert(
      `INSERT INTO lancamentos (descricao, secao_id, categoria_id, conta_id, competencia, vencimento, valor_previsto,
         status, observacao, criado_em, atualizado_em) VALUES (?, ?, ?, ?, ?, ?, ?, 'aberto', ?, ?, ?)`,
      [l.descricao, l.secao_id, l.categoria_id, l.conta_id, ymOf(l.vencimento), l.vencimento, l.valor_previsto, l.observacao, agora, agora],
    );
  });
}

function _encerrarRecorrencia(recId: number, ultimoYm: string) {
  const r = getRec(recId);
  if (!r) return;
  if (ultimoYm < r.inicio) {
    _excluirRecorrencia(recId);
    return;
  }
  store.run('UPDATE recorrencias SET fim = ? WHERE id = ?', [ultimoYm, recId]);
  store.run("DELETE FROM lancamentos WHERE recorrencia_id = ? AND competencia > ? AND status <> 'pago'", [recId, ultimoYm]);
}

function _excluirRecorrencia(recId: number) {
  store.run("DELETE FROM lancamentos WHERE recorrencia_id = ? AND status <> 'pago' AND competencia > ?", [recId, limiteFechado()]);
  store.run('UPDATE lancamentos SET recorrencia_id = NULL WHERE recorrencia_id = ?', [recId]);
  store.run('DELETE FROM recorrencias WHERE id = ?', [recId]);
}

export function encerrarRecorrencia(recId: number, ultimoYm: string) {
  store.mutate(() => _encerrarRecorrencia(recId, ultimoYm));
}

export function excluirRecorrencia(recId: number) {
  store.mutate(() => _excluirRecorrencia(recId));
}

export interface EdicaoRecorrencia {
  descricao: string;
  secao_id: number;
  categoria_id: number | null;
  conta_id: number | null;
  valor: number;
  dia: number;
  fim: string | null;
  parcelas: number | null;
  observacao: string;
}

/** Muda uma conta fixa a partir de um mês (os meses já pagos não mudam). */
export function editarRecorrencia(recId: number, ch: EdicaoRecorrencia, aPartirDe: string) {
  const travado = limiteFechado();
  if (travado && aPartirDe <= travado) aPartirDe = addMonths(travado, 1);
  store.mutate(() => {
    const r = getRec(recId);
    if (!r) return;
    const agora = nowStamp();
    store.run(
      `UPDATE recorrencias SET descricao = ?, secao_id = ?, categoria_id = ?, conta_id = ?, valor = ?, dia = ?, fim = ?, parcelas = ?, observacao = ? WHERE id = ?`,
      [ch.descricao.trim() || 'Sem descrição', ch.secao_id, ch.categoria_id, ch.conta_id, ch.valor, ch.dia,
        r.parcelas ? r.fim : ch.fim, r.parcelas ? ch.parcelas : null, ch.observacao, recId],
    );
    const abertos = store.all<Lancamento>(
      "SELECT * FROM lancamentos WHERE recorrencia_id = ? AND competencia >= ? AND status = 'aberto'",
      [recId, aPartirDe],
    );
    for (const f of abertos) {
      store.run(
        `UPDATE lancamentos SET descricao = ?, secao_id = ?, categoria_id = ?, conta_id = ?, valor_previsto = ?, vencimento = ?,
           observacao = ?, atualizado_em = ? WHERE id = ?`,
        [ch.descricao.trim() || 'Sem descrição', ch.secao_id, ch.categoria_id, ch.conta_id, ch.valor, dateInMonth(f.competencia, ch.dia),
          ch.observacao, agora, f.id],
      );
    }
    // Fim ou número de parcelas mudou: remove o que passou do limite e cria o que faltar.
    const atualizado = getRec(recId)!;
    let ultimo: string | null = null;
    if (atualizado.parcelas) ultimo = addMonths(atualizado.inicio, atualizado.parcelas - 1);
    else if (atualizado.fim) ultimo = atualizado.fim;
    if (ultimo) store.run("DELETE FROM lancamentos WHERE recorrencia_id = ? AND competencia > ? AND status <> 'pago'", [recId, ultimo]);
    if (atualizado.parcelas) {
      store.run('UPDATE lancamentos SET parcelas = ? WHERE recorrencia_id = ?', [atualizado.parcelas, recId]);
    }
    _materializar(horizonte(), recId);
  });
}

// ---------- seções, categorias e contas ----------

export function salvarSecao(s: { id?: number; nome: string; tipo: Tipo; cor: string }) {
  store.mutate(() => {
    if (s.id) store.run('UPDATE secoes SET nome = ?, tipo = ?, cor = ? WHERE id = ?', [s.nome.trim() || 'Seção', s.tipo, s.cor, s.id]);
    else {
      const ordem = Number(store.value('SELECT COALESCE(MAX(ordem), -1) + 1 FROM secoes'));
      store.run('INSERT INTO secoes (nome, tipo, cor, ordem) VALUES (?, ?, ?, ?)', [s.nome.trim() || 'Seção', s.tipo, s.cor, ordem]);
    }
  });
}

export function moverSecao(id: number, direcao: -1 | 1) {
  store.mutate(() => {
    const lista = secoes();
    const i = lista.findIndex((s) => s.id === id);
    const j = i + direcao;
    if (i < 0 || j < 0 || j >= lista.length) return;
    const reordenada = [...lista];
    [reordenada[i], reordenada[j]] = [reordenada[j], reordenada[i]];
    reordenada.forEach((s, k) => store.run('UPDATE secoes SET ordem = ? WHERE id = ?', [k, s.id]));
  });
}

export function usoDaSecao(id: number): number {
  return Number(store.value("SELECT count(*) FROM lancamentos WHERE secao_id = ? AND status <> 'cancelado'", [id])) +
    Number(store.value('SELECT count(*) FROM recorrencias WHERE secao_id = ?', [id]));
}

/** Remove a seção; se tiver lançamentos, eles vão para `destinoId`. */
export function excluirSecao(id: number, destinoId: number | null) {
  store.mutate(() => {
    if (destinoId) {
      store.run('UPDATE lancamentos SET secao_id = ? WHERE secao_id = ?', [destinoId, id]);
      store.run('UPDATE recorrencias SET secao_id = ? WHERE secao_id = ?', [destinoId, id]);
    }
    store.run('DELETE FROM secoes WHERE id = ?', [id]);
  });
}

export function salvarCategoria(c: { id?: number; nome: string; tipo: Tipo; cor: string; icone: string; limite_mensal: number | null }) {
  store.mutate(() => {
    if (c.id) {
      store.run('UPDATE categorias SET nome = ?, tipo = ?, cor = ?, icone = ?, limite_mensal = ? WHERE id = ?', [
        c.nome.trim() || 'Categoria', c.tipo, c.cor, c.icone, c.limite_mensal, c.id,
      ]);
    } else {
      const ordem = Number(store.value('SELECT COALESCE(MAX(ordem), -1) + 1 FROM categorias'));
      store.run('INSERT INTO categorias (nome, tipo, cor, icone, limite_mensal, ordem) VALUES (?, ?, ?, ?, ?, ?)', [
        c.nome.trim() || 'Categoria', c.tipo, c.cor, c.icone, c.limite_mensal, ordem,
      ]);
    }
  });
}

export function excluirCategoria(id: number) {
  store.mutate(() => {
    store.run('UPDATE lancamentos SET categoria_id = NULL WHERE categoria_id = ?', [id]);
    store.run('UPDATE recorrencias SET categoria_id = NULL WHERE categoria_id = ?', [id]);
    store.run('DELETE FROM categorias WHERE id = ?', [id]);
  });
}

export function salvarConta(c: { id?: number; nome: string; tipo: string; saldo_inicial: number; data_inicial: string; cor: string }) {
  store.mutate(() => {
    if (c.id) {
      store.run('UPDATE contas SET nome = ?, tipo = ?, saldo_inicial = ?, data_inicial = ?, cor = ? WHERE id = ?', [
        c.nome.trim() || 'Conta', c.tipo, c.saldo_inicial, c.data_inicial, c.cor, c.id,
      ]);
    } else {
      const ordem = Number(store.value('SELECT COALESCE(MAX(ordem), -1) + 1 FROM contas'));
      store.run('INSERT INTO contas (nome, tipo, saldo_inicial, data_inicial, cor, ordem) VALUES (?, ?, ?, ?, ?, ?)', [
        c.nome.trim() || 'Conta', c.tipo, c.saldo_inicial, c.data_inicial, c.cor, ordem,
      ]);
    }
  });
}

export function usoDaConta(id: number): number {
  return Number(store.value('SELECT count(*) FROM lancamentos WHERE conta_id = ?', [id]));
}

export function arquivarConta(id: number, ativa: boolean) {
  store.mutate(() => store.run('UPDATE contas SET ativa = ? WHERE id = ?', [ativa ? 1 : 0, id]));
}

export function excluirConta(id: number, destinoId: number | null) {
  store.mutate(() => {
    if (destinoId) {
      store.run('UPDATE lancamentos SET conta_id = ? WHERE conta_id = ?', [destinoId, id]);
      store.run('UPDATE recorrencias SET conta_id = ? WHERE conta_id = ?', [destinoId, id]);
    }
    store.run('DELETE FROM contas WHERE id = ?', [id]);
  });
}

/** Lança um ajuste para que o saldo calculado da conta fique igual ao do banco. */
export function ajustarSaldo(contaId: number, diferenca: number) {
  if (!diferenca) return;
  store.mutate(() => {
    const tipo: Tipo = diferenca > 0 ? 'entrada' : 'saida';
    const secao = store.value('SELECT id FROM secoes WHERE tipo = ? AND ativa = 1 ORDER BY ordem, id LIMIT 1', [tipo]);
    let secaoId = secao === undefined ? null : Number(secao);
    if (!secaoId) {
      const ordem = Number(store.value('SELECT COALESCE(MAX(ordem), -1) + 1 FROM secoes'));
      secaoId = store.insert('INSERT INTO secoes (nome, tipo, cor, ordem) VALUES (?, ?, ?, ?)', [
        tipo === 'entrada' ? 'Entradas' : 'Gastos extras', tipo, tipo === 'entrada' ? '#16a34a' : '#ea580c', ordem,
      ]);
    }
    const hoje = todayISO();
    const id = _criarLancamento({
      descricao: 'Ajuste de saldo', secao_id: secaoId, categoria_id: null, conta_id: contaId,
      valor: Math.abs(diferenca), vencimento: hoje, repetir: 'nao', observacao: 'Ajuste para igualar ao saldo do banco',
    });
    _marcarPago(id, true, Math.abs(diferenca), hoje);
  });
}

export function setPreferencias(valores: Record<string, string>) {
  store.mutate(() => {
    for (const [k, v] of Object.entries(valores)) store.setMeta(k, v);
  });
}

/** Salva o formulário completo de um lançamento (dados + pagamento) numa única alteração. */
export function salvarEdicaoCompleta(
  id: number,
  ch: EdicaoLancamento,
  escopo: Escopo,
  pagamento: { pago: boolean; valor?: number; data?: string } | null,
) {
  store.mutate(() => {
    _editarLancamento(id, ch, escopo);
    if (pagamento) {
      const l = store.get<Lancamento>('SELECT * FROM lancamentos WHERE id = ?', [id]);
      if (!l) return;
      if (pagamento.pago) _marcarPago(id, true, pagamento.valor, pagamento.data);
      else if (l.status === 'pago') _marcarPago(id, false);
    }
  });
}

/** Marca vários lançamentos como pagos de uma vez (cada um na data padrão). */
export function marcarVariosPagos(ids: number[]) {
  store.mutate(() => ids.forEach((id) => _marcarPago(id, true)));
}
