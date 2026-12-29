// Anos e memórias: quando um ano termina ele é encerrado e vira somente leitura
// (as travas ficam no próprio banco). Também guarda as anotações do mês e do ano.
import { store } from './store';
import { anoFechado, lancView } from './ops';
import { currentYm, nowStamp, todayISO } from '../lib/format';
import type { LancamentoView } from './types';

export type EstadoAno = 'encerrado' | 'em-andamento' | 'pronto-para-encerrar' | 'futuro';

/** Anos que a planilha cobre: do início até o ano atual (e anos futuros com lançamentos, se houver). */
export function anosDaPlanilha(): number[] {
  const inicio = Number((store.meta('data_inicio') || todayISO()).slice(0, 4));
  const atual = Number(currentYm().slice(0, 4));
  const out: number[] = [];
  for (let a = Math.min(inicio, atual); a <= atual; a++) out.push(a);
  return out.reverse();
}

export function estadoDoAno(ano: number): EstadoAno {
  const fechado = anoFechado();
  if (fechado && ano <= fechado) return 'encerrado';
  const atual = Number(currentYm().slice(0, 4));
  if (ano < atual) return 'pronto-para-encerrar';
  if (ano === atual) return 'em-andamento';
  return 'futuro';
}

export function encerradoEm(ano: number): string | null {
  return store.value('SELECT valor FROM meta WHERE chave = ?', [`fechado_em:${ano}`]) ?? null;
}

/** O próximo ano que precisa ser encerrado (anos encerram em ordem). */
export function proximoAEncerrar(): number | null {
  const atual = Number(currentYm().slice(0, 4));
  const inicio = Number((store.meta('data_inicio') || todayISO()).slice(0, 4));
  const fechado = anoFechado();
  const proximo = fechado ? fechado + 1 : inicio;
  return proximo < atual ? proximo : null;
}

export function pendentesDoAno(ano: number): readonly LancamentoView[] {
  return lancView("l.status = 'aberto' AND l.competencia >= ? AND l.competencia <= ?", [`${ano}-01`, `${ano}-12`], 'l.vencimento');
}

export type AcaoPendentes = 'manter' | 'pagar' | 'cancelar';

/** Encerra o ano (e os anteriores). Antes, resolve o que ficou em aberto e guarda a anotação do ano. */
export function _fecharAno(ano: number, pendentes: AcaoPendentes, anotacao?: string) {
  const ini = `${ano}-01`;
  const fim = `${ano}-12`;
  if (pendentes === 'pagar') {
    store.run(
      `UPDATE lancamentos SET status = 'pago', valor_pago = valor_previsto, data_pagamento = vencimento, atualizado_em = ?
       WHERE status = 'aberto' AND competencia >= ? AND competencia <= ?`,
      [nowStamp(), ini, fim],
    );
  } else if (pendentes === 'cancelar') {
    store.run(
      "UPDATE lancamentos SET status = 'cancelado', atualizado_em = ? WHERE status = 'aberto' AND competencia >= ? AND competencia <= ?",
      [nowStamp(), ini, fim],
    );
  }
  if (anotacao !== undefined) _salvarNota(String(ano), anotacao);
  store.setMeta('ano_fechado', String(ano));
  store.setMeta(`fechado_em:${ano}`, todayISO());
}

export function fecharAno(ano: number, pendentes: AcaoPendentes, anotacao?: string) {
  store.mutate(() => _fecharAno(ano, pendentes, anotacao));
}

/** Reabre o último ano encerrado, para corrigir um erro. */
export function reabrirAno(ano: number) {
  store.mutate(() => {
    if (anoFechado() !== ano) return;
    store.setMeta('ano_fechado', String(ano - 1));
    store.run('DELETE FROM meta WHERE chave = ?', [`fechado_em:${ano}`]);
    store.setMeta(`reaberto_em:${ano}`, todayISO());
  });
}

/**
 * Ao abrir: anos que terminaram há mais de um mês (passou de 31 de janeiro) são encerrados sozinhos,
 * deixando em aberto o que não foi pago. Devolve os anos encerrados agora.
 */
export function encerrarAutomaticamente(): number[] {
  if (store.file.isExample) return [];
  const hoje = todayISO();
  const encerrados: number[] = [];
  for (let i = 0; i < 50; i++) {
    const ano = proximoAEncerrar();
    if (ano === null || hoje <= `${ano + 1}-01-31`) break;
    // Planilha criada depois do prazo (ex.: começando no ano passado para registrar o histórico): encerra só quando a pessoa pedir.
    const criado = store.meta('criado_em', '').slice(0, 10);
    if (criado && criado > `${ano + 1}-01-31`) break;
    store.mutate(() => _fecharAno(ano, 'manter'), { undoable: false });
    encerrados.push(ano);
  }
  return encerrados;
}

// ---------- anotações ----------

export function nota(ref: string): string {
  return String(store.value('SELECT texto FROM notas WHERE ref = ?', [ref]) ?? '');
}

export function notasDoAno(ano: number): readonly { ref: string; texto: string }[] {
  return store.all<{ ref: string; texto: string }>("SELECT ref, texto FROM notas WHERE (ref = ? OR ref LIKE ?) AND trim(texto) <> '' ORDER BY ref", [
    String(ano), `${ano}-%`,
  ]);
}

function _salvarNota(ref: string, texto: string) {
  if (texto.trim()) store.run('INSERT OR REPLACE INTO notas (ref, texto, atualizado_em) VALUES (?, ?, ?)', [ref, texto.trim(), nowStamp()]);
  else store.run('DELETE FROM notas WHERE ref = ?', [ref]);
}

export function salvarNota(ref: string, texto: string) {
  if (nota(ref) === texto.trim()) return;
  store.mutate(() => _salvarNota(ref, texto));
}
