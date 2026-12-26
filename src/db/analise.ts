// Análises de "especialista": simulador "Posso comprar?" e termômetro da saúde financeira.
import { store } from './store';
import { livreParaGastar, projecaoDiaria, type OpcoesSaldo } from './calc';
import { _criarCompra, cartoes, limiteUsado } from './cartoes';
import { _criarLancamento } from './ops';
import { custoMensalMedio, metas, progressoMeta, saldoGuardadoEmContas } from './metas';
import { addMonths, currentYm, todayISO } from '../lib/format';

// ---------- simulador ----------

export interface Cenario {
  minimo: { data: string; saldo: number };
  diasNegativos: number;
  primeiroNegativo: string | null;
  livreMes: number;
  fim: number;
}

function cenario(dias: number): Cenario {
  const conservador = store.meta('conservador', '0') === '1';
  const o: OpcoesSaldo = { soDisponivel: true, semEntradasAbertas: conservador };
  const serie = projecaoDiaria(dias, o);
  let minimo = { data: serie[0].data, saldo: serie[0].saldo };
  let diasNegativos = 0;
  let primeiroNegativo: string | null = null;
  for (const p of serie) {
    if (p.saldo < minimo.saldo) minimo = { data: p.data, saldo: p.saldo };
    if (p.saldo < 0) {
      diasNegativos++;
      if (!primeiroNegativo) primeiroNegativo = p.data;
    }
  }
  return { minimo, diasNegativos, primeiroNegativo, livreMes: livreParaGastar(currentYm()).livre, fim: serie[serie.length - 1].saldo };
}

export interface SimulacaoCompra {
  valor: number;
  forma: 'conta' | 'cartao';
  cartaoId?: number;
  parcelas: number;
  data: string;
}

export interface ResultadoSimulacao {
  antes: Cenario;
  depois: Cenario;
  veredito: 'folga' | 'aperta' | 'nao-cabe';
  limite: { disponivelAntes: number; disponivelDepois: number; limite: number } | null;
}

/** Testa uma compra sem gravar nada: aplica numa transação temporária e desfaz. */
export function simularCompra(s: SimulacaoCompra, dias = 365): ResultadoSimulacao {
  const antes = cenario(dias);
  const db = store.db!;
  const cartao = s.forma === 'cartao' && s.cartaoId ? cartoes(true).find((c) => c.id === s.cartaoId) : undefined;
  const usadoAntes = cartao ? limiteUsado(cartao) : 0;
  let depois: Cenario;
  let usadoDepois = usadoAntes;
  db.exec('SAVEPOINT simulacao');
  try {
    if (cartao) {
      _criarCompra({ cartao_id: cartao.id, descricao: 'Simulação', categoria_id: null, data: s.data, valor: s.valor, parcelas: s.parcelas, mensal: false });
      usadoDepois = limiteUsado(cartao);
    } else {
      const secao = store.value("SELECT id FROM secoes WHERE tipo = 'saida' AND ativa = 1 AND sistema IS NULL ORDER BY ordem, id LIMIT 1") ??
        store.value("SELECT id FROM secoes WHERE tipo = 'saida' ORDER BY ordem, id LIMIT 1");
      if (secao !== undefined) {
        const parcela = Math.round(s.valor / Math.max(1, s.parcelas));
        _criarLancamento({
          descricao: 'Simulação', secao_id: Number(secao), categoria_id: null, conta_id: null, valor: parcela, vencimento: s.data,
          repetir: s.parcelas > 1 ? 'parcelado' : 'nao', parcelas: s.parcelas,
        });
      }
    }
    depois = cenario(dias);
  } finally {
    db.exec('ROLLBACK TO simulacao');
    db.exec('RELEASE simulacao');
    store.revisao++; // os cálculos guardados durante a simulação não valem mais
  }
  const margem = Number(store.meta('margem', '0')) || 0;
  let veredito: ResultadoSimulacao['veredito'] = 'folga';
  if (depois.minimo.saldo < 0) veredito = 'nao-cabe';
  else if (depois.minimo.saldo < margem || depois.minimo.saldo < Math.max(20000, s.valor * 0.25)) veredito = 'aperta';
  const limite = cartao?.limite
    ? { limite: cartao.limite, disponivelAntes: cartao.limite - usadoAntes, disponivelDepois: cartao.limite - usadoDepois }
    : null;
  if (limite && limite.disponivelDepois < 0) veredito = 'nao-cabe';
  return { antes, depois, veredito, limite };
}

// ---------- saúde financeira ----------

export type Nivel = 'otimo' | 'bom' | 'atencao' | 'ruim';

export interface Indicador {
  id: string;
  nome: string;
  valor: string;
  nivel: Nivel;
  explica: string;
  dica: string;
}

export interface Saude {
  nota: number;
  rotulo: string;
  nivel: Nivel;
  indicadores: Indicador[];
  rendaMedia: number;
  custoMedio: number;
}

const PONTOS: Record<Nivel, number> = { otimo: 100, bom: 75, atencao: 45, ruim: 15 };

function mesesDeReferencia(): string[] {
  const atual = currentYm();
  const inicio = (store.meta('data_inicio') || '').slice(0, 7) || atual;
  const passados = [3, 2, 1].map((k) => addMonths(atual, -k)).filter((ym) => ym >= inicio);
  if (passados.length) return [...passados, atual];
  return [atual, addMonths(atual, 1), addMonths(atual, 2)].filter((ym) => ym >= inicio).concat(inicio > atual ? [inicio] : []);
}

function mediaPorTipo(meses: string[], extra = ''): { entradas: number; saidas: number } {
  const r = store.get<{ e: number; s: number }>(
    `SELECT COALESCE(SUM(CASE WHEN s.tipo = 'entrada' AND l.meta_id IS NULL THEN v END), 0) AS e,
            COALESCE(SUM(CASE WHEN s.tipo = 'saida' THEN v END), 0) AS s
     FROM (SELECT l.*, CASE WHEN l.status = 'pago' THEN l.valor_pago ELSE l.valor_previsto END AS v FROM lancamentos l) l
     JOIN secoes s ON s.id = l.secao_id
     WHERE l.status <> 'cancelado' AND l.competencia IN (${meses.map(() => '?').join(',')}) ${extra}`,
    meses,
  );
  const n = Math.max(1, meses.length);
  return { entradas: Math.round((Number(r?.e) || 0) / n), saidas: Math.round((Number(r?.s) || 0) / n) };
}

function pct(x: number): string {
  return `${Math.round(x * 100)}%`;
}

export function saudeFinanceira(): Saude | null {
  const meses = mesesDeReferencia();
  if (!Number(store.value('SELECT count(*) FROM lancamentos'))) return null;
  const base = mediaPorTipo(meses, 'AND l.meta_id IS NULL');
  const renda = base.entradas;
  const custo = custoMensalMedio();
  const indicadores: Indicador[] = [];

  // 1. Quanto sobra da renda (taxa de poupança).
  if (renda > 0) {
    const sobra = (renda - base.saidas) / renda;
    indicadores.push({
      id: 'sobra',
      nome: 'Quanto sobra da renda',
      valor: pct(sobra),
      nivel: sobra >= 0.2 ? 'otimo' : sobra >= 0.1 ? 'bom' : sobra >= 0 ? 'atencao' : 'ruim',
      explica: 'A parte da renda que não é gasta no mês (média dos últimos meses).',
      dica: sobra >= 0.2 ? 'Excelente: você vive com menos do que ganha.' : sobra >= 0.1 ? 'Bom. Tente chegar a 20% guardando no começo do mês, não no fim.' : sobra >= 0 ? 'Está no limite. Corte um gasto fixo ou crie uma meta mensal para guardar primeiro.' : 'Os gastos passam da renda. Comece pelas contas que podem ser renegociadas ou canceladas.',
    });
  }

  // 2. Comprometimento com dívidas (parcelas e financiamentos).
  if (renda > 0) {
    const proximos = [currentYm(), addMonths(currentYm(), 1), addMonths(currentYm(), 2)];
    const dividasLanc = Number(
      store.value(
        `SELECT COALESCE(SUM(valor_previsto), 0) FROM lancamentos WHERE status <> 'cancelado' AND competencia IN (?, ?, ?)
         AND (financiamento_id IS NOT NULL OR (parcelas IS NOT NULL AND cartao_id IS NULL AND meta_id IS NULL))`,
        proximos,
      ),
    ) || 0;
    const dividasCartao = Number(
      store.value(
        `SELECT COALESCE(SUM(i.valor), 0) FROM itens_fatura i WHERE i.parcelas IS NOT NULL AND i.competencia IN (?, ?, ?)`,
        proximos,
      ),
    ) || 0;
    const compromisso = (dividasLanc + dividasCartao) / 3 / renda;
    indicadores.push({
      id: 'dividas',
      nome: 'Renda presa em parcelas',
      valor: pct(compromisso),
      nivel: compromisso <= 0.15 ? 'otimo' : compromisso <= 0.3 ? 'bom' : compromisso <= 0.4 ? 'atencao' : 'ruim',
      explica: 'Financiamentos, empréstimos e compras parceladas dos próximos 3 meses, comparados à renda média.',
      dica: compromisso <= 0.3 ? 'Dentro do recomendado (até cerca de 30% da renda).' : 'Acima do recomendado (cerca de 30%). Evite novos parcelamentos e veja se vale adiantar parcelas na aba Financiamentos.',
    });
  }

  // 3. Reserva de emergência em meses de custo.
  if (custo > 0) {
    const reservaMeta = metas().filter((m) => m.reserva).reduce((s, m) => s + progressoMeta(m).guardado, 0);
    const guardado = Math.max(reservaMeta, saldoGuardadoEmContas());
    const meses = guardado / custo;
    indicadores.push({
      id: 'reserva',
      nome: 'Reserva de emergência',
      valor: `${meses >= 10 ? Math.round(meses) : meses.toFixed(1).replace('.', ',')} ${meses >= 0.95 && meses < 1.05 ? 'mês' : 'meses'}`,
      nivel: meses >= 6 ? 'otimo' : meses >= 3 ? 'bom' : meses >= 1 ? 'atencao' : 'ruim',
      explica: 'Quantos meses do seu custo de vida o dinheiro guardado cobre.',
      dica: meses >= 6 ? 'Ótimo. Quem tem renda que varia (autônomos) pode mirar 12 meses.' : 'O ideal é ter de 6 a 12 meses de custo guardados. Crie a meta "Reserva de emergência" na aba Metas.',
    });
  }

  // 4. Dias no vermelho nos próximos 90 dias.
  const serie = projecaoDiaria(90, { soDisponivel: true });
  const negativos = serie.filter((p) => p.saldo < 0).length;
  const primeiro = serie.find((p) => p.saldo < 0);
  indicadores.push({
    id: 'vermelho',
    nome: 'Dias no vermelho (próx. 90 dias)',
    valor: String(negativos),
    nivel: negativos === 0 ? 'otimo' : negativos <= 3 ? 'atencao' : 'ruim',
    explica: 'Dias em que a previsão mostra a conta do dia a dia negativa.',
    dica: negativos === 0
      ? 'Nenhum dia negativo previsto.'
      : `O primeiro é ${primeiro!.data.split('-').reverse().join('/')}. Veja se dá para pedir a mudança de algum vencimento para depois do dia em que o dinheiro entra.`,
  });

  // 5. Contas em atraso.
  const atrasadas = Number(store.value("SELECT count(*) FROM lancamentos l JOIN secoes s ON s.id = l.secao_id WHERE l.status = 'aberto' AND s.tipo = 'saida' AND l.vencimento < ?", [todayISO()]));
  indicadores.push({
    id: 'atraso',
    nome: 'Contas em atraso',
    valor: String(atrasadas),
    nivel: atrasadas === 0 ? 'otimo' : atrasadas <= 1 ? 'atencao' : 'ruim',
    explica: 'Contas com vencimento passado que ainda não foram marcadas como pagas.',
    dica: atrasadas === 0 ? 'Tudo em dia.' : 'Atraso gera multa e juros. Se já pagou, marque como pago no mês.',
  });

  // 6. Uso do limite dos cartões.
  const comLimite = cartoes().filter((c) => c.limite);
  if (comLimite.length) {
    const limite = comLimite.reduce((s, c) => s + (c.limite ?? 0), 0);
    const usado = comLimite.reduce((s, c) => s + limiteUsado(c), 0);
    const uso = limite > 0 ? usado / limite : 0;
    indicadores.push({
      id: 'cartao',
      nome: 'Uso do limite dos cartões',
      valor: pct(uso),
      nivel: uso <= 0.3 ? 'otimo' : uso <= 0.5 ? 'bom' : uso <= 0.8 ? 'atencao' : 'ruim',
      explica: 'Quanto do limite total está tomado por compras e parcelas ainda não pagas.',
      dica: uso <= 0.5 ? 'Uso saudável do cartão.' : 'Uso alto. Parcelas longas prendem o limite e a renda dos próximos meses.',
    });
  }

  const nota = Math.round(indicadores.reduce((s, i) => s + PONTOS[i.nivel], 0) / indicadores.length);
  const nivel: Nivel = nota >= 85 ? 'otimo' : nota >= 65 ? 'bom' : nota >= 40 ? 'atencao' : 'ruim';
  const rotulo = { otimo: 'Ótima', bom: 'Boa', atencao: 'Pede atenção', ruim: 'Delicada' }[nivel];
  return { nota, rotulo, nivel, indicadores, rendaMedia: renda, custoMedio: custo };
}
