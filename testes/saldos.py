"""5.0: os saldos guardados em memória (somas por dia) batem com a conta feita do zero no banco,
depois de cada tipo de mudança: criar, pagar, editar, excluir, desfazer, refazer, simular compra,
erro no meio de uma alteração, contas novas/arquivadas, salvar e anos de lançamentos."""
import sys
from playwright.sync_api import sync_playwright

falhas = []
def check(n, c, i=''):
    print(('OK   ' if c else 'FALHA') + ' ' + n + (f'  [{i}]' if i else ''))
    if not c: falhas.append(n)

URL = (__import__('pathlib').Path(__file__).resolve().parents[1] / 'dist' / 'index.html').as_uri()

# Conta de referência: as mesmas consultas da versão anterior, uma por dia, sem nada guardado.
REFERENCIA = r"""() => {
  const t = window.__tena, s = t.store, calc = t.calc;
  const SINAL = "CASE s.tipo WHEN 'entrada' THEN 1 ELSE -1 END";
  const DISP = "AND c.tipo NOT IN ('poupanca','investimento')";
  const base = (d, o) => Number(s.value(`SELECT COALESCE(SUM(c.saldo_inicial), 0) FROM contas c WHERE c.ativa = 1 AND c.data_inicial <= ? ${o.contaId ? 'AND c.id = ?' : ''} ${o.soDisponivel ? DISP : ''}`, o.contaId ? [d, o.contaId] : [d])) || 0;
  const pagos = (d, o) => Number(s.value(`SELECT COALESCE(SUM(${SINAL} * l.valor_pago), 0) FROM lancamentos l JOIN secoes s ON s.id = l.secao_id JOIN contas c ON c.id = l.conta_id
     WHERE l.status = 'pago' AND c.ativa = 1 AND l.data_pagamento < ? AND l.data_pagamento >= c.data_inicial ${o.contaId ? 'AND c.id = ?' : ''} ${o.soDisponivel ? DISP : ''}`, o.contaId ? [d, o.contaId] : [d])) || 0;
  const abertos = (d, o) => Number(s.value(`SELECT COALESCE(SUM(${SINAL} * l.valor_previsto), 0) FROM lancamentos l JOIN secoes s ON s.id = l.secao_id JOIN contas c ON c.id = l.conta_id
     WHERE l.status = 'aberto' AND c.ativa = 1 AND l.vencimento < ? AND l.vencimento >= c.data_inicial ${o.semEntradasAbertas ? "AND s.tipo = 'saida'" : ''} ${o.contaId ? 'AND c.id = ?' : ''} ${o.soDisponivel ? DISP : ''}`, o.contaId ? [d, o.contaId] : [d])) || 0;
  const mais1 = (iso) => { const [y, m, d] = iso.split('-').map(Number); const x = new Date(y, m - 1, d + 1); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
  const hoje = (() => { const x = new Date(); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; })();
  const refInicio = (d, o) => d <= hoje ? base(d, o) + pagos(d, o) : base(d, o) + pagos(d, o) + abertos(d, o);
  const refFim = (d, o) => { const p = mais1(d); const b = base(d, o) + pagos(p, o); return d < hoje ? b : b + abertos(p, o); };
  const refHoje = (contaId) => base(hoje, { contaId }) + pagos(mais1(hoje), { contaId });

  // Datas: uma por semana de 2023 a 2029, as bordas de cada conta e de cada lançamento recente, e hoje.
  const datas = new Set([hoje, mais1(hoje)]);
  for (let x = new Date(2023, 0, 1); x < new Date(2029, 11, 31); x.setDate(x.getDate() + 6)) datas.add(`${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`);
  for (const r of s.all('SELECT data_inicial AS d FROM contas')) if (r.d) { datas.add(r.d); datas.add(mais1(r.d)); }
  for (const r of s.all('SELECT DISTINCT vencimento AS d FROM lancamentos WHERE vencimento IS NOT NULL ORDER BY id DESC LIMIT 60')) { datas.add(r.d); datas.add(mais1(r.d)); }
  for (const r of s.all('SELECT DISTINCT data_pagamento AS d FROM lancamentos WHERE data_pagamento IS NOT NULL ORDER BY id DESC LIMIT 60')) { datas.add(r.d); datas.add(mais1(r.d)); }

  const opcoes = [{}, { soDisponivel: true }, { semEntradasAbertas: true }, { soDisponivel: true, semEntradasAbertas: true }];
  for (const c of s.all('SELECT id FROM contas')) { opcoes.push({ contaId: c.id }); opcoes.push({ contaId: c.id, semEntradasAbertas: true }); }

  let n = 0; const erros = [];
  for (const d of datas) for (const o of opcoes) {
    const a1 = calc.saldoInicioDoDia(d, o), r1 = refInicio(d, o);
    const a2 = calc.saldoFimDoDia(d, o), r2 = refFim(d, o);
    n += 2;
    if (a1 !== r1 && erros.length < 5) erros.push(`início ${d} ${JSON.stringify(o)}: ${a1} ≠ ${r1}`);
    if (a2 !== r2 && erros.length < 5) erros.push(`fim ${d} ${JSON.stringify(o)}: ${a2} ≠ ${r2}`);
  }
  for (const c of [undefined, ...s.all('SELECT id FROM contas').map((r) => r.id)]) {
    n++;
    if (calc.saldoHoje(c) !== refHoje(c) && erros.length < 5) erros.push(`hoje conta ${c}: ${calc.saldoHoje(c)} ≠ ${refHoje(c)}`);
  }
  return { n, erros };
}"""

def confere(pg, nome):
    r = pg.evaluate(REFERENCIA)
    check(f'{nome}: {r["n"]} saldos iguais à conta feita do zero', not r['erros'], '; '.join(r['erros']))

with sync_playwright() as p:
    b = p.chromium.launch(executable_path=__import__('os').environ.get('CHROME', '/usr/bin/google-chrome'), args=['--no-sandbox'])
    pg = b.new_page(viewport={'width': 1440, 'height': 900}, locale='pt-BR', reduced_motion='reduce')
    erros_pagina = []
    pg.on('pageerror', lambda e: erros_pagina.append(str(e)))
    pg.goto(URL); pg.wait_for_timeout(800)
    pg.evaluate("async () => { await window.__tena.file.abrirExemplo(); }"); pg.wait_for_timeout(700)
    confere(pg, 'planilha de exemplo')

    # Lê tudo uma vez (enche a memória) e então muda os dados de vários jeitos.
    pg.evaluate("() => window.__tena.calc.saldoFimDoDia('2027-06-30')")
    ids = pg.evaluate("""() => { const t = window.__tena, o = t.ops;
      const saida = t.store.value("SELECT id FROM secoes WHERE tipo = 'saida' AND sistema IS NULL ORDER BY ordem LIMIT 1");
      const entrada = t.store.value("SELECT id FROM secoes WHERE tipo = 'entrada' AND sistema IS NULL ORDER BY ordem LIMIT 1");
      const conta = o.contaPadraoId();
      const hoje = new Date(); const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const futuro = new Date(hoje); futuro.setDate(futuro.getDate() + 9);
      const passado = new Date(hoje); passado.setDate(passado.getDate() - 12);
      const a = o.criarLancamento({ descricao: 'Teste saída', secao_id: saida, categoria_id: null, conta_id: conta, valor: 12345, vencimento: iso(futuro), repetir: 'nao' });
      const b = o.criarLancamento({ descricao: 'Teste entrada', secao_id: entrada, categoria_id: null, conta_id: conta, valor: 54321, vencimento: iso(futuro), repetir: 'nao' });
      const c = o.criarLancamento({ descricao: 'Teste parcelado', secao_id: saida, categoria_id: null, conta_id: conta, valor: 10000, vencimento: iso(passado), repetir: 'parcelado', parcelas: 5 });
      return { a, b, c, futuro: iso(futuro), passado: iso(passado) }; }""")
    confere(pg, 'depois de criar lançamentos (à vista, entrada e parcelado)')

    pg.evaluate(f"() => window.__tena.ops.marcarPago({ids['a']}, true, 12000, '{ids['passado']}')")
    confere(pg, 'depois de pagar com outro valor e outra data')

    pg.evaluate(f"() => window.__tena.ops.editarLancamento({ids['b']}, {{ valor: 99999 }})")
    confere(pg, 'depois de editar o valor')

    pg.evaluate(f"() => window.__tena.ops.excluirLancamento({ids['c']}, 'este')")
    confere(pg, 'depois de excluir uma parcela')

    pg.evaluate("() => { window.__tena.store.undo(); window.__tena.store.undo(); }")
    confere(pg, 'depois de desfazer duas vezes')
    pg.evaluate("() => window.__tena.store.redo()")
    confere(pg, 'depois de refazer')

    antes = pg.evaluate("() => window.__tena.calc.saldoFimDoDia('2027-12-31')")
    sim = pg.evaluate(f"() => {{ const r = window.__tena.analise.simularCompra({{ valor: 250000, forma: 'conta', parcelas: 3, data: '{ids['futuro']}' }}); return [r.antes.fim, r.depois.fim]; }}")
    depois = pg.evaluate("() => window.__tena.calc.saldoFimDoDia('2027-12-31')")
    check('a simulação enxerga a compra (R$ 2.500 em 3 parcelas a menos no fim)', sim[0] - sim[1] == 3 * round(250000 / 3), f'{sim[0]} → {sim[1]}')
    check('simular compra não muda o saldo de verdade', antes == depois, f'{antes} → {depois}')
    confere(pg, 'depois de simular uma compra')

    falhou = pg.evaluate("""() => { const s = window.__tena.store; window.__tena.calc.saldoFimDoDia('2027-06-30');
      try { s.mutate(() => { s.run("UPDATE lancamentos SET valor_pago = valor_pago + 777 WHERE status = 'pago'"); window.__tena.calc.saldoFimDoDia('2027-06-30'); throw new Error('de propósito'); }); return false; }
      catch (e) { return String(e.message).includes('de propósito'); } }""")
    check('alteração com erro no meio é desfeita', falhou)
    confere(pg, 'depois de uma alteração que deu erro no meio')

    pg.evaluate("""() => { const o = window.__tena.ops;
      o.salvarConta({ nome: 'Poupança teste', tipo: 'poupanca', saldo_inicial: 300000, data_inicial: '2026-03-15', cor: '#0d9488' });
      const id = window.__tena.store.value("SELECT id FROM contas WHERE nome = 'Poupança teste'");
      const saida = window.__tena.store.value("SELECT id FROM secoes WHERE tipo = 'saida' AND sistema IS NULL ORDER BY ordem LIMIT 1");
      o.criarLancamento({ descricao: 'Na poupança', secao_id: saida, categoria_id: null, conta_id: id, valor: 5000, vencimento: '2026-03-10', repetir: 'nao', pago: true });
      o.criarLancamento({ descricao: 'Na poupança 2', secao_id: saida, categoria_id: null, conta_id: id, valor: 7000, vencimento: '2027-01-10', repetir: 'nao' }); }""")
    confere(pg, 'depois de criar uma poupança (com lançamento antes da data inicial)')

    pg.evaluate("""() => { const o = window.__tena.ops; const id = window.__tena.store.value("SELECT id FROM contas WHERE nome = 'Poupança teste'");
      o.salvarConta({ id, nome: 'Poupança teste', tipo: 'poupanca', saldo_inicial: 410000, data_inicial: '2026-01-02', cor: '#0d9488' }); }""")
    confere(pg, 'depois de mudar saldo e data inicial da conta')

    pg.evaluate("() => { const id = window.__tena.store.value(\"SELECT id FROM contas WHERE nome = 'Poupança teste'\"); window.__tena.ops.arquivarConta(id, false); }")
    confere(pg, 'depois de arquivar a conta')

    pg.evaluate("() => window.__tena.ops.garantirMes('2029-06')")
    confere(pg, 'depois de estender as contas fixas até 2029')

    pg.evaluate("() => window.__tena.store.exportBytes()")
    confere(pg, 'depois de gerar o arquivo para salvar')

    # Reabrir o arquivo a partir dos bytes: a memória não pode trazer números da planilha anterior.
    pg.evaluate("""async () => { const s = window.__tena.store; const bytes = s.exportBytes();
      window.__tena.calc.saldoFimDoDia('2027-06-30');
      await window.__tena.file.abrirExemplo();
      window.__tena.calc.saldoFimDoDia('2027-06-30'); }""")
    confere(pg, 'depois de abrir outra planilha')

    # Anos de uso: 150 meses de lançamentos copiados para trás.
    pg.evaluate("""() => { const s = window.__tena.store;
      const cols = s.all("PRAGMA table_info(lancamentos)").map(c => c.name).filter(c => c !== 'id');
      const sel = cols.map(c => c === 'vencimento' || c === 'data_pagamento' ? `CASE WHEN ${c} IS NULL THEN NULL ELSE date(${c}, '-' || ? || ' months') END` : c === 'competencia' ? "substr(date(vencimento, '-' || ? || ' months'), 1, 7)" : c);
      const n = sel.filter(x => x.includes('?')).length;
      s.mutate(() => { for (let k = 1; k <= 150; k++) s.run(`INSERT INTO lancamentos (${cols.join(',')}) SELECT ${sel.join(',')} FROM (SELECT * FROM lancamentos WHERE cartao_id IS NULL AND vencimento >= '2026-10-01' LIMIT 40)`, Array(n).fill(k)); }); }""")
    confere(pg, 'com anos de lançamentos')

    check('nenhum erro na página', not erros_pagina, '; '.join(erros_pagina[:3]))
    b.close()

print(f'\n{len(falhas)} falha(s)')
sys.exit(1 if falhas else 0)
