// Planilha de exemplo (dados fictícios) para conhecer o app antes de começar a sua.
import type { Database } from 'sql.js';
import { popularNovo } from './schema';
import { store } from './store';
import { addDays, addMonths, currentYm, dateInMonth, nowStamp, todayISO } from '../lib/format';
import { _criarCompra, _salvarCartao } from './cartoes';
import { _criarFinanciamento } from './financiamentos';
import { criarMeta, custoMensalMedio } from './metas';

export function popularExemplo(db: Database) {
  const inicio = addMonths(currentYm(), -2);
  popularNovo(db, {
    nome: 'Exemplo — finanças da Ana',
    dono: 'Ana',
    modelo: 'autonomo',
    inicio: `${inicio}-01`,
    contaNome: 'Conta corrente',
    saldoInicial: 185000,
    fonte: 'normal',
    modo: 'completo',
  });
  db.run("INSERT INTO meta (chave, valor) VALUES ('exemplo', '1') ON CONFLICT(chave) DO UPDATE SET valor = '1'");
  db.run('INSERT INTO contas (nome, tipo, saldo_inicial, data_inicial, cor, ordem) VALUES (?, ?, ?, ?, ?, 1)', [
    'Poupança', 'poupanca', 500000, `${inicio}-01`, '#0d9488',
  ]);
  const id = (sql: string, p: (string | number)[]) => Number(db.exec(sql, p)[0]?.values[0][0]);
  const secao = (nome: string) => id('SELECT id FROM secoes WHERE nome = ?', [nome]);
  const cat = (nome: string) => id('SELECT id FROM categorias WHERE nome = ?', [nome]);
  const conta = id("SELECT id FROM contas WHERE nome = 'Conta corrente'", []);
  db.run("UPDATE categorias SET limite_mensal = 70000 WHERE nome = 'Alimentação'");
  db.run("UPDATE categorias SET limite_mensal = 30000 WHERE nome = 'Lazer'");
  const agora = nowStamp();
  const rec = (desc: string, sec: string, categoria: string, valor: number, dia: number, ini = inicio, parcelas: number | null = null) =>
    db.run(
      `INSERT INTO recorrencias (descricao, secao_id, categoria_id, conta_id, valor, dia, inicio, fim, parcelas, observacao, ativa, criado_em)
       VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, '', 1, ?)`,
      [desc, secao(sec), cat(categoria), conta, valor, dia, ini, parcelas, agora],
    );
  rec('Salário', 'Entradas', 'Salário', 450000, 5);
  rec('Aulas particulares', 'Entradas', 'Aulas', 120000, 10);
  rec('Aluguel', 'Gastos fixos', 'Moradia', 125000, 10);
  rec('Luz', 'Gastos fixos', 'Contas da casa', 16000, 15);
  rec('Água', 'Gastos fixos', 'Contas da casa', 8500, 18);
  rec('Internet e celular', 'Gastos fixos', 'Contas da casa', 14000, 20);
  rec('Academia', 'Gastos fixos', 'Lazer', 9900, 7);
  rec('Mercado', 'Gastos extras', 'Alimentação', 65000, 8);
  rec('DAS do MEI', 'Trabalho e impostos', 'Impostos (DAS, IR)', 7600, 20);
  rec('Notebook novo', 'Trabalho e impostos', 'Equipamento e material', 38990, 12, addMonths(currentYm(), -1), 10);

  const avulso = (desc: string, sec: string, categoria: string, valor: number, data: string) =>
    db.run(
      `INSERT INTO lancamentos (descricao, secao_id, categoria_id, conta_id, competencia, vencimento, valor_previsto, status, observacao, criado_em, atualizado_em)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'aberto', '', ?, ?)`,
      [desc, secao(sec), cat(categoria), conta, data.slice(0, 7), data, valor, agora, agora],
    );
  const atual = currentYm();
  avulso('Conserto da bicicleta', 'Gastos extras', 'Transporte', 18000, dateInMonth(atual, 3));
  avulso('Presente de aniversário', 'Gastos extras', 'Lazer', 12000, dateInMonth(atual, 22));
  avulso('Cachê de casamento', 'Entradas', 'Cachês', 120000, dateInMonth(atual, 28));
  avulso('Cachê de formatura', 'Entradas', 'Cachês', 80000, dateInMonth(addMonths(atual, -1), 17));
}

/** Cartões, compras, financiamento e metas do exemplo (usa as regras do app). */
function extrasDoExemplo() {
  const hoje = todayISO();
  const cat = (nome: string) => {
    const v = store.value('SELECT id FROM categorias WHERE nome = ?', [nome]);
    return v === undefined ? null : Number(v);
  };
  const principal = _salvarCartao({ nome: 'Cartão principal', cor: '#7c3aed', limite: 600000, fechamento: 28, vencimento: 5, conta_id: null });
  const loja = _salvarCartao({ nome: 'Cartão da loja', cor: '#ea580c', limite: 250000, fechamento: 10, vencimento: 17, conta_id: null });
  const compra = (cartao: number, descricao: string, categoria: string, dias: number, valor: number, parcelas = 1, mensal = false) =>
    _criarCompra({ cartao_id: cartao, descricao, categoria_id: cat(categoria), data: addDays(hoje, -dias), valor, parcelas, mensal });
  compra(principal, 'Geladeira', 'Outros gastos', 95, 359990, 10);
  compra(principal, 'Streaming de música', 'Lazer', 70, 2190, 1, true);
  compra(principal, 'Streaming de vídeo', 'Lazer', 70, 3990, 1, true);
  compra(principal, 'Palhetas e acessórios', 'Equipamento e material', 40, 48000, 3);
  compra(principal, 'Supermercado', 'Alimentação', 12, 31245);
  compra(principal, 'Farmácia', 'Outros gastos', 6, 8790);
  compra(principal, 'Jantar de aniversário', 'Lazer', 2, 18600);
  compra(loja, 'Roupas', 'Outros gastos', 50, 64000, 4);
  compra(loja, 'Tênis de corrida', 'Lazer', 8, 42990, 2);
  _criarFinanciamento({
    nome: 'Carro', tipo: 'veiculo', credor: 'Financeira do exemplo', saldo_real: 2905000, valor_parcela: 124900, parcelas: 48,
    pagas_antes: 14, primeira: dateInMonth(addMonths(currentYm(), -1), 15), conta_id: null, categoria_id: cat('Transporte'), cor: '#0891b2', observacao: '',
  });
}

/** Depois de gerar as contas fixas: marca como pago o que já venceu (menos uma, para mostrar o atraso). */
export function finalizarExemplo() {
  const hoje = todayISO();
  const db = store.db!;
  extrasDoExemplo();
  store.run("UPDATE lancamentos SET status = 'pago', valor_pago = valor_previsto, data_pagamento = vencimento WHERE status = 'aberto' AND vencimento < ?", [hoje]);
  const atrasada = db.exec(
    `SELECT l.id FROM lancamentos l JOIN secoes s ON s.id = l.secao_id
     WHERE s.tipo = 'saida' AND l.competencia = ? AND l.vencimento < ? ORDER BY l.vencimento DESC LIMIT 1`,
    [currentYm(), hoje],
  );
  if (atrasada.length) {
    store.run("UPDATE lancamentos SET status = 'aberto', valor_pago = NULL, data_pagamento = NULL WHERE id = ?", [Number(atrasada[0].values[0][0])]);
  }
  const custo = custoMensalMedio();
  const alvoReserva = Math.round((custo * 6) / 10000) * 10000;
  criarMeta({ nome: 'Reserva de emergência', icone: '🛟', cor: '#0d9488', alvo: alvoReserva, data_alvo: addMonths(currentYm(), 36),
    guardado_inicial: 500000, mensal: Math.ceil((alvoReserva - 500000) / 36 / 5000) * 5000, dia: 6, reserva: true });
  criarMeta({ nome: 'Viagem de férias', icone: '🏖️', cor: '#ea580c', alvo: 300000, data_alvo: addMonths(currentYm(), 9), guardado_inicial: 120000, mensal: 20000,
    dia: 11, reserva: false });
  store.limparHistorico();
}
