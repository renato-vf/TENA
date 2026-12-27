// Os documentos que o celular gera em PDF: o extrato do mês e o relatório (ou o extrato) de um ano.
// No computador, os mesmos conteúdos saem pela impressão do navegador (Extrato.tsx e Memorias.tsx).
import { store } from '../db/store';
import { extratoDoMes, gastosPorCategoria, livreParaGastar, paraQueFalta, resumoMes, semDados, serieDiaria } from '../db/calc';
import { encerradoEm, estadoDoAno } from '../db/anos';
import { extratoDoPeriodo, montarRelatorio, noPeriodo, type ItemValor, type Periodo } from '../db/relatorio';
import { dayOf, firstDay, fmtBRL, fmtDate, fmtDayMonth, lastDay, monthLabel, monthName, monthShort, plural, safeFileName, todayISO, weekday } from '../lib/format';
import { C, DIR, ESQ, Folha, LARG, type Celula, type Coluna } from './folha';

export interface Documento {
  nome: string;
  bytes: Uint8Array;
}

const menos = (v: number) => `${v ? '−' : ''}${fmtBRL(Math.abs(v))}`;
const saldo = (v: number): Celula => ({ t: v < 0 ? menos(v) : fmtBRL(v), fonte: 'forte', cor: v < 0 ? C.vermelho : C.texto });

function deQuem(): string {
  const dono = store.meta('dono');
  return `${store.meta('nome')}${dono ? ` · ${dono}` : ''} · gerado em ${fmtDate(todayISO())}`;
}

/** O extrato do mês, como na tela Extrato. */
export function pdfExtrato(ym: string): Documento {
  const hoje = todayISO();
  const r = resumoMes(ym);
  const livre = livreParaGastar(ym);
  const linhas = extratoDoMes(ym);
  const movimentos = linhas.filter((l) => l.situacao !== 'saldo-inicial');
  const entradas = movimentos.filter((l) => l.valor > 0).reduce((s, l) => s + l.valor, 0);
  const saidas = movimentos.filter((l) => l.valor < 0).reduce((s, l) => s - l.valor, 0);
  const titulo = `Extrato de ${monthLabel(ym).toLowerCase()}`;
  const f = new Folha();
  f.marca();
  f.titulo(titulo);
  f.espaco(4);
  f.paragrafo(`${deQuem()} · ${r.fase === 'atual' ? 'até hoje é realizado; depois de hoje é previsão' : r.fase === 'futuro' ? 'previsão' : 'mês encerrado'}`, { tam: 9.5, cor: C.suave });
  f.espaco(14);
  f.quadros([
    { r: r.inicioConta ? 'Saldo inicial' : 'Saldo no início', v: r.inicio + r.ajustes, d: r.inicioConta ? `em ${fmtDayMonth(r.inicioConta)}` : 'dia 1º' },
    { r: 'Entradas', v: entradas, cor: C.verde, d: r.fase === 'atual' ? `${fmtBRL(r.entrou)} já recebido` : r.fase === 'passado' ? 'recebidas' : 'previstas' },
    { r: 'Saídas', v: menos(saidas), cor: C.vermelho, d: r.fase === 'atual' ? `${fmtBRL(r.saiu)} já pago` : r.fase === 'passado' ? 'pagas' : 'previstas' },
    { r: r.fase === 'passado' ? 'Saldo no fim' : 'Previsto no fim do mês', v: r.fim < 0 ? menos(r.fim) : r.fim, cor: r.fim < 0 ? C.vermelho : undefined, destaque: true, d: r.fase === 'atual' && r.saldoHoje !== null ? `hoje: ${fmtBRL(r.saldoHoje)}` : `em ${fmtDate(lastDay(ym))}` },
  ]);
  const nada = semDados(livre);
  if (livre.aplicavel && !nada) {
    f.espaco(16);
    const partes = [
      livre.livre > 0
        ? `Livre para gastar até ${fmtDayMonth(lastDay(ym))}: **${fmtBRL(livre.livre)}**, cerca de **${fmtBRL(livre.porDia)}** por dia nos ${plural(livre.dias, 'dia', 'dias')} que faltam.`
        : livre.livre < 0
          ? `Sem folga para novos gastos: faltam **${fmtBRL(-livre.livre)}** ${paraQueFalta(livre)}.`
          : 'Sem folga para novos gastos neste mês.',
      livre.minimo ? `O menor saldo previsto é **${fmtBRL(livre.minimo.saldo)}**, no dia ${dayOf(livre.minimo.data)} (${weekday(livre.minimo.data)}).` : '',
    ];
    f.rico(partes.join(' ').trim());
  }
  f.espaco(16);
  if (!nada) {
    f.subtitulo('Saldo dia a dia', { reserva: 180, direita: livre.contasFora.length ? `sem ${livre.contasFora.join(', ')}` : undefined });
    f.graficoSaldo(serieDiaria(ym, { soDisponivel: true }), hoje, livre.margem || undefined);
    f.espaco(14);
  }
  f.subtitulo('Movimentação', { reserva: 90, direita: plural(movimentos.length, 'lançamento', 'lançamentos') });
  const colunas: Coluna[] = [
    { titulo: 'Data', larg: 36 }, { titulo: 'Descrição', larg: 186, quebra: true }, { titulo: 'Entrada', larg: 64, direita: true },
    { titulo: 'Saída', larg: 68, direita: true }, { titulo: 'Saldo', larg: 72, direita: true }, { titulo: '', larg: 11 }, { titulo: 'Situação', larg: LARG - 437 },
  ];
  const vazia: Celula = { t: '' };
  f.tabela(colunas, [
    [{ t: fmtDayMonth(firstDay(ym)), cor: C.suave }, { t: 'Saldo no início do mês', cor: C.suave }, vazia, vazia, saldo(r.inicio), vazia, vazia],
    ...linhas.map((l): Celula[] => l.situacao === 'saldo-inicial'
      ? [{ t: fmtDayMonth(l.data), cor: C.suave }, { t: l.descricao, fonte: 'forte' }, vazia, vazia, saldo(l.saldo), vazia, { t: 'saldo informado', cor: C.fraco }]
      : [
          { t: fmtDayMonth(l.data), cor: C.suave },
          { t: `${l.descricao}${l.parcela ? ` (${l.parcela})` : ''}`, extra: l.categoria ?? undefined },
          { t: l.valor > 0 ? fmtBRL(l.valor) : '', cor: C.verde },
          { t: l.valor < 0 ? menos(l.valor) : '' },
          saldo(l.saldo),
          vazia,
          l.situacao === 'pago'
            ? { t: l.tipo === 'entrada' ? 'recebido' : 'pago', cor: C.suave }
            : l.situacao === 'atrasado' ? { t: `atrasado ${fmtDayMonth(l.vencimentoOriginal)}`, cor: C.vermelho } : { t: 'previsto', cor: C.fraco },
        ]),
  ], { total: [{ t: '' }, { t: 'Total do mês' }, { t: fmtBRL(entradas), cor: C.verde }, { t: menos(saidas) }, saldo(r.fim), vazia, vazia] });

  const categorias = gastosPorCategoria(ym);
  if (categorias.length) {
    f.espaco(14);
    f.subtitulo('Gastos por categoria', { reserva: 80, direita: 'pago + o que ainda vence no mês' });
    f.barras(categorias.map((c) => ({
      nome: c.nome, cor: c.cor, valor: c.comprometido, parte: c.limite ? c.comprometido / c.limite : undefined,
      texto: `${fmtBRL(c.comprometido)}${c.limite ? ` de ${fmtBRL(c.limite)}` : ''}`, alerta: !!c.limite && c.comprometido > c.limite,
    })));
  }
  return { nome: `${safeFileName(`Extrato ${monthName(ym).toLowerCase()} ${ym.slice(0, 4)}`)}.pdf`, bytes: f.terminar(titulo, store.meta('nome'), store.meta('dono')) };
}

/** Todos os lançamentos do período, mês a mês. */
function extratoDosMeses(f: Folha, ano: number, periodo: Periodo) {
  const colunas: Coluna[] = [
    { titulo: 'Venc.', larg: 38 }, { titulo: 'Descrição', larg: 184, quebra: true }, { titulo: 'Seção', larg: 122, quebra: true },
    { titulo: 'Valor', larg: 74, direita: true }, { titulo: '', larg: 10 }, { titulo: 'Situação', larg: LARG - 428 },
  ];
  for (const m of extratoDoPeriodo(ano, periodo)) {
    if (!m.itens.length) continue;
    const valor = (l: (typeof m.itens)[number]) => (l.status === 'pago' ? l.valor_pago ?? 0 : l.valor_previsto);
    const soma = (tipo: string) => m.itens.filter((l) => l.tipo === tipo).reduce((s, l) => s + valor(l), 0);
    f.subtitulo(monthName(m.ym), { reserva: 80, direita: `entrou ${fmtBRL(soma('entrada'))} · saiu ${fmtBRL(soma('saida'))}` });
    f.tabela(colunas, m.itens.map((l): Celula[] => [
      { t: fmtDayMonth(l.vencimento), cor: C.suave },
      { t: `${l.descricao}${l.parcelas ? ` (${l.parcela}/${l.parcelas})` : ''}` },
      { t: l.secao_nome, cor: C.suave },
      l.tipo === 'entrada' ? { t: fmtBRL(valor(l)), cor: C.verde } : { t: menos(valor(l)) },
      { t: '' },
      l.status === 'pago'
        ? { t: `${l.tipo === 'entrada' ? 'recebido' : 'pago'} ${l.data_pagamento!.slice(0, 4) === l.vencimento.slice(0, 4) ? fmtDayMonth(l.data_pagamento!) : fmtDate(l.data_pagamento!)}`, cor: C.suave }
        : l.vencimento < todayISO() ? { t: 'em aberto', cor: C.vermelho } : { t: 'previsto', cor: C.fraco },
    ]), { tam: 8.5 });
    f.espaco(12);
  }
}

/** O relatório do ano (ou de um semestre), como na aba Memórias; ou só o extrato do período. */
export function pdfRelatorio(ano: number, periodo: Periodo, o: { comExtrato?: boolean; soExtrato?: boolean } = {}): Documento {
  const r = montarRelatorio(ano, periodo);
  const estado = estadoDoAno(ano);
  const t = r.totais;
  const f = new Folha();
  const titulo = o.soExtrato ? `Extrato de ${r.rotulo}` : periodo === 'ano' ? `Como foi o seu ${ano}` : `Como foi o ${r.rotulo}`;
  f.marca();
  f.pdf.texto(o.soExtrato ? 'Extrato' : 'Memórias', ESQ, f.y + 8, { fonte: 'forte', tam: 10, cor: '#0a9a5c' });
  f.espaco(13);
  f.titulo(titulo, 27);
  f.espaco(4);
  f.paragrafo(`${deQuem()}${estado === 'encerrado' ? ` · ano encerrado em ${fmtDate(encerradoEm(ano))}` : r.parcial ? ' · inclui o que ainda está previsto' : ''}`, { tam: 9.5, cor: C.suave });
  f.espaco(14);
  const nome = `${safeFileName(`${o.soExtrato ? 'Extrato' : 'Relatório'} ${r.rotulo}`)}.pdf`;
  const fim = () => ({ nome, bytes: f.terminar(o.soExtrato ? titulo : `Relatório de ${r.rotulo}`, store.meta('nome'), store.meta('dono')) });
  if (o.soExtrato) {
    extratoDosMeses(f, ano, periodo);
    return fim();
  }

  if (r.anotacaoAno) {
    const linhas = f.pdf.quebrar(`“${r.anotacaoAno}”`, LARG - 30, 'normal', 10.5);
    const h = linhas.length * 15 + 18;
    f.garantir(h);
    f.pdf.caixa(ESQ, f.y, LARG, h, { fundo: '#f1f8f4', raio: 8 });
    f.pdf.caixa(ESQ, f.y, 3.5, h, { fundo: C.folha });
    linhas.forEach((l, i) => f.pdf.texto(l, ESQ + 16, f.y + 20 + i * 15, { tam: 10.5, cor: C.texto }));
    f.espaco(h + 14);
  }
  const naoGasto = Math.round(Math.max(0, (t.entradas - t.gastos) / Math.max(1, t.entradas)) * 100);
  f.quadros([
    { r: 'Entrou', v: t.entradas, cor: C.verde },
    { r: 'Gastou', v: t.gastos },
    { r: 'Guardou em metas', v: t.guardado },
    { r: 'Sobrou', v: t.resultado < 0 ? menos(t.resultado) : t.resultado, cor: t.resultado < 0 ? C.vermelho : C.verde, destaque: true, d: t.taxaPoupanca !== null && naoGasto > 0 ? `${naoGasto}% da renda não foi gasta` : undefined },
  ]);
  f.espaco(16);
  const variou = t.saldoFim - t.saldoInicio;
  const { melhorMes, piorMes } = r.destaques;
  f.rico(
    `Você começou o período com **${fmtBRL(t.saldoInicio)}** e ${r.parcial ? 'deve terminar' : 'terminou'} com **${fmtBRL(t.saldoFim)}** nas contas (${variou >= 0 ? '+' : ''}${fmtBRL(variou)}).`
    + (melhorMes ? ` O melhor mês foi **${monthName(melhorMes.ym).toLowerCase()}** (${fmtBRL(melhorMes.resultado)}).` : '')
    + (piorMes && piorMes.resultado < 0 ? ` O mais apertado foi **${monthName(piorMes.ym).toLowerCase()}** (${fmtBRL(piorMes.resultado)}).` : ''),
    { tam: 10.5 },
  );
  f.espaco(14);
  if (r.porMes.length) {
    const w = (LARG - 24) / 2;
    f.garantir(180);
    f.pdf.texto('Entradas e saídas', ESQ, f.y + 10, { fonte: 'titulo', tam: 12, cor: C.titulo });
    [['saídas', '#e0716b'], ['entradas', '#2aa870']].reduce((x, [nome, cor]) => {
      const larg = f.pdf.texto(nome, x, f.y + 10, { tam: 8, cor: C.suave, alinhar: 'direita' });
      f.pdf.circulo(x - larg - 6, f.y + 7.2, 2.6, cor);
      return x - larg - 18;
    }, ESQ + w);
    f.pdf.texto('Saldo no fim de cada mês', ESQ + w + 24, f.y + 10, { fonte: 'titulo', tam: 12, cor: C.titulo });
    const meses = r.porMes.map((m) => m.ym);
    f.graficoMeses({ x: ESQ, y: f.y + 12, w, h: 150, meses, series: [{ valores: r.porMes.map((m) => m.entradas), cor: '#2aa870' }, { valores: r.porMes.map((m) => m.gastos + m.guardado), cor: '#e0716b' }] });
    f.graficoMeses({ x: ESQ + w + 24, y: f.y + 12, w, h: 150, meses, series: [{ valores: r.porMes.map((m) => m.saldoFim), cor: C.destaque }] });
    f.espaco(176);
    const col = (LARG - 126) / 5;
    f.tabela(
      [{ titulo: 'Mês', larg: 126 }, ...['Entrou', 'Gastou', 'Guardou', 'Resultado', 'Saldo no fim'].map((x) => ({ titulo: x, larg: col, direita: true }))],
      r.porMes.map((m): Celula[] => [
        { t: monthName(m.ym), extra: m.previsto ? '(previsto)' : undefined }, { t: fmtBRL(m.entradas) }, { t: fmtBRL(m.gastos) }, { t: fmtBRL(m.guardado) },
        { t: m.resultado < 0 ? menos(m.resultado) : fmtBRL(m.resultado), cor: m.resultado < 0 ? C.vermelho : C.texto }, saldo(m.saldoFim),
      ]),
    );
    f.paragrafo('Mês a mês, os valores contam no dia em que o dinheiro entrou ou saiu da conta, como no extrato do banco.', { tam: 8.5, cor: C.fraco });
  }

  // ---------- para onde foi ----------
  const emBarras = (itens: ItemValor[]) => itens.slice(0, 10).map((i) => ({ nome: i.nome, cor: i.cor, valor: i.total, texto: fmtBRL(i.total), pct: `${Math.round(i.pct * 100)}%` }));
  const nada = () => f.paragrafo('Nada lançado no período.', { tam: 9.5, cor: C.fraco });
  f.nova();
  f.parte('Para onde foi o dinheiro');
  f.paragrafo('Cada conta conta no mês a que pertence, mesmo se foi paga depois. As faturas de cartão aparecem abertas nas compras, cada uma na sua categoria. O que foi guardado em metas não entra aqui.', { tam: 9, cor: C.suave });
  f.espaco(8);
  if (r.categorias.length) {
    f.barras(emBarras(r.categorias));
    f.pdf.linha(ESQ, f.y + 1, DIR, f.y + 1, '#c5d2cd', 0.8);
    f.pdf.texto('Total', ESQ, f.y + 15, { fonte: 'forte', tam: 9.5 });
    f.pdf.texto(fmtBRL(r.categorias.reduce((s, c) => s + c.total, 0)), DIR - 34, f.y + 15, { fonte: 'forte', tam: 9.5, alinhar: 'direita' });
    f.espaco(24);
  } else nada();
  f.espaco(12);
  f.subtitulo('De onde veio');
  if (r.fontes.length) f.barras(emBarras(r.fontes));
  else nada();
  if (r.maiores.length) {
    f.espaco(16);
    f.subtitulo('Os maiores gastos', { reserva: 90 });
    f.tabela([{ titulo: '', larg: 66 }, { titulo: '', larg: 230, quebra: true }, { titulo: '', larg: 130 }, { titulo: '', larg: LARG - 426, direita: true }],
      r.maiores.map((m): Celula[] => [{ t: fmtDate(m.data), cor: C.suave }, { t: m.descricao }, { t: m.categoria, cor: C.suave }, { t: fmtBRL(m.valor), fonte: 'forte' }]), { semCabecalho: true });
  }
  if (r.variacoes.length) {
    f.espaco(12);
    f.subtitulo('O que mais cresceu', { reserva: 80 });
    f.tabela([{ titulo: 'Categoria', larg: 196 }, { titulo: 'Começo (por mês)', larg: 105, direita: true }, { titulo: 'Fim (por mês)', larg: 105, direita: true }, { titulo: 'Diferença', larg: LARG - 406, direita: true }],
      r.variacoes.map((v): Celula[] => [{ t: v.nome }, { t: fmtBRL(v.antes) }, { t: fmtBRL(v.depois) }, { t: `+${fmtBRL(v.delta)}`, cor: C.vermelho }]));
  }

  // ---------- cartões, financiamentos e metas ----------
  f.nova();
  f.parte('Cartões, financiamentos e metas');
  const item = (nomeItem: string, valor: string, detalhe: string, cor?: string) => {
    f.garantir(30);
    if (cor) f.pdf.circulo(ESQ + 3.5, f.y + 8, 3.5, cor);
    f.pdf.texto(f.pdf.encurtar(nomeItem, 300, 'forte', 10), ESQ + (cor ? 13 : 0), f.y + 11.5, { fonte: 'forte', tam: 10 });
    f.pdf.texto(valor, DIR, f.y + 11.5, { fonte: 'forte', tam: 10, alinhar: 'direita' });
    if (detalhe) f.pdf.texto(f.pdf.encurtar(detalhe, LARG - 13, 'normal', 8.5), ESQ + (cor ? 13 : 0), f.y + 23, { tam: 8.5, cor: C.suave });
    f.espaco(detalhe ? 29 : 18);
    f.pdf.linha(ESQ, f.y, DIR, f.y, '#e9efec', 0.6);
    f.espaco(4);
  };
  const vazio = (texto: string) => f.paragrafo(texto, { tam: 9.5, cor: C.fraco });
  f.subtitulo('Cartões');
  if (r.cartoes.length) {
    for (const c of r.cartoes) {
      item(c.nome, fmtBRL(c.total), [c.maior ? `maior fatura: ${monthShort(c.maior.ym)} (${fmtBRL(c.maior.valor)})` : '', c.assinaturasAno ? `assinaturas: ${fmtBRL(c.assinaturasAno)}` : ''].filter(Boolean).join(' · '), c.cor);
    }
  } else vazio('Nenhum cartão com faturas no período.');
  f.espaco(14);
  f.subtitulo('Financiamentos');
  if (r.financiamentos.length) {
    for (const x of r.financiamentos) item(x.nome, `${fmtBRL(x.pago)} pagos`, x.quitado ? 'quitado' : `faltam ${fmtBRL(x.restante)}${x.termina ? ` · termina em ${monthShort(x.termina)}` : ''}`);
  } else vazio('Nenhum financiamento no período.');
  f.espaco(14);
  f.subtitulo('Metas');
  if (r.metas.length) {
    for (const m of r.metas) {
      f.garantir(42);
      f.pdf.texto(f.pdf.encurtar(m.nome, 300, 'forte', 10), ESQ, f.y + 11.5, { fonte: 'forte', tam: 10 });
      f.pdf.texto(`${Math.round(m.pct * 100)}%`, DIR, f.y + 11.5, { fonte: 'forte', tam: 10, alinhar: 'direita' });
      f.pdf.caixa(ESQ, f.y + 18, LARG, 6.5, { fundo: '#ecf1ef', raio: 3.25 });
      if (m.pct > 0) f.pdf.caixa(ESQ, f.y + 18, Math.max(6.5, LARG * Math.min(1, m.pct)), 6.5, { fundo: C.folha, raio: 3.25 });
      f.pdf.texto(`${fmtBRL(m.guardadoPeriodo)} guardados no período · ${fmtBRL(m.total)} de ${fmtBRL(m.alvo)}`, ESQ, f.y + 36, { tam: 8.5, cor: C.suave });
      f.espaco(46);
    }
  } else vazio('Nenhuma meta criada.');
  f.espaco(10);
  f.subtitulo('Destaques');
  const d = r.destaques;
  const ponto = (texto: string) => {
    f.garantir(16);
    f.pdf.circulo(ESQ + 2.5, f.y + 7, 1.8, C.folha);
    f.rico(texto, { x: ESQ + 12, largura: LARG - 12, tam: 10 });
  };
  ponto(`Dias com a conta no vermelho: **${d.diasNoVermelho}**`);
  ponto(`Contas pagas com atraso: **${d.pagosComAtraso}**${d.jurosEMultas > 0 ? ` (${fmtBRL(d.jurosEMultas)} em juros e multas)` : ''}`);
  if (d.emAberto > 0) ponto(`Contas vencidas ainda em aberto: **${d.emAberto}**`);
  if (d.assinaturasAno > 0) ponto(`Assinaturas no cartão: **${fmtBRL(d.assinaturasAno)}**`);

  // ---------- o que melhorar ----------
  f.nova();
  f.parte(`O que melhorar ${noPeriodo(r.proximoRotulo)}`);
  for (const x of r.recomendacoes) {
    const linhas = f.pdf.quebrar(x.texto, LARG - 30, 'normal', 9.5);
    const h = 26 + linhas.length * 13.5 + (x.meta ? 21 : 4);
    f.garantir(h + 8);
    f.pdf.caixa(ESQ, f.y, LARG, h, { fundo: '#ffffff', borda: C.linha, raio: 9 });
    f.pdf.caixa(ESQ, f.y + 8, 3.5, h - 16, { fundo: C.folha, raio: 1.7 });
    f.pdf.texto(x.titulo, ESQ + 16, f.y + 19, { fonte: 'titulo', tam: 11.5, cor: C.titulo });
    linhas.forEach((l, i) => f.pdf.texto(l, ESQ + 16, f.y + 34 + i * 13.5, { tam: 9.5 }));
    if (x.meta) {
      const w = f.pdf.medir(x.meta, 'forte', 8.5) + 16;
      f.pdf.caixa(ESQ + 16, f.y + h - 21, w, 14, { fundo: '#e2f6eb', raio: 7 });
      f.pdf.texto(x.meta, ESQ + 24, f.y + h - 11, { fonte: 'forte', tam: 8.5, cor: C.verde });
    }
    f.espaco(h + 8);
  }
  f.espaco(10);
  f.subtitulo(`Plano para ${r.proximoRotulo}`);
  for (const p of r.plano) {
    const linhas = f.pdf.quebrar(p, LARG - 22, 'normal', 10);
    f.garantir(linhas.length * 14.5 + 4);
    f.pdf.caixa(ESQ + 0.5, f.y + 2, 10, 10, { borda: C.titulo, espessura: 1.2, raio: 2.5 });
    linhas.forEach((l, i) => f.pdf.texto(l, ESQ + 20, f.y + 10.5 + i * 14.5, { tam: 10 }));
    f.espaco(linhas.length * 14.5 + 5);
  }
  if (r.notas.length) {
    f.espaco(12);
    f.subtitulo('Suas anotações');
    for (const x of r.notas) {
      const linhas = f.pdf.quebrar(x.texto, LARG - 96, 'normal', 9.5);
      f.garantir(20);
      f.pdf.texto(monthName(x.ym), ESQ, f.y + 10, { fonte: 'forte', tam: 9.5 });
      for (const l of linhas) {
        f.garantir(14);
        f.pdf.texto(l, ESQ + 96, f.y + 10, { tam: 9.5 });
        f.espaco(13.5);
      }
      f.espaco(5);
    }
  }
  f.espaco(14);
  f.paragrafo('Recomendações feitas pelo Trifena a partir dos seus lançamentos. Não substituem a orientação de um profissional.', { tam: 8.5, cor: C.fraco });

  if (o.comExtrato) {
    f.nova();
    f.parte(`Extrato de ${r.rotulo}`);
    extratoDosMeses(f, ano, periodo);
  }
  return fim();
}
