// Metas e reserva de emergência. Guardar dinheiro para uma meta é uma saída da
// conta do dia a dia (entra no mês como "Guardar dinheiro"); resgatar é uma
// entrada. Assim o "quanto posso gastar" já desconta o que você decidiu guardar.
import { store } from './store';
import type { Meta } from './types';
import { _marcarPago, _materializar, _secaoSistema, contaPadraoId, horizonte, limiteFechado } from './ops';
import { addMonths, currentYm, dateInMonth, monthsBetween, nowStamp, todayISO, ymOf } from '../lib/format';

export function metas(incluirInativas = false): readonly Meta[] {
  return store.all<Meta>(`SELECT * FROM metas ${incluirInativas ? '' : 'WHERE ativa = 1'} ORDER BY reserva DESC, ordem, id`);
}

export function getMeta(id: number): Meta | undefined {
  return store.get<Meta>('SELECT * FROM metas WHERE id = ?', [id]);
}

export interface DadosMeta {
  nome: string;
  icone: string;
  cor: string;
  alvo: number;
  data_alvo: string | null; // AAAA-MM
  guardado_inicial: number;
  /** Quanto guardar todo mês (0 = sem plano automático). */
  mensal: number;
  dia: number;
  reserva: boolean;
}

function _plano(metaId: number, d: DadosMeta) {
  const m = getMeta(metaId)!;
  const secao = _secaoSistema('metas');
  const desc = `Guardar: ${d.nome.trim() || 'Meta'}`;
  const hoje = todayISO();
  if (m.recorrencia_id) {
    // Encerra o plano antigo a partir deste mês (o que já foi guardado fica).
    store.run("DELETE FROM lancamentos WHERE recorrencia_id = ? AND status <> 'pago' AND competencia >= ?", [m.recorrencia_id, currentYm()]);
    store.run('UPDATE recorrencias SET fim = ?, ativa = 0 WHERE id = ?', [addMonths(currentYm(), -1), m.recorrencia_id]);
    store.run('UPDATE metas SET recorrencia_id = NULL WHERE id = ?', [metaId]);
  }
  if (!(d.mensal > 0)) return;
  // Começa neste mês se o dia ainda não passou; senão, no próximo.
  const inicio = dateInMonth(currentYm(), d.dia) >= hoje ? currentYm() : addMonths(currentYm(), 1);
  const recId = store.insert(
    `INSERT INTO recorrencias (descricao, secao_id, categoria_id, conta_id, valor, dia, inicio, fim, parcelas, observacao, ativa, criado_em, meta_id)
     VALUES (?, ?, NULL, ?, ?, ?, ?, ?, NULL, '', 1, ?, ?)`,
    [desc, secao, contaPadraoId(), d.mensal, d.dia, inicio, d.data_alvo, nowStamp(), metaId],
  );
  store.run('UPDATE metas SET recorrencia_id = ? WHERE id = ?', [recId, metaId]);
  _materializar(horizonte(), recId);
}

export function criarMeta(d: DadosMeta): number {
  return store.mutate(() => {
    const ordem = Number(store.value('SELECT COALESCE(MAX(ordem), -1) + 1 FROM metas'));
    const id = store.insert(
      `INSERT INTO metas (nome, icone, cor, alvo, data_alvo, guardado_inicial, reserva, ordem, criado_em) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [d.nome.trim() || 'Meta', d.icone || '🎯', d.cor, d.alvo, d.data_alvo, d.guardado_inicial, d.reserva ? 1 : 0, ordem, nowStamp()],
    );
    _plano(id, d);
    return id;
  });
}

export function editarMeta(id: number, d: DadosMeta, mudouPlano: boolean) {
  store.mutate(() => {
    store.run('UPDATE metas SET nome = ?, icone = ?, cor = ?, alvo = ?, data_alvo = ?, guardado_inicial = ?, reserva = ? WHERE id = ?', [
      d.nome.trim() || 'Meta', d.icone || '🎯', d.cor, d.alvo, d.data_alvo, d.guardado_inicial, d.reserva ? 1 : 0, id,
    ]);
    if (mudouPlano) _plano(id, d);
  });
}

export function excluirMeta(id: number) {
  store.mutate(() => {
    const m = getMeta(id);
    if (!m) return;
    if (m.recorrencia_id) {
      store.run("DELETE FROM lancamentos WHERE recorrencia_id = ? AND status <> 'pago' AND competencia > ?", [m.recorrencia_id, limiteFechado()]);
      store.run('UPDATE lancamentos SET recorrencia_id = NULL WHERE recorrencia_id = ?', [m.recorrencia_id]);
      store.run('DELETE FROM recorrencias WHERE id = ?', [m.recorrencia_id]);
    }
    store.run("DELETE FROM lancamentos WHERE meta_id = ? AND status <> 'pago' AND competencia > ?", [id, limiteFechado()]);
    store.run('UPDATE lancamentos SET meta_id = NULL WHERE meta_id = ?', [id]);
    store.run('DELETE FROM metas WHERE id = ?', [id]);
  });
}

/** Guardar agora (saída) ou resgatar (entrada) um valor da meta. */
export function movimentarMeta(id: number, valor: number, data: string, tipo: 'guardar' | 'resgatar') {
  store.mutate(() => {
    const m = getMeta(id);
    if (!m || !(valor > 0)) return;
    let secao: number;
    if (tipo === 'guardar') secao = _secaoSistema('metas');
    else {
      const v = store.value("SELECT id FROM secoes WHERE tipo = 'entrada' AND ativa = 1 ORDER BY ordem, id LIMIT 1");
      secao = v !== undefined ? Number(v) : store.insert("INSERT INTO secoes (nome, tipo, cor, ordem) VALUES ('Entradas', 'entrada', '#16a34a', 0)");
    }
    const agora = nowStamp();
    const id2 = store.insert(
      `INSERT INTO lancamentos (descricao, secao_id, categoria_id, conta_id, competencia, vencimento, valor_previsto, status, observacao, criado_em,
         atualizado_em, meta_id) VALUES (?, ?, NULL, ?, ?, ?, ?, 'aberto', '', ?, ?, ?)`,
      [`${tipo === 'guardar' ? 'Guardar' : 'Resgate'}: ${m.nome}`, secao, contaPadraoId(), ymOf(data), data, valor, agora, agora, id],
    );
    _marcarPago(id2, true, valor, data);
  });
}

export interface ProgressoMeta {
  m: Meta;
  guardado: number;
  falta: number;
  pct: number;
  /** Valor mensal do plano automático (se houver). */
  mensal: number;
  dia: number;
  /** Quanto precisaria guardar por mês para chegar na data. */
  sugestaoMensal: number | null;
  mesesAteAlvo: number | null;
  /** Mês em que chega lá no ritmo do plano atual. */
  previsaoConclusao: string | null;
  noPrazo: boolean | null;
}

export function progressoMeta(m: Meta): ProgressoMeta {
  const movs = store.get<{ guardou: number; resgatou: number }>(
    `SELECT COALESCE(SUM(CASE WHEN s.tipo = 'saida' THEN l.valor_pago ELSE 0 END), 0) AS guardou,
            COALESCE(SUM(CASE WHEN s.tipo = 'entrada' THEN l.valor_pago ELSE 0 END), 0) AS resgatou
     FROM lancamentos l JOIN secoes s ON s.id = l.secao_id WHERE l.meta_id = ? AND l.status = 'pago'`,
    [m.id],
  );
  const guardado = m.guardado_inicial + (Number(movs?.guardou) || 0) - (Number(movs?.resgatou) || 0);
  const falta = Math.max(0, m.alvo - guardado);
  const rec = m.recorrencia_id ? store.get<{ valor: number; dia: number }>('SELECT valor, dia FROM recorrencias WHERE id = ?', [m.recorrencia_id]) : undefined;
  const mensal = rec?.valor ?? 0;
  const atual = currentYm();
  const mesesAteAlvo = m.data_alvo ? Math.max(1, monthsBetween(atual, m.data_alvo) + 1) : null;
  const sugestaoMensal = mesesAteAlvo && falta > 0 ? Math.ceil(falta / mesesAteAlvo) : null;
  const previsaoConclusao = falta <= 0 ? atual : mensal > 0 ? addMonths(atual, Math.ceil(falta / mensal) - 1) : null;
  return {
    m,
    guardado,
    falta,
    pct: m.alvo > 0 ? Math.min(1, Math.max(0, guardado / m.alvo)) : 0,
    mensal,
    dia: rec?.dia ?? 10,
    sugestaoMensal,
    mesesAteAlvo,
    previsaoConclusao,
    noPrazo: m.data_alvo && previsaoConclusao ? previsaoConclusao <= m.data_alvo : null,
  };
}

/** Quanto custa um mês "normal" (média das saídas dos últimos meses, sem o que foi guardado). */
export function custoMensalMedio(): number {
  const atual = currentYm();
  const inicio = (store.meta('data_inicio') || '').slice(0, 7) || atual;
  let meses: string[] = [];
  for (let k = 3; k >= 1; k--) {
    const ym = addMonths(atual, -k);
    if (ym >= inicio) meses.push(ym);
  }
  if (!meses.length) meses = [atual, addMonths(atual, 1), addMonths(atual, 2)].filter((ym) => ym >= inicio);
  if (!meses.length) meses = [inicio];
  const v = store.value(
    `SELECT COALESCE(SUM(CASE WHEN l.status = 'pago' THEN l.valor_pago ELSE l.valor_previsto END), 0)
     FROM lancamentos l JOIN secoes s ON s.id = l.secao_id
     WHERE s.tipo = 'saida' AND l.status <> 'cancelado' AND l.meta_id IS NULL
       AND l.competencia IN (${meses.map(() => '?').join(',')})`,
    meses,
  );
  return Math.round((Number(v) || 0) / meses.length);
}

/** Dinheiro guardado em contas de poupança e investimento (saldo de hoje). */
export function saldoGuardadoEmContas(): number {
  const hoje = todayISO();
  const contas = store.all<{ id: number }>("SELECT id FROM contas WHERE ativa = 1 AND tipo IN ('poupanca','investimento')");
  let total = 0;
  for (const c of contas) {
    const base = Number(store.value('SELECT saldo_inicial FROM contas WHERE id = ? AND data_inicial <= ?', [c.id, hoje])) || 0;
    const mov = Number(
      store.value(
        `SELECT COALESCE(SUM(CASE s.tipo WHEN 'entrada' THEN 1 ELSE -1 END * l.valor_pago), 0) FROM lancamentos l JOIN secoes s ON s.id = l.secao_id
         JOIN contas c ON c.id = l.conta_id WHERE l.status = 'pago' AND l.conta_id = ? AND l.data_pagamento <= ? AND l.data_pagamento >= c.data_inicial`,
        [c.id, hoje],
      ),
    ) || 0;
    total += base + mov;
  }
  return total;
}
