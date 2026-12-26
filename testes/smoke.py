import sys
from playwright.sync_api import sync_playwright
url = '' + (__import__('pathlib').Path(__file__).resolve().parents[1] / 'dist' / 'index.html').as_uri() + ''
out = str(__import__('pathlib').Path(__file__).with_name('saida'))
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=__import__('os').environ.get('CHROME', '/usr/bin/google-chrome'), args=['--no-sandbox'])
    pg = b.new_page(viewport={'width': 1400, 'height': 900})
    logs = []
    pg.on('console', lambda m: logs.append(f'{m.type}: {m.text}') if m.type in ('error','warning') else None)
    pg.on('pageerror', lambda e: logs.append(f'PAGEERROR: {e}'))
    pg.goto(url)
    pg.wait_for_timeout(1200)
    pg.screenshot(path=f'{out}/01_welcome.png')
    pg.get_by_text('Ver um exemplo').click()
    pg.wait_for_timeout(1500)
    pg.screenshot(path=f'{out}/02_inicio.png', full_page=True)
    for nome, arq in [('Mês', '03_mes'), ('Cartões', '04_cartoes'), ('Financiamentos', '05_fin'), ('Metas', '06_metas'), ('Extrato do mês', '07_extrato'), ('Ano', '08_ano')]:
        pg.locator('.sidebar').get_by_text(nome, exact=True).click()
        pg.wait_for_timeout(800)
        pg.screenshot(path=f'{out}/{arq}.png', full_page=True)
    print('\n'.join(logs) or 'no console errors')
    b.close()
