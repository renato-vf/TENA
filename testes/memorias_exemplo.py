from playwright.sync_api import sync_playwright
out = str(__import__('pathlib').Path(__file__).with_name('saida'))
falhas=[]
def check(n,c,i=''):
    print(('OK   ' if c else 'FALHA')+' '+n+(f'  [{i}]' if i else ''))
    if not c: falhas.append(n)
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=__import__('os').environ.get('CHROME', '/usr/bin/google-chrome'), args=['--no-sandbox'])
    logs=[]
    for vp, nome in [({'width':1300,'height':900},'desk'),({'width':390,'height':844},'cel')]:
        ctx = b.new_context(viewport=vp, locale='pt-BR'); pg = ctx.new_page()
        pg.on('pageerror', lambda e: logs.append(f'PAGEERROR: {e}'))
        pg.on('console', lambda m: logs.append(f'{m.type}: {m.text}') if m.type=='error' else None)
        pg.goto('' + (__import__('pathlib').Path(__file__).resolve().parents[1] / 'dist' / 'index.html').as_uri() + ''); pg.wait_for_timeout(900)
        pg.evaluate("async () => { await window.__tena.file.abrirExemplo(); }"); pg.wait_for_timeout(800)
        pg.evaluate("() => window.dispatchEvent(new CustomEvent('tena:ir', { detail: 'memorias' }))")
        pg.wait_for_timeout(300)
        if pg.locator('.ano-card').count() == 0:
            if nome == 'cel':
                pg.get_by_label('Menu').first.click(); pg.wait_for_timeout(300)
            pg.locator('.nav-item', has_text='Memórias').first.click(); pg.wait_for_timeout(500)
        check(f'{nome}: exemplo mostra cartões de ano', pg.locator('.ano-card').count() >= 1, pg.locator('.ano-card').count())
        pg.screenshot(path=f'{out}/memex_{nome}_aba.png')
        pg.locator('.ano-card button', has_text='Relatório').first.click(); pg.wait_for_timeout(800)
        check(f'{nome}: relatório do exemplo abre', pg.locator('.rel-pagina').count() >= 3)
        pg.screenshot(path=f'{out}/memex_{nome}_rel.png', full_page=(nome=='cel'))
        sw = pg.evaluate("document.documentElement.scrollWidth"); check(f'{nome}: sem rolagem lateral', sw <= vp['width']+1, sw)
        ctx.close()
    print('\n'.join(logs) or 'sem erros no console')
    print('RESULTADO:', 'TUDO OK' if not falhas else f'{len(falhas)} FALHA(S)')
    b.close()
