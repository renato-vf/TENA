from playwright.sync_api import sync_playwright
falhas = []
def check(n, c, i=''):
    print(('OK   ' if c else 'FALHA') + ' ' + n + (f'  [{i}]' if i else ''))
    if not c: falhas.append(n)
URL = '' + (__import__('pathlib').Path(__file__).resolve().parents[1] / 'dist' / 'index.html').as_uri() + ''
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=__import__('os').environ.get('CHROME', '/usr/bin/google-chrome'), args=['--no-sandbox'])
    logs = []
    pg = b.new_page(viewport={'width': 1440, 'height': 900}, locale='pt-BR')
    pg.on('pageerror', lambda e: logs.append(f'PAGEERROR: {e}'))
    pg.on('console', lambda m: logs.append(m.text) if m.type == 'error' else None)
    pg.goto(URL); pg.wait_for_timeout(900)
    pg.evaluate("async () => { await window.__tena.file.abrirExemplo(); }"); pg.wait_for_timeout(1500)
    # busca rápida
    pg.keyboard.press('Control+k'); pg.wait_for_timeout(400)
    check('Ctrl+K abre a busca', pg.locator('.busca').count() == 1)
    pg.keyboard.type('agua'); pg.wait_for_timeout(300)
    itens = pg.locator('.busca-item').all_inner_texts()
    check('busca sem acento acha "Água" uma vez só', sum('Água' in t for t in itens) == 1, itens)
    pg.locator('.busca-item', has_text='Água').click(); pg.wait_for_timeout(500)
    check('escolher um lançamento abre o lançamento', pg.locator('.modal').count() == 1 and 'lançamento' in pg.locator('.modal-head').inner_text().lower())
    pg.keyboard.press('Escape'); pg.wait_for_timeout(300)
    pg.keyboard.press('/'); pg.keyboard.type('financ'); pg.keyboard.press('Enter'); pg.wait_for_timeout(900)
    check('"/" + Enter leva à tela', 'Financiamentos' in pg.locator('h1').first.inner_text())
    # Horizonte: teclado mostra o saldo do dia
    pg.locator('.sidebar .nav-item', has_text='Início').first.click(); pg.wait_for_timeout(800)
    pg.locator('.hz-grafico').focus(); pg.keyboard.press('ArrowRight'); pg.keyboard.press('ArrowRight'); pg.wait_for_timeout(300)
    bolha = pg.locator('.hz-bolha').inner_text()
    check('setas no Horizonte mostram o saldo do dia', 'R$' in bolha, bolha.replace('\n', ' | '))
    # troca de mês continua funcionando
    pg.locator('.sidebar .nav-item', has_text='Mês').first.click(); pg.wait_for_timeout(600)
    antes = pg.locator('.mes-titulo').inner_text()
    pg.get_by_label('Próximo mês').click(); pg.wait_for_timeout(700)
    check('troca de mês', pg.locator('.mes-titulo').inner_text() != antes and pg.locator('.mes-corpo').count() == 1)
    # celular: nada passa da largura da tela
    m = b.new_page(viewport={'width': 390, 'height': 844}, locale='pt-BR', is_mobile=True, has_touch=True)
    m.on('pageerror', lambda e: logs.append(f'PAGEERROR: {e}'))
    m.goto(URL); m.wait_for_timeout(900)
    m.evaluate("async () => { await window.__tena.file.abrirExemplo(); }"); m.wait_for_timeout(1000)
    for t in ['inicio', 'mes', 'extrato', 'cartoes', 'metas', 'financiamentos', 'memorias', 'ano', 'lancamentos', 'fixas', 'config']:
        m.evaluate(f"() => window.dispatchEvent(new CustomEvent('tena:ir', {{ detail: '{t}' }}))"); m.wait_for_timeout(700)
        sw = m.evaluate("document.documentElement.scrollWidth")
        check(f'celular sem rolagem lateral: {t}', sw <= 391, sw)
    print('\n'.join(logs) or 'sem erros no console')
    print('RESULTADO:', 'TUDO OK' if not falhas else f'{len(falhas)} FALHA(S): ' + ', '.join(falhas))
    b.close()
