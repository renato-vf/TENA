"""5.4: planilha recém-criada, sem nada lançado. É o que se vê no primeiro dia: nenhuma tela pode assustar
("Sem folga", "-R$ 0,00"), mostrar gráfico vazio ou espremer o texto. No computador e no celular."""
import sys
from playwright.sync_api import sync_playwright
from base import APP, CHROME

falhas = []
def check(n, c, i=''):
    print(('OK   ' if c else 'FALHA') + ' ' + n + (f'  [{i}]' if i != '' else ''))
    if not c: falhas.append(n)

URL = APP
TELAS = ['inicio', 'assistente', 'mes', 'extrato', 'cartoes', 'financiamentos', 'metas', 'memorias', 'ano', 'lancamentos', 'fixas', 'config']
RUINS = ['-R$ 0,00', '−R$ 0,00', 'NaN', 'undefined', 'Infinity', 'Sem folga', 'faltam R$ 0,00']
ESPREMIDO = """() => [...document.querySelectorAll('.main p, .main td, .main span, .main h3')].filter((e) => {
  if (!e.textContent.trim() || e.closest('.sr-only, svg') || e.querySelector('p, div, table')) return false;
  const r = e.getBoundingClientRect(); const lh = parseFloat(getComputedStyle(e).lineHeight) || 20;
  return r.width > 0 && r.width < 110 && r.height / lh >= 3.5; }).map((e) => e.textContent.trim().slice(0, 50))"""

with sync_playwright() as p:
    b = p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
    for nome, tela in {'computador': dict(viewport={'width': 1280, 'height': 900}), 'celular': dict(viewport={'width': 402, 'height': 812}, is_mobile=True, has_touch=True)}.items():
        ctx = b.new_context(locale='pt-BR', **tela); pg = ctx.new_page(); erros = []
        pg.on('pageerror', lambda e: erros.append(str(e))); pg.on('console', lambda m: m.type == 'error' and erros.append(m.text))
        pg.goto(URL); pg.wait_for_timeout(800)
        pg.evaluate("""() => { const d = new Date(); const ym = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
          return __tena.file.criarNovo({ nome: 'Vazia', dono: '', modelo: 'pessoal', inicio: ym + '-01', contaNome: 'Conta', saldoInicial: 0, fonte: 'normal', modo: 'completo' }); }""")
        pg.wait_for_timeout(700)
        ruins, apertados, largas = {}, {}, []
        for t in TELAS:
            pg.evaluate("(t) => window.dispatchEvent(new CustomEvent('tena:ir', { detail: t }))", t); pg.wait_for_timeout(450)
            texto = pg.inner_text('.main')
            r = [x for x in RUINS if x in texto or (x[0] in 'Sf' and x.lower() in texto.lower())]
            if r: ruins[t] = r
            e = pg.evaluate(ESPREMIDO)
            if e: apertados[t] = e
            if pg.evaluate('document.documentElement.scrollWidth > innerWidth'): largas.append(t)
            if t in ('extrato', 'ano'): check(f'{nome}: {t} sem gráfico vazio', pg.locator('.main svg[role="img"], .main .grafico').count() == 0)
            if t in ('cartoes', 'financiamentos', 'metas') and nome == 'celular':
                check(f'celular: {t} vazia tem um convite só', pg.locator('.page-head .btn:visible').count() == 0 and pg.locator('.vazio .btn.primary:visible').count() == 1)
        check(f'{nome}: nenhum aviso assustador nem número estranho', not ruins, ruins)
        check(f'{nome}: nenhum texto espremido', not apertados, apertados)
        check(f'{nome}: nada passa da largura da tela', not largas, largas)
        # o primeiro lançamento traz tudo de volta
        pg.evaluate("""() => { const o = __tena.ops, s = __tena.store; const d = new Date(); const iso = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
          o.criarLancamento({ descricao: 'Mercado', secao_id: s.value("SELECT id FROM secoes WHERE tipo = 'saida' AND sistema IS NULL ORDER BY ordem LIMIT 1"), categoria_id: null, conta_id: o.contaPadraoId(), valor: 12345, vencimento: iso, repetir: 'nao' }); }""")
        pg.evaluate("window.dispatchEvent(new CustomEvent('tena:ir', { detail: 'mes' }))"); pg.wait_for_timeout(500)
        check(f'{nome}: com um gasto sem saldo, o Mês avisa que falta', 'Sem folga' in pg.inner_text('.main'))
        pg.evaluate("window.dispatchEvent(new CustomEvent('tena:ir', { detail: 'ano' }))"); pg.wait_for_timeout(500)
        check(f'{nome}: e o Ano mostra os gráficos', pg.locator('.main svg[role="img"], .main .grafico').count() >= 1, pg.locator('.main svg[role="img"], .main .grafico').count())
        check(f'{nome}: nenhum erro', not erros, erros)
        ctx.close()
    b.close()

print(f'\nFALHAS: {falhas if falhas else "nenhuma"}')
sys.exit(1 if falhas else 0)
