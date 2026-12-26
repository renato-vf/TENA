"""Navegador sem acesso direto a arquivos (como Firefox/Safari): salvar baixa o
arquivo, abrir usa o seletor de arquivo, e a recuperação de alterações funciona."""
import sys
from playwright.sync_api import sync_playwright

URL = '' + (__import__('pathlib').Path(__file__).resolve().parents[1] / 'dist' / 'index.html').as_uri() + ''
SHOTS = 'saida/shots'
SEM_FS = "delete window.showSaveFilePicker; delete window.showOpenFilePicker; window.showSaveFilePicker = undefined; window.showOpenFilePicker = undefined;"
erros = []
def check(c, msg):
    print(('OK   ' if c else 'FALHA') + ' ' + msg)
    if not c: erros.append(msg)

with sync_playwright() as p:
    b = p.chromium.launch(executable_path=__import__('os').environ.get('CHROME', '/usr/bin/google-chrome'), args=['--no-sandbox'])
    ctx = b.new_context(viewport={'width': 1280, 'height': 860}, accept_downloads=True, locale='pt-BR')
    ctx.add_init_script(SEM_FS)
    pg = ctx.new_page()
    logs = []
    pg.on('pageerror', lambda e: logs.append(f'PAGEERROR: {e}'))
    pg.on('console', lambda m: logs.append(f'{m.type}: {m.text}') if m.type == 'error' else None)
    pg.on('dialog', lambda d: d.accept())
    pg.goto(URL); pg.wait_for_timeout(700)
    check(pg.evaluate("typeof window.showSaveFilePicker") == 'undefined', 'simulando navegador sem acesso direto a arquivos')
    check(pg.get_by_text('neste navegador, salvar baixa uma cópia').is_visible(), 'tela inicial avisa sobre o navegador')

    # cria uma planilha no modo simples com letra grande
    pg.get_by_text('Criar nova planilha').click()
    pg.locator('#na-nome').fill('Finanças do pai')
    pg.get_by_role('button', name='Continuar').click()
    pg.get_by_text('Casa e família').click()
    pg.get_by_role('button', name='Continuar').click()
    pg.locator('#na-saldo').fill('2500')
    pg.get_by_role('button', name='Continuar').click()
    pg.get_by_role('radio', name='Grande', exact=True).click()
    pg.get_by_role('radio', name='Simples').click()
    pg.get_by_role('switch', name='Fazer o tutorial de primeiros passos').click()  # testa o caminho sem tutorial
    pg.get_by_role('button', name='Criar planilha').click()
    pg.wait_for_timeout(500)
    nav = pg.locator('.sidebar .nav-item').all_inner_texts()
    check('Lançamentos' not in nav and 'Ano' not in nav, f'modo simples esconde telas avançadas: {nav}')
    check(pg.evaluate("document.documentElement.dataset.fonte") == 'grande', 'letra grande aplicada')
    pg.locator('.sidebar').get_by_text('Mês', exact=True).click()
    pg.get_by_role('button', name='Adicionar em Contas da casa').click()
    linha = pg.locator('.add-row')
    linha.get_by_label('Descrição').fill('Conta de luz')
    linha.get_by_label('Valor').fill('210,50')
    linha.get_by_label('Dia do vencimento').fill('28')
    linha.get_by_label('todo mês').check()
    linha.get_by_role('button', name='Adicionar').click()
    pg.wait_for_timeout(300)
    pg.screenshot(path=f'{SHOTS}/20_simples_grande.png', full_page=True)

    # salvar = download
    with pg.expect_download() as dl:
        pg.keyboard.press('Control+s')
    d = dl.value
    caminho = 'saida/baixado.tena'
    d.save_as(caminho)
    check(d.suggested_filename == 'Finanças do pai.tena', f'arquivo baixado com o nome da planilha ({d.suggested_filename})')
    check(open(caminho, 'rb').read(15) == b'SQLite format 3', 'arquivo baixado é uma planilha válida')
    check(pg.evaluate("__tena.store.dirty") is False, 'depois de baixar, marcado como salvo')

    # alteração sem salvar + recarregar = recuperação
    linha = pg.locator('.add-row')
    if not linha.count():
        pg.get_by_role('button', name='Adicionar em Contas da casa').click()
        linha = pg.locator('.add-row')
    linha.get_by_label('Descrição').fill('Água')
    linha.get_by_label('Valor').fill('95')
    linha.get_by_label('Dia do vencimento').fill('22')
    linha.get_by_role('button', name='Adicionar').click()
    pg.wait_for_timeout(1500)
    pg.reload()
    pg.wait_for_timeout(1200)
    check(pg.get_by_text('Há alterações não salvas de').is_visible(), 'oferece recuperar as alterações não salvas')
    pg.get_by_role('button', name='Recuperar').click()
    pg.wait_for_timeout(800)
    n = pg.evaluate("__tena.store.value(\"SELECT count(*) FROM lancamentos WHERE descricao='Água'\")")
    check(n >= 1, f'a conta de Água (não salva) foi recuperada ({n})')
    pg.screenshot(path=f'{SHOTS}/21_recuperado.png')

    # fechar sem salvar → descartar; abrir pelo seletor de arquivo
    pg.get_by_role('button', name='Arquivo', exact=True).click()
    pg.get_by_role('menuitem', name='Fechar planilha').click()
    pg.get_by_text('Continuar sem salvar').click()
    pg.wait_for_timeout(500)
    with pg.expect_file_chooser() as fc:
        pg.get_by_text('Abrir planilha').click()
    fc.value.set_files(caminho)
    pg.wait_for_timeout(1000)
    check(pg.evaluate("__tena.store.meta('nome')") == 'Finanças do pai', 'abriu o arquivo baixado pelo seletor')
    luz = pg.evaluate("__tena.store.value(\"SELECT count(*) FROM lancamentos WHERE descricao='Conta de luz'\")")
    check(luz > 12, f'conta fixa de luz veio com os meses futuros ({luz})')

    # tema escuro
    pg.evaluate("__tena.ops.setPreferencias({tema: 'escuro', modo: 'completo', fonte: 'normal'})")
    pg.wait_for_timeout(300)
    pg.locator('.sidebar').get_by_text('Início', exact=True).click()
    pg.wait_for_timeout(300)
    pg.screenshot(path=f'{SHOTS}/22_escuro.png', full_page=True)
    print('Console:', logs or 'sem erros')
    b.close()
print('\nRESULTADO:', 'TUDO OK' if not erros else f'{len(erros)} falha(s)')
sys.exit(1 if erros else 0)
