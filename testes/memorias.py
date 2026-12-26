from playwright.sync_api import sync_playwright
out = str(__import__('pathlib').Path(__file__).with_name('saida'))
falhas = []
def check(nome, cond, info=''):
    print(('OK   ' if cond else 'FALHA') + ' ' + nome + (f'  [{info}]' if info else ''))
    if not cond: falhas.append(nome)
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=__import__('os').environ.get('CHROME', '/usr/bin/google-chrome'), args=['--no-sandbox'])
    ctx = b.new_context(viewport={'width': 1300, 'height': 900}, locale='pt-BR')
    pg = ctx.new_page()
    logs = []
    pg.on('pageerror', lambda e: logs.append(f'PAGEERROR: {e}'))
    pg.on('console', lambda m: logs.append(f'{m.type}: {m.text}') if m.type == 'error' else None)
    pg.goto('' + (__import__('pathlib').Path(__file__).resolve().parents[1] / 'dist' / 'index.html').as_uri() + ''); pg.wait_for_timeout(900)
    r = pg.evaluate("""async () => {
      const t = window.__tena;
      await t.file.criarNovo({ nome: 'Historico', dono: 'Ana', modelo: 'pessoal', inicio: '2025-06-01', contaNome: 'Conta', saldoInicial: 300000, fonte: 'normal', modo: 'completo' });
      const ent = t.store.value("SELECT id FROM secoes WHERE tipo='entrada' ORDER BY ordem LIMIT 1");
      const sai = t.store.value("SELECT id FROM secoes WHERE tipo='saida' ORDER BY ordem LIMIT 1");
      const cat = (n) => t.store.value('SELECT id FROM categorias WHERE nome = ?', [n]) ?? null;
      t.ops.criarLancamento({ descricao: 'Salário', secao_id: ent, categoria_id: cat('Salário'), conta_id: null, valor: 500000, vencimento: '2025-06-05', repetir: 'mensal' });
      t.ops.criarLancamento({ descricao: 'Aluguel', secao_id: sai, categoria_id: cat('Moradia'), conta_id: null, valor: 180000, vencimento: '2025-06-10', repetir: 'mensal' });
      t.ops.criarLancamento({ descricao: 'Mercado', secao_id: sai, categoria_id: cat('Alimentação'), conta_id: null, valor: 90000, vencimento: '2025-06-08', repetir: 'mensal' });
      t.ops.criarLancamento({ descricao: 'Viagem', secao_id: sai, categoria_id: cat('Lazer'), conta_id: null, valor: 250000, vencimento: '2025-11-20', repetir: 'nao' });
      // paga quase tudo de 2025 (deixa o aluguel de dezembro em aberto)
      t.store.mutate(() => t.store.run("UPDATE lancamentos SET status='pago', valor_pago=valor_previsto, data_pagamento=vencimento WHERE vencimento < '2026-12-01' AND NOT (descricao='Aluguel' AND competencia='2025-12')"));
      t.anos.salvarNota('2025-11', 'Viagem para a praia com a família.');
      return { auto: t.anos.encerrarAutomaticamente(), estado: t.anos.estadoDoAno(2025), proximo: t.anos.proximoAEncerrar(), pend: t.anos.pendentesDoAno(2025).length };
    }""")
    check('planilha criada agora começando em 2025: não encerra sozinha', r['auto'] == [] and r['estado'] == 'pronto-para-encerrar' and r['proximo'] == 2025, r)
    pg.locator('.sidebar .nav-item', has_text='Início').first.click(); pg.wait_for_timeout(400)
    check('aviso de fim de ano no Início', pg.locator('text=2025 terminou!').count() == 1)
    pg.get_by_role('button', name='Encerrar 2025').click(); pg.wait_for_timeout(300)
    pg.screenshot(path=f'{out}/mem_fechamento.png')
    pg.locator('#fe-texto').fill('Ano de mudança: casa nova e muito trabalho.')
    pg.get_by_role('switch').last.click()
    pg.get_by_role('dialog').get_by_role('button', name='Encerrar 2025').click(); pg.wait_for_timeout(1200)
    check('depois de encerrar abre o relatório do ano', pg.locator('text=Como foi o seu 2025').count() == 1)
    pg.screenshot(path=f'{out}/mem_relatorio.png', full_page=True)
    r = pg.evaluate("""() => {
      const t = window.__tena; const s = t.store;
      const id = s.value("SELECT id FROM lancamentos WHERE descricao='Mercado' AND competencia='2025-08'");
      const antes = s.value('SELECT valor_previsto FROM lancamentos WHERE id = ?', [id]);
      t.ops.editarLancamento(id, { valor_previsto: 1 });
      const depois = s.value('SELECT valor_previsto FROM lancamentos WHERE id = ?', [id]);
      const sec = s.value("SELECT id FROM secoes WHERE tipo='saida' ORDER BY ordem LIMIT 1");
      const novo = t.ops.criarLancamento({ descricao: 'Esquecido', secao_id: sec, categoria_id: null, conta_id: null, valor: 1000, vencimento: '2025-12-20', repetir: 'nao' });
      const nEsq = s.value("SELECT count(*) FROM lancamentos WHERE descricao='Esquecido'");
      // pagamento atrasado de uma conta de 2025: permitido, com a data de hoje
      const alug = s.value("SELECT id FROM lancamentos WHERE descricao='Aluguel' AND competencia='2025-12'");
      t.ops.marcarPago(alug, true);
      const pago = s.get('SELECT status, data_pagamento FROM lancamentos WHERE id = ?', [alug]);
      // contas fixas continuam: editar daqui pra frente não mexe em 2025
      const rec = s.value("SELECT recorrencia_id FROM lancamentos WHERE descricao='Aluguel' LIMIT 1");
      const r0 = t.ops.getRec(rec);
      t.ops.editarRecorrencia(rec, { descricao: 'Aluguel', secao_id: r0.secao_id, categoria_id: r0.categoria_id, conta_id: r0.conta_id, valor: 200000, dia: 10, fim: null, parcelas: null, observacao: '' }, '2025-01');
      const v2025 = s.value("SELECT valor_previsto FROM lancamentos WHERE descricao='Aluguel' AND competencia='2025-09'");
      const v2027 = s.value("SELECT valor_previsto FROM lancamentos WHERE descricao='Aluguel' AND competencia='2027-03'");
      // nota de 2025 travada
      t.anos.salvarNota('2025-10', 'tentativa');
      const nota = t.anos.nota('2025-10');
      const rel = t.relatorio.montarRelatorio(2025, 'ano');
      return { antes, depois, nEsq, pago, v2025, v2027, nota, rel: { meses: rel.meses.length, entradas: rel.totais.entradas, gastos: rel.totais.gastos, recs: rel.recomendacoes.map(x => x.titulo), plano: rel.plano.length, notas: rel.notas, anot: rel.anotacaoAno, cats: rel.categorias.map(c => c.nome) } };
    }""")
    check('ano encerrado não aceita edição', r['antes'] == r['depois'] == 90000, (r['antes'], r['depois']))
    check('ano encerrado não aceita lançamento novo', r['nEsq'] == 0, r['nEsq'])
    check('conta em aberto de 2025 pode ser paga hoje', r['pago']['status'] == 'pago' and r['pago']['data_pagamento'] > '2025-12-31', r['pago'])
    check('mudar conta fixa não altera 2025', r['v2025'] == 180000 and r['v2027'] == 200000, (r['v2025'], r['v2027']))
    check('anotação de 2025 travada', r['nota'] == '', r['nota'])
    check('relatório de 2025 com totais, plano e anotações', r['rel']['meses'] == 7 and r['rel']['entradas'] == 3500000 and r['rel']['plano'] >= 1
          and r['rel']['notas'][0]['texto'].startswith('Viagem') and r['rel']['anot'].startswith('Ano de mudança'), r['rel'])
    # PDF do relatório com extrato
    pg.get_by_role('switch', name='Incluir o extrato completo').click(); pg.wait_for_timeout(500)
    pg.emulate_media(media='print')
    pg.pdf(path=out + '/relatorio_2025.pdf', format='A4', print_background=True, margin={'top': '14mm', 'bottom': '14mm', 'left': '14mm', 'right': '14mm'})
    pg.emulate_media(media='screen')
    # Mês de 2025: somente leitura
    pg.evaluate("window.__tena.store.emit()")
    pg.locator('.sidebar .nav-item', has_text='Mês').first.click(); pg.wait_for_timeout(300)
    for _ in range(17):
        pg.get_by_label('Mês anterior').click(); pg.wait_for_timeout(60)
    pg.wait_for_timeout(300)
    check('mês de 2025 mostra aviso de somente leitura', pg.locator('text=está encerrado: este mês é só para consulta').count() == 1, pg.locator('.mes-titulo').inner_text())
    check('sem botão de novo lançamento nem campos editáveis', pg.locator('.content').get_by_role('button', name='Novo lançamento').count() == 0 and pg.locator('.cell-edit').count() == 0)
    pg.screenshot(path=f'{out}/mem_mes2025.png')
    # Memórias: cartões dos anos
    pg.locator('.sidebar .nav-item', has_text='Memórias').first.click(); pg.wait_for_timeout(500)
    pg.screenshot(path=f'{out}/mem_aba.png')
    check('aba Memórias lista 2026 e 2025 (encerrado)', pg.locator('.ano-card').count() == 2 and pg.locator('.ano-card.encerrado').count() == 1)
    # reabrir e encerrar automático
    r = pg.evaluate("""() => { const t = window.__tena; t.anos.reabrirAno(2025); const e1 = t.anos.estadoDoAno(2025);
      t.store.mutate(() => t.store.setMeta('criado_em', '2025-06-01 10:00:00')); const auto = t.anos.encerrarAutomaticamente(); return { e1, auto, e2: t.anos.estadoDoAno(2025) }; }""")
    check('reabrir e encerramento automático depois de janeiro', r['e1'] == 'pronto-para-encerrar' and r['auto'] == [2025] and r['e2'] == 'encerrado', r)
    print('\n'.join(logs) or 'sem erros no console')
    print('RESULTADO:', 'TUDO OK' if not falhas else f'{len(falhas)} FALHA(S): ' + ', '.join(falhas))
    b.close()
