// Financiamentos e empréstimos: as parcelas viram lançamentos no mês de cada
// vencimento (e entram no extrato e no ano). A taxa de juros é descoberta
// sozinha a partir do valor financiado, da parcela e do prazo (tabela Price).
import { store } from './store';
import type { Financiamento, LancamentoView, TipoFinanciamento } from './types';
import { _marcarPago, _secaoSistema, categoriaPorNome, contaPadraoId, lancView, limiteFechado } from './ops';
import { addMonths, dateInMonth, dayOf, diffDays, nowStamp, todayISO, ymOf } from '../lib/format';

export const TIPOS_FIN: { id: TipoFinanciamento; nome: string; icone: string }[] = [
  { id: 'veiculo', nome: 'Veículo', icone: '🚗' },
  { id: 'imovel', nome: 'Imóvel', icone: '🏠' },
  { id: 'emprestimo', nome: 'Empréstimo pessoal', icone: '💵' },
  { id: 'consignado', nome: 'Consignado', icone: '🧾' },
  { id: 'consorcio', nome: 'Consórcio', icone: '🤝' },
  { id: 'estudantil', nome: 'Estudantil', icone: '🎓' },
  { id: 'outro', nome: 'Outro', icone: '📄' },
];

export function tipoFin(id: string) {
  return TIPOS_FIN.find((t) => t.id === id) ?? TIPOS_FIN[TIPOS_FIN.length - 1];
}

export function financiamentos(): readonly Financiamento[] {
  return store.all<Financiamento>('SELECT * FROM financiamentos ORDER BY quitado_em IS NOT NULL, criado_em, id');
}

export function getFinanciamento(id: number): Financiamento | undefined {
  return store.get<Financiamento>('SELECT * FROM financiamentos WHERE id = ?', [id]);
}

// ---------- matemática financeira ----------

/** Valor presente de `n` parcelas iguais de `pmt` à taxa mensal `i`. */
export function valorPresente(pmt: number, i: number, n: number): number {
  if (n <= 0) return 0;
  if (i <= 0) return pmt * n;
  return (pmt * (1 - Math.pow(1 + i, -n))) / i;
}

/** Parcela de um financiamento de `pv` em `n` meses à taxa `i` (tabela Price). */
export function parcelaPrice(pv: number, i: number, n: number): number {
  if (n <= 0) return 0;
  if (i <= 0) return pv / n;
  return (pv * i) / (1 - Math.pow(1 + i, -n));
}

/** Taxa mensal que faz `n` parcelas de `pmt` valerem `pv` hoje. Null se não fizer sentido. */
export function taxaImplicita(pv: number, pmt: number, n: number): number | null {
  if (!(pv > 0) || !(pmt > 0) || !(n > 0)) return null;
  if (pmt * n <= pv) return 0;
  let lo = 0;
  let hi = 1;
  for (let k = 0; k < 200; k++) {
    const mid = (lo + hi) / 2;
    if (valorPresente(pmt, mid, n) > pv) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

export function taxaAnual(mensal: number): number {
  return Math.pow(1 + mensal, 12) - 1;
}

// ---------- parcelas ----------

function vencimentoDaParcela(f: Financiamento, numero: number): string {
  // `primeira` é o vencimento da parcela número pagas_antes + 1.
  const k = numero - (f.pagas_antes + 1);
  return dateInMonth(addMonths(ymOf(f.primeira), k), dayOf(f.primeira));
}

/** Cria (ou recria) as parcelas que ainda não foram pagas. */
function _gerarParcelas(f: Financiamento) {
  const secao = _secaoSistema('financiamentos');
  const agora = nowStamp();
  const travado = limiteFechado();
  store.run("DELETE FROM lancamentos WHERE financiamento_id = ? AND status <> 'pago' AND parcela IS NOT NULL AND competencia > ?", [f.id, travado]);
  if (f.quitado_em) return;
  // Parcelas pagas e as de anos encerrados ficam como estão.
  const pagas = new Set(
    store.all<{ parcela: number }>("SELECT parcela FROM lancamentos WHERE financiamento_id = ? AND parcela IS NOT NULL AND (status = 'pago' OR competencia <= ?)", [f.id, travado]).map((r) => r.parcela),
  );
  const conta = f.conta_id ?? contaPadraoId();
  for (let n = f.pagas_antes + 1; n <= f.parcelas - (f.antecipadas || 0); n++) {
    if (pagas.has(n)) continue;
    const venc = vencimentoDaParcela(f, n);
    if (travado && ymOf(venc) <= travado) continue;
    store.run(
      `INSERT INTO lancamentos (descricao, secao_id, categoria_id, conta_id, competencia, vencimento, valor_previsto, status, parcela, parcelas,
         observacao, criado_em, atualizado_em, financiamento_id) VALUES (?, ?, ?, ?, ?, ?, ?, 'aberto', ?, ?, '', ?, ?, ?)`,
      [f.nome, secao, f.categoria_id, conta, ymOf(venc), venc, f.valor_parcela, n, f.parcelas, agora, agora, f.id],
    );
  }
}

export interface DadosFinanciamento {
  nome: string;
  tipo: TipoFinanciamento;
  credor: string;
  /** Quanto falta pagar para quitar hoje, segundo o banco (opcional). */
  saldo_real: number | null;
  valor_parcela: number;
  parcelas: number;
  pagas_antes: number;
  primeira: string;
  conta_id: number | null;
  categoria_id: number | null;
  cor: string;
  observacao: string;
}

export function categoriaSugerida(tipo: TipoFinanciamento): number | null {
  if (tipo === 'veiculo') return categoriaPorNome(['Carro', 'Transporte', 'Veículo']);
  if (tipo === 'imovel') return categoriaPorNome(['Moradia', 'Condomínio e aluguel', 'Casa']);
  if (tipo === 'estudantil') return categoriaPorNome(['Educação', 'Escola e faculdade']);
  return categoriaPorNome(['Empréstimos', 'Dívidas', 'Financiamentos']);
}

export function _criarFinanciamento(d: DadosFinanciamento): number {
  const parcelas = Math.max(1, Math.min(600, Math.round(d.parcelas)));
  const pagas = Math.max(0, Math.min(parcelas - 1, Math.round(d.pagas_antes)));
  const id = store.insert(
    `INSERT INTO financiamentos (nome, tipo, credor, valor_parcela, parcelas, pagas_antes, primeira, conta_id, categoria_id, cor,
       observacao, criado_em) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [d.nome.trim() || 'Financiamento', d.tipo, d.credor.trim(), d.valor_parcela, parcelas, pagas, d.primeira, d.conta_id,
      d.categoria_id, d.cor, d.observacao, nowStamp()],
  );
  _gerarParcelas(getFinanciamento(id)!);
  _definirSaldoReal(id, d.saldo_real);
  return id;
}

export function criarFinanciamento(d: DadosFinanciamento): number {
  return store.mutate(() => _criarFinanciamento(d));
}

export function editarFinanciamento(id: number, d: DadosFinanciamento) {
  store.mutate(() => {
    const parcelas = Math.max(1, Math.min(600, Math.round(d.parcelas)));
    const pagas = Math.max(0, Math.min(parcelas - 1, Math.round(d.pagas_antes)));
    store.run(
      `UPDATE financiamentos SET nome = ?, tipo = ?, credor = ?, valor_parcela = ?, parcelas = ?, pagas_antes = ?, primeira = ?,
         conta_id = ?, categoria_id = ?, cor = ?, observacao = ? WHERE id = ?`,
      [d.nome.trim() || 'Financiamento', d.tipo, d.credor.trim(), d.valor_parcela, parcelas, pagas, d.primeira, d.conta_id,
        d.categoria_id, d.cor, d.observacao, id],
    );
    // Parcelas já pagas guardam o nome novo; as em aberto são recriadas.
    store.run('UPDATE lancamentos SET descricao = ?, parcelas = ? WHERE financiamento_id = ? AND parcela IS NOT NULL AND competencia > ?', [d.nome.trim() || 'Financiamento', parcelas, id, limiteFechado()]);
    _gerarParcelas(getFinanciamento(id)!);
    const atual = getFinanciamento(id)!;
    // Valor real mudou (ou as parcelas mudaram): recalcula com a data de hoje.
    if (d.saldo_real !== atual.saldo_real || (d.saldo_real && atual.saldo_real_em !== todayISO())) _definirSaldoReal(id, d.saldo_real);
  });
}

/** Guarda quanto o banco diz que falta para quitar hoje e deduz a taxa para as simulações. */
function _definirSaldoReal(id: number, valor: number | null) {
  if (!valor || valor <= 0) {
    store.run('UPDATE financiamentos SET saldo_real = NULL, saldo_real_em = NULL, taxa_mensal = NULL WHERE id = ?', [id]);
    return;
  }
  const abertas = lancView("l.financiamento_id = ? AND l.status = 'aberto' AND l.parcela IS NOT NULL", [id], 'l.vencimento');
  const soma = abertas.reduce((s, l) => s + l.valor_previsto, 0);
  let taxa: number | null = null;
  if (abertas.length && valor < soma) {
    let lo = 0;
    let hi = 0.3;
    const pv = (i: number) => abertas.reduce((s, l) => s + descontada(l.valor_previsto, l.vencimento, i), 0);
    for (let k = 0; k < 100; k++) {
      const mid = (lo + hi) / 2;
      if (pv(mid) > valor) lo = mid;
      else hi = mid;
    }
    taxa = (lo + hi) / 2;
  } else if (abertas.length) taxa = 0;
  store.run('UPDATE financiamentos SET saldo_real = ?, saldo_real_em = ?, taxa_mensal = ? WHERE id = ?', [valor, todayISO(), taxa, id]);
}

/** Atualiza só o "quanto falta pagar" (valor real), por exemplo depois de olhar o app do banco. */
export function atualizarSaldoReal(id: number, valor: number | null) {
  store.mutate(() => _definirSaldoReal(id, valor));
}

export function excluirFinanciamento(id: number) {
  store.mutate(() => {
    store.run("DELETE FROM lancamentos WHERE financiamento_id = ? AND status <> 'pago' AND competencia > ?", [id, limiteFechado()]);
    store.run('UPDATE lancamentos SET financiamento_id = NULL WHERE financiamento_id = ?', [id]);
    store.run('DELETE FROM financiamentos WHERE id = ?', [id]);
  });
}

// ---------- resumo e simulações ----------

export interface ResumoFinanciamento {
  f: Financiamento;
  pagas: number;
  restantes: number;
  abertas: readonly LancamentoView[];
  valorRestante: number;
  proxima: LancamentoView | undefined;
  ultima: string | null;
  taxa: number | null;
  saldoDevedor: number;
  jurosTotais: number | null;
  /** Quanto se economiza de juros quitando hoje (estimado). */
  economiaQuitando: number;
  /** De onde vem o "para quitar hoje": valor real de hoje, estimado a partir dele, ou só a soma das parcelas. */
  origemSaldo: 'real' | 'estimado' | 'soma';
  totalPago: number;
  atrasadas: number;
}

/** Valor de hoje de uma parcela que vence em `venc`, descontada à taxa `i`. */
function descontada(valor: number, venc: string, i: number | null): number {
  if (!i) return valor;
  const meses = Math.max(0, diffDays(todayISO(), venc) / 30.4375);
  return valor / Math.pow(1 + i, meses);
}

export function resumoFinanciamento(f: Financiamento): ResumoFinanciamento {
  const abertas = lancView("l.financiamento_id = ? AND l.status = 'aberto' AND l.parcela IS NOT NULL", [f.id], 'l.vencimento');
  const pagasNoApp = Number(store.value("SELECT count(*) FROM lancamentos WHERE financiamento_id = ? AND status = 'pago' AND parcela IS NOT NULL", [f.id]));
  const totalPagoApp = Number(store.value("SELECT COALESCE(SUM(valor_pago), 0) FROM lancamentos WHERE financiamento_id = ? AND status = 'pago'", [f.id]));
  const hoje = todayISO();
  // A taxa só serve para estimar descontos: vem do valor real informado (ou, em arquivos antigos, do valor financiado).
  const taxa = f.taxa_mensal ?? (f.valor_financiado ? taxaImplicita(f.valor_financiado, f.valor_parcela, f.parcelas) : null);
  const valorRestante = abertas.reduce((s, l) => s + l.valor_previsto, 0);
  const saldoReal = f.saldo_real && f.saldo_real_em === hoje ? f.saldo_real : null;
  const saldoDevedor = saldoReal ?? Math.round(abertas.reduce((s, l) => s + descontada(l.valor_previsto, l.vencimento, taxa), 0));
  const origemSaldo: ResumoFinanciamento['origemSaldo'] = saldoReal ? 'real' : f.saldo_real ? 'estimado' : taxa ? 'estimado' : 'soma';
  return {
    f,
    pagas: f.quitado_em ? f.parcelas : f.pagas_antes + pagasNoApp + (f.antecipadas || 0),
    restantes: abertas.length,
    abertas,
    valorRestante,
    proxima: abertas[0],
    ultima: abertas.length ? abertas[abertas.length - 1].competencia : null,
    taxa,
    saldoDevedor,
    jurosTotais: f.valor_financiado ? f.valor_parcela * f.parcelas - f.valor_financiado : null,
    economiaQuitando: Math.max(0, valorRestante - saldoDevedor),
    origemSaldo,
    totalPago: f.pagas_antes * f.valor_parcela + totalPagoApp,
    atrasadas: abertas.filter((l) => l.vencimento < hoje).length,
  };
}

export interface Antecipacao {
  qtd: number;
  parcelas: readonly LancamentoView[];
  valorCheio: number;
  valorComDesconto: number;
  economia: number;
  novaUltima: string | null;
  quita: boolean;
}

/** Adiantar as últimas `qtd` parcelas (de trás para frente, como os bancos fazem). */
export function simularAntecipacao(r: ResumoFinanciamento, qtd: number): Antecipacao {
  const n = Math.max(0, Math.min(r.abertas.length, qtd));
  const parcelas = r.abertas.slice(r.abertas.length - n);
  const valorCheio = parcelas.reduce((s, l) => s + l.valor_previsto, 0);
  const valorComDesconto = Math.round(parcelas.reduce((s, l) => s + descontada(l.valor_previsto, l.vencimento, r.taxa), 0));
  const restam = r.abertas.slice(0, r.abertas.length - n);
  return {
    qtd: n,
    parcelas,
    valorCheio,
    valorComDesconto,
    economia: valorCheio - valorComDesconto,
    novaUltima: restam.length ? restam[restam.length - 1].competencia : null,
    quita: n === r.abertas.length,
  };
}

/** Registra o pagamento antecipado: um lançamento pago hoje e as parcelas adiantadas saem. */
export function anteciparParcelas(id: number, qtd: number, valorPago: number, data: string) {
  store.mutate(() => {
    const f = getFinanciamento(id);
    if (!f) return;
    const r = resumoFinanciamento(f);
    const a = simularAntecipacao(r, qtd);
    if (!a.qtd) return;
    const agora = nowStamp();
    const secao = _secaoSistema('financiamentos');
    const desc = a.quita ? `Quitação — ${f.nome}` : `Antecipação de ${a.qtd} ${a.qtd === 1 ? 'parcela' : 'parcelas'} — ${f.nome}`;
    const lid = store.insert(
      `INSERT INTO lancamentos (descricao, secao_id, categoria_id, conta_id, competencia, vencimento, valor_previsto, status, observacao, criado_em,
         atualizado_em, financiamento_id) VALUES (?, ?, ?, ?, ?, ?, ?, 'aberto', ?, ?, ?, ?)`,
      [desc, secao, f.categoria_id, f.conta_id ?? contaPadraoId(), ymOf(data), data, valorPago,
        `Valor cheio das parcelas: ${(a.valorCheio / 100).toFixed(2).replace('.', ',')}`, agora, agora, id],
    );
    _marcarPago(lid, true, valorPago, data);
    for (const l of a.parcelas) store.run('DELETE FROM lancamentos WHERE id = ?', [l.id]);
    if (a.quita) store.run('UPDATE financiamentos SET quitado_em = ? WHERE id = ?', [data, id]);
    else {
      // O contrato continua com o mesmo número de parcelas (e a mesma taxa); as do fim ficam quitadas.
      store.run('UPDATE financiamentos SET antecipadas = antecipadas + ? WHERE id = ?', [a.qtd, id]);
    }
  });
}

/** Lançamentos de um financiamento (para a lista de parcelas). */
export function parcelasDoFinanciamento(id: number): readonly LancamentoView[] {
  return lancView('l.financiamento_id = ?', [id], 'l.vencimento, l.id');
}

/** Quanto sai por mês com financiamentos nos próximos meses (para o gráfico de "quando fico livre"). */
export function compromissoMensal(meses = 24): { ym: string; valor: number }[] {
  const ini = ymOf(todayISO());
  const fim = addMonths(ini, meses - 1);
  const rows = store.all<{ competencia: string; total: number }>(
    `SELECT competencia, SUM(valor_previsto) AS total FROM lancamentos WHERE financiamento_id IS NOT NULL AND parcela IS NOT NULL
       AND status <> 'cancelado' AND competencia >= ? AND competencia <= ? GROUP BY competencia`,
    [ini, fim],
  );
  const mapa = new Map(rows.map((r) => [r.competencia, Number(r.total) || 0]));
  const out: { ym: string; valor: number }[] = [];
  for (let ym = ini; ym <= fim; ym = addMonths(ym, 1)) out.push({ ym, valor: mapa.get(ym) ?? 0 });
  return out;
}

