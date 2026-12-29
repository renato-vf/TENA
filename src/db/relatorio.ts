// Relatório do ano (ou do semestre): como foi, para onde foi o dinheiro,
// destaques e um plano com metas concretas para o próximo período.
import { store } from './store';
import { resumoMes, saldoFimDoDia, saldoInicioDoDia } from './calc';
import { lancView } from './ops';
import { cartoes } from './cartoes';
import { financiamentos, resumoFinanciamento } from './financiamentos';
import { custoMensalMedio, metas, progressoMeta } from './metas';
import { estadoDoAno, notasDoAno } from './anos';
import type { LancamentoView } from './types';
import { addDays, currentYm, firstDay, fmtBRL, lastDay, plural, todayISO } from '../lib/format';

export type Periodo = 'ano' | 's1' | 's2';

export interface MesRelatorio {
  ym: string;
  entradas: number;
  gastos: number;
  guardado: number;
  resultado: number;
  saldoFim: number;
  previsto: boolean;
}

export interface ItemValor {
  nome: string;
  icone: string;
  cor: string;
  total: number;
  pct: number;
}

export interface Recomendacao {
  titulo: string;
  texto: string;
  meta?: string;
}

export interface Relatorio {
  ano: number;
  periodo: Periodo;
  rotulo: string;
  proximoRotulo: string;
  meses: string[];
  parcial: boolean;
  nome: string;
  dono: string;
  anotacaoAno: string;
  notas: { ym: string; texto: string }[];
  totais: { entradas: number; gastos: number; guardado: number; resultado: number; saldoInicio: number; saldoFim: number; taxaPoupanca: number | null };
  porMes: MesRelatorio[];
  categorias: ItemValor[];
  fontes: ItemValor[];
  maiores: { descricao: string; data: string; valor: number; categoria: string }[];
  cartoes: { nome: string; cor: string; total: number; maior: { ym: string; valor: number } | null; assinaturasAno: number }[];
  financiamentos: { nome: string; pago: number; restante: number; termina: string | null; quitado: boolean }[];
  metas: { nome: string; icone: string; guardadoPeriodo: number; total: number; alvo: number; pct: number }[];
  destaques: {
    melhorMes: MesRelatorio | null;
    piorMes: MesRelatorio | null;
    diasNoVermelho: number;
    pagosComAtraso: number;
    jurosEMultas: number;
    emAberto: number;
    assinaturasAno: number;
  };
  variacoes: { nome: string; antes: number; depois: number; delta: number }[];
  recomendacoes: Recomendacao[];
  plano: string[];
}

function mesesDoPeriodo(ano: number, p: Periodo): string[] {
  const [a, b] = p === 's1' ? [1, 6] : p === 's2' ? [7, 12] : [1, 12];
  const out: string[] = [];
  for (let m = a; m <= b; m++) out.push(`${ano}-${String(m).padStart(2, '0')}`);
  const inicio = (store.meta('data_inicio') || '').slice(0, 7);
  return out.filter((ym) => !inicio || ym >= inicio);
}

const reais = (c: number) => fmtBRL(Math.round(c / 1000) * 1000).replace(',00', '');

/** Soma por categoria das saídas do período (abrindo as faturas nas compras; sem o que foi guardado em metas). */
function categoriasDoPeriodo(ini: string, fim: string, tipo: 'saida' | 'entrada'): ItemValor[] {
  const rows = store.all<{ nome: string | null; icone: string | null; cor: string | null; total: number }>(
    tipo === 'saida'
      ? `SELECT c.nome AS nome, c.icone AS icone, c.cor AS cor, SUM(x.v) AS total FROM (
           SELECT l.categoria_id AS cat, CASE WHEN l.status = 'pago' THEN l.valor_pago ELSE l.valor_previsto END AS v
           FROM lancamentos l JOIN secoes s ON s.id = l.secao_id
           WHERE s.tipo = 'saida' AND l.status <> 'cancelado' AND l.cartao_id IS NULL AND l.meta_id IS NULL AND l.competencia BETWEEN ? AND ?
           UNION ALL
           SELECT co.categoria_id, i.valor FROM itens_fatura i JOIN compras co ON co.id = i.compra_id WHERE i.competencia BETWEEN ? AND ?
         ) x LEFT JOIN categorias c ON c.id = x.cat GROUP BY c.id ORDER BY total DESC`
      : `SELECT c.nome AS nome, c.icone AS icone, c.cor AS cor, SUM(CASE WHEN l.status = 'pago' THEN l.valor_pago ELSE l.valor_previsto END) AS total
         FROM lancamentos l JOIN secoes s ON s.id = l.secao_id LEFT JOIN categorias c ON c.id = l.categoria_id
         WHERE s.tipo = 'entrada' AND l.status <> 'cancelado' AND l.meta_id IS NULL AND l.competencia BETWEEN ? AND ?
         GROUP BY c.id ORDER BY total DESC`,
    tipo === 'saida' ? [ini, fim, ini, fim] : [ini, fim],
  );
  const soma = rows.reduce((s, r) => s + (Number(r.total) || 0), 0) || 1;
  return rows
    .filter((r) => Number(r.total) > 0)
    .map((r) => ({
      nome: r.nome ?? (tipo === 'saida' ? 'Sem categoria' : 'Outras entradas'), icone: r.icone ?? '', cor: r.cor ?? '#94a3b8',
      total: Number(r.total) || 0, pct: (Number(r.total) || 0) / soma,
    }));
}

export function montarRelatorio(ano: number, periodo: Periodo): Relatorio {
  const meses = mesesDoPeriodo(ano, periodo);
  const ini = meses[0] ?? `${ano}-01`;
  const fim = meses[meses.length - 1] ?? `${ano}-12`;
  const atual = currentYm();
  const hoje = todayISO();
  const parcial = fim >= atual;

  // ---------- mês a mês (mesma conta da tela Ano: o que entrou e saiu da conta) ----------
  const porMes: MesRelatorio[] = meses.map((ym) => {
    const r = resumoMes(ym);
    const guardado = Number(
      store.value(
        `SELECT COALESCE(SUM(CASE WHEN l.status = 'pago' THEN l.valor_pago ELSE l.valor_previsto END), 0)
         FROM lancamentos l JOIN secoes s ON s.id = l.secao_id
         WHERE l.meta_id IS NOT NULL AND s.tipo = 'saida' AND l.status <> 'cancelado' AND l.competencia = ?`,
        [ym],
      ),
    ) || 0;
    const entradas = r.entrou + r.vaiEntrar;
    const saidas = r.saiu + r.vaiSair;
    return { ym, entradas, gastos: saidas - guardado, guardado, resultado: entradas - saidas, saldoFim: r.fim, previsto: ym >= atual };
  });
  const tot = porMes.reduce((s, m) => ({ e: s.e + m.entradas, g: s.g + m.gastos, gu: s.gu + m.guardado }), { e: 0, g: 0, gu: 0 });
  const saldoInicio = meses.length ? saldoInicioDoDia(firstDay(ini)) : 0;
  const saldoFim = meses.length ? saldoFimDoDia(lastDay(fim)) : 0;

  // ---------- dias no vermelho (só os que já passaram) ----------
  let diasNoVermelho = 0;
  if (meses.length) {
    const ultimo = lastDay(fim) < hoje ? lastDay(fim) : addDays(hoje, -1);
    for (let d = firstDay(ini); d <= ultimo; d = addDays(d, 1)) if (saldoFimDoDia(d, { soDisponivel: true }) < 0) diasNoVermelho++;
  }

  // ---------- maiores gastos ----------
  const maioresLanc = lancView(
    "s.tipo = 'saida' AND l.status <> 'cancelado' AND l.cartao_id IS NULL AND l.meta_id IS NULL AND l.competencia BETWEEN ? AND ?",
    [ini, fim], 'COALESCE(l.valor_pago, l.valor_previsto) DESC',
  ).slice(0, 15);
  const maioresCompras = store.all<{ descricao: string; data: string; valor: number; categoria: string | null }>(
    `SELECT co.descricao, co.data, co.valor, ca.nome AS categoria FROM compras co LEFT JOIN categorias ca ON ca.id = co.categoria_id
     WHERE co.mensal = 0 AND co.primeira_fatura BETWEEN ? AND ? ORDER BY co.valor DESC LIMIT 15`,
    [ini, fim],
  );
  const maiores = [
    ...maioresLanc.filter((l) => !l.recorrencia_id || l.parcelas).map((l: LancamentoView) => ({
      descricao: `${l.descricao}${l.parcelas ? ` (${l.parcela}/${l.parcelas})` : ''}`, data: l.data_pagamento ?? l.vencimento,
      valor: l.status === 'pago' ? l.valor_pago ?? 0 : l.valor_previsto, categoria: l.categoria_nome ?? '',
    })),
    ...maioresCompras.map((c) => ({ descricao: `${c.descricao} (cartão)`, data: c.data, valor: c.valor, categoria: c.categoria ?? '' })),
  ].sort((a, b) => b.valor - a.valor).slice(0, 8);

  // ---------- cartões ----------
  const listaCartoes = cartoes(true).map((c) => {
    const faturas = store.all<{ competencia: string; total: number }>(
      'SELECT competencia, SUM(valor) AS total FROM itens_fatura WHERE cartao_id = ? AND competencia BETWEEN ? AND ? GROUP BY competencia ORDER BY total DESC',
      [c.id, ini, fim],
    );
    const assin = Number(
      store.value(
        'SELECT COALESCE(SUM(i.valor), 0) FROM itens_fatura i JOIN compras co ON co.id = i.compra_id WHERE co.mensal = 1 AND i.cartao_id = ? AND i.competencia BETWEEN ? AND ?',
        [c.id, ini, fim],
      ),
    ) || 0;
    return {
      nome: c.nome, cor: c.cor, total: faturas.reduce((s, f) => s + (Number(f.total) || 0), 0),
      maior: faturas[0] ? { ym: faturas[0].competencia, valor: Number(faturas[0].total) || 0 } : null, assinaturasAno: assin,
    };
  }).filter((c) => c.total > 0);

  // ---------- financiamentos ----------
  const listaFin = financiamentos().map((f) => {
    const r = resumoFinanciamento(f);
    const pago = Number(
      store.value(
        "SELECT COALESCE(SUM(valor_pago), 0) FROM lancamentos WHERE financiamento_id = ? AND status = 'pago' AND data_pagamento BETWEEN ? AND ?",
        [f.id, firstDay(ini), lastDay(fim)],
      ),
    ) || 0;
    return { nome: f.nome, pago, restante: r.valorRestante, termina: r.ultima, quitado: !!f.quitado_em };
  }).filter((f) => f.pago > 0 || f.restante > 0);

  // ---------- metas ----------
  const listaMetas = metas(true).map((m) => {
    const p = progressoMeta(m);
    const guardado = Number(
      store.value(
        `SELECT COALESCE(SUM(CASE WHEN s.tipo = 'saida' THEN l.valor_pago ELSE -l.valor_pago END), 0)
         FROM lancamentos l JOIN secoes s ON s.id = l.secao_id WHERE l.meta_id = ? AND l.status = 'pago' AND l.data_pagamento BETWEEN ? AND ?`,
        [m.id, firstDay(ini), lastDay(fim)],
      ),
    ) || 0;
    return { nome: m.nome, icone: m.icone, guardadoPeriodo: guardado, total: p.guardado, alvo: m.alvo, pct: p.pct };
  });

  // ---------- atrasos, juros e multas ----------
  const atraso = store.get<{ qtd: number; extra: number }>(
    `SELECT count(*) AS qtd, COALESCE(SUM(CASE WHEN l.valor_pago > l.valor_previsto THEN l.valor_pago - l.valor_previsto ELSE 0 END), 0) AS extra
     FROM lancamentos l JOIN secoes s ON s.id = l.secao_id
     WHERE s.tipo = 'saida' AND l.status = 'pago' AND l.data_pagamento > l.vencimento AND l.competencia BETWEEN ? AND ?`,
    [ini, fim],
  );
  const emAberto = Number(
    store.value(
      "SELECT count(*) FROM lancamentos l JOIN secoes s ON s.id = l.secao_id WHERE s.tipo = 'saida' AND l.status = 'aberto' AND l.vencimento < ? AND l.competencia BETWEEN ? AND ?",
      [hoje, ini, fim],
    ),
  ) || 0;
  const assinaturasAno = listaCartoes.reduce((s, c) => s + c.assinaturasAno, 0);

  // ---------- comparação: começo x fim do período ----------
  const metade = Math.floor(meses.length / 2);
  const variacoes: Relatorio['variacoes'] = [];
  if (metade >= 2) {
    const a = categoriasDoPeriodo(meses[0], meses[metade - 1], 'saida');
    const b = categoriasDoPeriodo(meses[metade], fim, 'saida');
    const na = metade;
    const nb = meses.length - metade;
    for (const cb of b) {
      const ca = a.find((x) => x.nome === cb.nome);
      const antes = (ca?.total ?? 0) / na;
      const depois = cb.total / nb;
      if (depois - antes > 5000) variacoes.push({ nome: `${cb.icone} ${cb.nome}`.trim(), antes, depois, delta: depois - antes });
    }
    variacoes.sort((x, y) => y.delta - x.delta);
  }

  const validos = porMes.filter((m) => m.entradas || m.gastos);
  const melhorMes = validos.length ? validos.reduce((x, y) => (y.resultado > x.resultado ? y : x)) : null;
  const piorMes = validos.length ? validos.reduce((x, y) => (y.resultado < x.resultado ? y : x)) : null;

  const n = Math.max(1, meses.length);
  const renda = tot.e / n;
  const gasto = tot.g / n;
  const taxa = tot.e > 0 ? (tot.e - tot.g) / tot.e : null;

  // ---------- recomendações (regras de planejamento financeiro) ----------
  const proximo = periodo === 's1' ? `o 2º semestre de ${ano}` : periodo === 's2' ? `o 1º semestre de ${ano + 1}` : String(ano + 1);
  const rec: Recomendacao[] = [];
  const plano: string[] = [];
  if (taxa !== null && renda > 0) {
    if (taxa < 0.1) {
      const alvo = Math.ceil((renda * 0.1) / 1000) * 1000;
      rec.push({ titulo: 'Guarde primeiro, gaste depois', texto: `${taxa < 0 ? `Os gastos passaram da renda em ${Math.round(-taxa * 100)}%.` : `Sobraram ${Math.round(taxa * 100)}% da renda.`} O recomendado é guardar pelo menos 10% logo que o dinheiro entra, não com o que sobrar no fim do mês.`, meta: `Guardar ${reais(alvo)} por mês` });
      plano.push(`Criar uma meta mensal de ${reais(alvo)} (10% da renda), no dia seguinte ao do recebimento.`);
    } else if (taxa < 0.2) {
      const extra = Math.ceil((renda * (0.2 - taxa)) / 1000) * 1000;
      rec.push({ titulo: 'Dá para guardar um pouco mais', texto: `Você guardou ${Math.round(taxa * 100)}% da renda. Chegar a 20% significa guardar mais ${reais(extra)} por mês.`, meta: 'Chegar a 20% da renda' });
      plano.push(`Aumentar o valor guardado em ${reais(extra)} por mês.`);
    } else {
      rec.push({ titulo: 'Você vive com menos do que ganha', texto: `Sobraram ${Math.round(taxa * 100)}% da renda: um ótimo resultado. Direcione a sobra para a reserva e para os objetivos de longo prazo.` });
    }
  }
  const custo = custoMensalMedio() || gasto;
  const metasReserva = metas(true).filter((m) => m.reserva);
  const reserva = metasReserva.reduce((s, m) => s + progressoMeta(m).guardado, 0);
  if (custo > 0 && !metasReserva.length) {
    const meta6 = Math.round(custo * 6);
    const mensal = Math.ceil(meta6 / 12 / 1000) * 1000;
    const daConta = saldoFim >= meta6;
    rec.push({
      titulo: 'Separe uma reserva de emergência',
      texto: `Ainda não há uma meta de reserva. O recomendado é ter 6 meses do custo de vida (cerca de ${reais(meta6)}) guardados à parte, fora da conta do dia a dia.${saldoFim > custo ? ` Você terminou o período com ${reais(saldoFim)} nas contas: ${daConta ? 'isso já cobre a reserva inteira' : 'parte disso já pode virar a reserva'}.` : ''}`,
      meta: `Reserva de ${reais(meta6)}`,
    });
    plano.push(daConta
      ? `Criar a meta "Reserva de emergência" (aba Metas) e separar ${reais(meta6)} do saldo para ela.`
      : `Criar a meta "Reserva de emergência" (aba Metas) e guardar ${reais(mensal)} por mês.`);
  } else if (custo > 0) {
    const meta6 = custo * 6;
    if (reserva < meta6) {
      const falta = meta6 - reserva;
      const mensal = Math.ceil(falta / 12 / 1000) * 1000;
      rec.push({ titulo: 'Reserva de emergência', texto: `A reserva cobre ${(reserva / custo).toFixed(1).replace('.', ',')} meses do seu custo de vida (cerca de ${reais(custo)} por mês). O recomendado são 6 meses, e 12 para quem tem renda que varia.`, meta: `Faltam ${reais(falta)} para 6 meses` });
      plano.push(`Guardar ${reais(mensal)} por mês na reserva de emergência (chega a 6 meses em 1 ano).`);
    }
  }
  if (variacoes.length) {
    const v = variacoes[0];
    const nomeLimpo = v.nome.replace(/^\S+\s/, '');
    if (v.antes >= 1000) {
      rec.push({ titulo: `${v.nome} cresceu`, texto: `Passou de ${reais(v.antes)} para ${reais(v.depois)} por mês da primeira para a segunda metade do período.`, meta: `Limite de ${reais(v.antes)} por mês` });
      plano.push(`Colocar um limite mensal de ${reais(v.antes)} em ${nomeLimpo} (Configurações › Categorias).`);
    } else {
      rec.push({ titulo: `Gasto novo: ${v.nome}`, texto: `Na segunda metade do período apareceram gastos com ${nomeLimpo} (média de ${reais(v.depois)} por mês). Se foi algo pontual, como uma viagem, tudo bem. Se vai continuar, vale planejar um valor por mês.` });
    }
  }
  if (assinaturasAno > 0) {
    rec.push({ titulo: 'Assinaturas', texto: `Foram ${fmtBRL(assinaturasAno)} em assinaturas no cartão neste período. Vale revisar as que você quase não usa.` });
    plano.push('Revisar as assinaturas na aba Cartões e cancelar as que não usa.');
  }
  if ((atraso?.qtd ?? 0) > 0 || emAberto > 0) {
    rec.push({
      titulo: 'Contas em dia',
      texto: [
        atraso?.qtd ? `${plural(atraso.qtd, 'conta foi paga', 'contas foram pagas')} depois do vencimento${atraso.extra > 0 ? `, com ${fmtBRL(atraso.extra)} a mais em juros e multas` : ''}.` : '',
        emAberto ? `${plural(emAberto, 'conta vencida ainda está', 'contas vencidas ainda estão')} em aberto.` : '',
      ].filter(Boolean).join(' '),
      meta: 'Zero atrasos',
    });
    plano.push('Levar os vencimentos para a agenda do celular (no menu do Trifena, em Lembretes).');
  }
  if (diasNoVermelho > 0) {
    rec.push({ titulo: 'Dias no vermelho', texto: `A conta ficou negativa em ${plural(diasNoVermelho, 'dia', 'dias')}. Quando as contas vencem antes de o dinheiro entrar, pedir a mudança do vencimento resolve sem gastar nada.` });
    plano.push('Pedir a mudança dos vencimentos que caem antes do dia em que o dinheiro entra.');
  }
  const comprometido = listaFin.reduce((s, f) => s + f.pago, 0) / n;
  if (renda > 0 && comprometido / renda > 0.3) {
    rec.push({ titulo: 'Parcelas pesando', texto: `Financiamentos levaram ${Math.round((comprometido / renda) * 100)}% da renda por mês. Evite novos parcelamentos até algum deles terminar e veja se compensa adiantar parcelas.` });
    plano.push('Não fazer novas compras parceladas até um financiamento terminar.');
  }
  if (validos.length >= 4) {
    const rendas = validos.map((m) => m.entradas);
    const min = Math.min(...rendas);
    const max = Math.max(...rendas);
    if (max > 0 && min < max * 0.6) {
      rec.push({ titulo: 'Renda que varia', texto: `A renda foi de ${reais(min)} a ${reais(max)} por mês. Nos meses bons, separe a diferença para cobrir os meses fracos.` });
      plano.push(`Nos meses em que entrar mais de ${reais(renda)}, guardar a diferença.`);
    }
  }
  if (!plano.length) plano.push('Manter o que está funcionando: continue lançando tudo e marcando o que pagar.');

  const mesesRotulo = periodo === 's1' ? `1º semestre de ${ano}` : periodo === 's2' ? `2º semestre de ${ano}` : String(ano);
  return {
    ano, periodo, rotulo: mesesRotulo, proximoRotulo: proximo, meses, parcial, nome: store.meta('nome'), dono: store.meta('dono'),
    anotacaoAno: notasDoAno(ano).find((x) => x.ref === String(ano))?.texto ?? '',
    notas: notasDoAno(ano).filter((x) => x.ref.length === 7 && meses.includes(x.ref)).map((x) => ({ ym: x.ref, texto: x.texto })),
    totais: { entradas: tot.e, gastos: tot.g, guardado: tot.gu, resultado: tot.e - tot.g - tot.gu, saldoInicio, saldoFim, taxaPoupanca: taxa },
    porMes, categorias: categoriasDoPeriodo(ini, fim, 'saida'), fontes: categoriasDoPeriodo(ini, fim, 'entrada'), maiores,
    cartoes: listaCartoes, financiamentos: listaFin, metas: listaMetas,
    destaques: { melhorMes, piorMes, diasNoVermelho, pagosComAtraso: atraso?.qtd ?? 0, jurosEMultas: atraso?.extra ?? 0, emAberto, assinaturasAno },
    variacoes: variacoes.slice(0, 5), recomendacoes: rec.slice(0, 6), plano: plano.slice(0, 5),
  };
}

/** Extrato do período: todos os lançamentos, mês a mês. */
export function extratoDoPeriodo(ano: number, periodo: Periodo): { ym: string; itens: readonly LancamentoView[] }[] {
  return mesesDoPeriodo(ano, periodo).map((ym) => ({
    ym, itens: lancView("l.competencia = ? AND l.status <> 'cancelado'", [ym], 's.tipo, l.vencimento, l.id'),
  }));
}

/** "em 2027", "no 2º semestre de 2026". */
export function noPeriodo(rotulo: string): string {
  return rotulo.startsWith('o ') ? `n${rotulo}` : `em ${rotulo}`;
}

export function rotuloEstado(ano: number): string {
  const e = estadoDoAno(ano);
  return e === 'encerrado' ? 'Encerrado' : e === 'em-andamento' ? 'Em andamento' : e === 'pronto-para-encerrar' ? 'Pronto para encerrar' : '';
}

