from playwright.sync_api import sync_playwright
out = str(__import__('pathlib').Path(__file__).with_name('saida'))
falhas = []
def check(nome, cond, info=''):
    print(('OK   ' if cond else 'FALHA') + ' ' + nome + (f'  [{info}]' if info else ''))
    if not cond: falhas.append(nome)
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=__import__('os').environ.get('CHROME', '/usr/bin/google-chrome'), args=['--no-sandbox'])
    pg = b.new_page(viewport={'width': 1300, 'height': 900})
    logs = []
    pg.on('pageerror', lambda e: logs.append(f'PAGEERROR: {e}'))
    pg.on('console', lambda m: logs.append(f'{m.type}: {m.text}') if m.type == 'error' else None)
    pg.goto('' + (__import__('pathlib').Path(__file__).resolve().parents[1] / 'dist' / 'index.html').as_uri() + ''); pg.wait_for_timeout(900)
    pg.get_by_text('Criar nova planilha').click()
    pg.locator('#na-nome').fill('Finanças do pai')
    pg.locator('#na-dono').fill('Ana')
    for _ in range(3): pg.get_by_role('dialog').get_by_role('button', name='Continuar').click(); pg.wait_for_timeout(150)
    pg.screenshot(path=f'{out}/50_wizard_tutorial.png')
    check('opção do tutorial ligada no assistente', pg.get_by_role('switch').first.get_attribute('aria-checked') == 'true')
    pg.get_by_role('dialog').get_by_role('button', name='Criar planilha').click(); pg.wait_for_timeout(800)
    check('tutorial abre sozinho', pg.locator('text=Primeiros passos').count() >= 1)
    pg.screenshot(path=f'{out}/51_tut_inicio.png')
    pg.get_by_role('dialog').get_by_role('button', name='Começar', exact=True).click(); pg.wait_for_timeout(200)
    # contas
    pg.get_by_role('dialog').get_by_role('button', name='Adicionar conta').click()
    pg.get_by_label('Nome da conta').nth(1).fill('Poupança')
    pg.get_by_label('Saldo de Poupança').fill('1500')
    pg.get_by_label('Saldo de Conta principal').fill('2300')
    pg.screenshot(path=f'{out}/52_tut_contas.png')
    pg.get_by_role('dialog').get_by_role('button', name='Salvar e continuar').click(); pg.wait_for_timeout(250)
    # entradas
    pg.get_by_label('Valor de Salário').fill('5200')
    pg.get_by_role('dialog').get_by_role('button', name='Aposentadoria').click()
    pg.get_by_label('Valor de Aposentadoria').fill('1800')
    pg.get_by_label('Dia de Aposentadoria').select_option('25')
    pg.screenshot(path=f'{out}/53_tut_entradas.png')
    pg.get_by_role('dialog').get_by_role('button', name='Salvar e continuar').click(); pg.wait_for_timeout(250)
    # fixas
    for nome, valor, dia in [('Aluguel', '1500', '10'), ('Luz', '180', '15'), ('Internet', '120', '20'), ('Mercado', '900', '8')]:
        pg.locator('.chip-add', has_text=nome).click()
        pg.get_by_label(f'Valor de {nome}').fill(valor)
        pg.get_by_label(f'Dia de {nome}').select_option(dia)
    pg.screenshot(path=f'{out}/54_tut_fixas.png')
    pg.get_by_role('dialog').get_by_role('button', name='Salvar e continuar').click(); pg.wait_for_timeout(250)
    # cartões
    pg.locator('#tu-cc-nome').fill('Nubank')
    pg.locator('#tu-cc-fech').select_option('3'); pg.locator('#tu-cc-venc').select_option('10')
    pg.locator('#tu-cc-lim').fill('4000'); pg.locator('#tu-cc-fat').fill('850')
    pg.screenshot(path=f'{out}/55_tut_cartoes.png')
    pg.get_by_role('dialog').get_by_role('button', name='Salvar e continuar').click(); pg.wait_for_timeout(250)
    # financiamentos
    pg.locator('#tu-fi-nome').fill('Carro'); pg.locator('#tu-fi-parc').fill('1000')
    pg.locator('#tu-fi-total').fill('30'); pg.locator('#tu-fi-pagas').fill('12'); pg.locator('#tu-fi-real').fill('15000')
    pg.get_by_role('dialog').get_by_role('button', name='Salvar e continuar').click(); pg.wait_for_timeout(250)
    # reserva
    pg.screenshot(path=f'{out}/56_tut_reserva.png')
    pg.get_by_role('dialog').get_by_role('button', name='Salvar e continuar').click(); pg.wait_for_timeout(300)
    pg.screenshot(path=f'{out}/57_tut_fim.png')
    d = pg.evaluate("""(() => { const t = window.__tena; const s = t.store;
      return { contas: s.all('SELECT nome, tipo, saldo_inicial FROM contas ORDER BY id'), recs: s.all('SELECT descricao, valor, dia FROM recorrencias WHERE meta_id IS NULL ORDER BY id'),
        cartoes: s.all('SELECT nome, limite FROM cartoes'), compras: s.all('SELECT descricao, valor, primeira_fatura FROM compras'), fin: s.all('SELECT nome, parcelas, pagas_antes, saldo_real FROM financiamentos'),
        metas: s.all('SELECT nome, alvo, reserva FROM metas'), tutorial: s.value("SELECT valor FROM meta WHERE chave='tutorial'"), feitos: s.value("SELECT valor FROM meta WHERE chave='tutorial_feitos'"),
        parcelas: s.value('SELECT count(*) FROM lancamentos WHERE financiamento_id IS NOT NULL') }; })()""")
    check('contas cadastradas com saldo', [c['nome'] for c in d['contas']] == ['Conta principal', 'Poupança'] and d['contas'][1]['tipo'] == 'poupanca' and d['contas'][0]['saldo_inicial'] == 230000, d['contas'])
    check('entradas e contas fixas viram recorrências', len(d['recs']) == 6 and {'Salário', 'Aposentadoria', 'Aluguel', 'Luz', 'Internet', 'Mercado'} == {r['descricao'] for r in d['recs']}, d['recs'])
    check('cartão com a fatura atual', d['cartoes'][0]['nome'] == 'Nubank' and d['compras'][0]['valor'] == 85000, (d['cartoes'], d['compras']))
    check('financiamento com valor real', d['fin'][0]['saldo_real'] == 1500000 and d['parcelas'] == 18, (d['fin'], d['parcelas']))
    check('reserva de emergência criada', len(d['metas']) == 1 and d['metas'][0]['reserva'] == 1 and d['metas'][0]['alvo'] > 0, d['metas'])
    check('passos marcados como feitos', set(d['feitos'].split(',')) == {'contas', 'entradas', 'fixas', 'cartoes', 'financiamentos', 'reserva'}, d['feitos'])
    # fecha pelo X (sem salvar): volta ao Início, tutorial concluído
    pg.locator('.modal-head button').first.click(); pg.wait_for_timeout(500)
    st = pg.evaluate("window.__tena.store.value(\"SELECT valor FROM meta WHERE chave='tutorial'\")")
    check('fim marca o tutorial como concluído', st == 'concluido', st)
    pg.keyboard.press('Escape'); pg.wait_for_timeout(300)
    pg.screenshot(path=f'{out}/58_inicio_depois.png', full_page=True)
    # reabrir pelo Como usar
    pg.locator('.sidebar').get_by_text('Como usar', exact=True).click()
    pg.get_by_role('dialog').get_by_role('button', name='Abrir o tutorial de primeiros passos').click(); pg.wait_for_timeout(300)
    check('reabre pelo Como usar', pg.locator('.tut-trilha').count() == 1)
    pg.get_by_role('dialog').get_by_role('button', name='Agora não').click(); pg.wait_for_timeout(200)
    # planilha nova sem tutorial: checklist não aparece; com pulos: checklist aparece
    print('\n'.join(logs) or 'sem erros no console')
    print('RESULTADO:', 'TUDO OK' if not falhas else f'{len(falhas)} FALHA(S): ' + ', '.join(falhas))
    b.close()
