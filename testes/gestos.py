"""5.4: o celular do jeito do iPhone. Voltar arrastando da borda, puxar as janelas para baixo, o botão Menu,
bordas limpas e tamanho da letra na hora. Toques de verdade (fone.py)."""
import io, sys
from datetime import date
from PIL import Image
from playwright.sync_api import sync_playwright
from fone import Fone, servir
from base import APP_IPHONE, CHROME, SAIDA

falhas = []
def check(n, c, i=''):
    print(('OK   ' if c else 'FALHA') + ' ' + n + (f'  [{i}]' if i != '' else ''))
    if not c: falhas.append(n)

URL, _ = servir(APP_IPHONE, 8771)
NOMES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro']
MES, SEGUINTE = NOMES[date.today().month - 1], NOMES[date.today().month % 12]

with sync_playwright() as p:
    b = p.chromium.launch(executable_path=CHROME, args=['--no-sandbox', '--overscroll-history-navigation=0'])
    f = Fone(b, URL)
    f.ev('window.__tena.file.abrirExemplo()'); f.espera(900)

    # ---------- o botão Menu no lugar da barra de atalhos ----------
    check('sem a barra de atalhos', f.pg.locator('.sidebar').count() == 0 and f.pg.locator('.doca-menu').is_visible())
    f.tocar_em('.doca-menu')
    telas = [t.strip() for t in f.pg.locator('.painel-telas button').all_inner_texts()]
    check('o menu tem todas as telas', len(telas) == 12 and telas[0] == 'Início' and 'Configurações' in telas, telas)
    check('o menu tem as ações da planilha', {'Enviar cópia', 'Importar', 'Excel', 'Extrato em PDF', 'Como usar'} <= {t.strip() for t in f.pg.locator('.painel-acoes button').all_inner_texts()})
    check('nenhum nome do menu quebra no meio da palavra', f.ev("[...document.querySelectorAll('.painel-telas button span')].every((e) => e.getClientRects().length && e.scrollWidth <= e.clientWidth + 1 && e.getBoundingClientRect().height < 40)"))
    f.tocar(200, 40)
    check('tocar fora fecha o menu', f.pg.locator('.painel:visible').count() == 0)
    check('e não aciona o que estava embaixo', f.pg.locator('.overlay').count() == 0 and f.titulo().startswith('Olá'), f.titulo())
    f.tocar_em('.doca-menu')
    x, y = f.meio('.painel-topo')
    f.arrastar(x, y, x, y + 260)
    check('puxar o menu para baixo fecha', f.pg.locator('.painel:not(.saindo *)').count() == 0)
    f.tocar_em('.doca-menu'); f.voltar()
    check('o gesto de voltar também fecha o menu, sem sair da tela', f.pg.locator('.painel').count() == 0 and f.titulo().startswith('Olá'))

    # ---------- voltar pela borda ----------
    check('no Início não há para onde voltar', f.pg.locator('.topbar-volta').count() == 0)
    f.voltar()
    check('arrastar no Início não faz nada', f.titulo().startswith('Olá'))
    f.ev("localStorage.removeItem('tena:dica-voltar')"); f.ev('window.scrollTo(0, 620)'); f.espera(200)
    f.tocar_em('.doca-menu')
    check('abrir o menu não tira a página do lugar', f.rolagem() == 620, f.rolagem())
    f.tocar_em('.painel-telas button:has-text("Mês")', espera=600)
    check('abriu o Mês pelo menu, no começo da página', MES in f.titulo() and f.rolagem() == 0, (f.titulo(), f.rolagem()))
    dica = f.pg.locator('.toast', has_text='arraste da borda')
    f.espera(900)
    check('na primeira vez, uma dica conta do gesto', dica.count() == 1)
    # o dedo carrega a tela: no meio do caminho, a de antes aparece por baixo
    f.arrastar(4, 420, 200, 424, soltar=False)
    m = f.ev("""(() => { const c = document.querySelector('.main > .content').getBoundingClientRect(); const s = document.querySelector('.volta-sob');
      return { x: Math.round(c.left), foto: !!s && s.textContent.includes('Livre para gastar'), sob: s && Math.round(s.getBoundingClientRect().left), voltando: document.documentElement.classList.contains('voltando') }; })()""")
    check('a tela acompanha o dedo', 185 <= m['x'] <= 205 and m['voltando'], m)
    check('a tela anterior aparece por baixo, chegando com atraso', m['foto'] and -120 < m['sob'] < 0, m)
    f.soltar()
    check('passou de um terço: voltou para o Início', f.titulo().startswith('Olá'), f.titulo())
    check('e na mesma altura da página', abs(f.rolagem() - 620) <= 2, f.rolagem())
    check('sem restos da animação', f.ev("!document.querySelector('.volta-sob, .volta-folha, .volta-escuro') && !document.documentElement.classList.contains('voltando') && !document.querySelector('.main > .content').style.transform"))

    f.menu('Extrato do mês')
    f.arrastar(4, 420, 80, 424, ms=500, parar=240)
    check('soltar no começo, parado, desiste', MES in f.titulo() and f.ev("getComputedStyle(document.querySelector('.main > .content')).transform") == 'none', f.titulo())
    f.arrastar(4, 420, 110, 424, ms=30, passos=3)
    check('um movimento curto e rápido volta', f.titulo().startswith('Olá'), f.titulo())
    f.menu('Extrato do mês')
    f.arrastar(140, 420, 380, 430)
    check('arrastar pelo meio da tela não volta', MES in f.titulo())
    f.arrastar(6, 640, 20, 240, espera=900)
    check('rolar para cima perto da borda rola a página, não volta', f.rolagem() > 150 and MES in f.titulo(), f.rolagem())
    f.ev('window.scrollTo(0, 0)'); f.espera(150)
    # segundo dedo no meio do gesto: desiste
    f._toque('touchStart', [(4, 420)])
    for x in (30, 80, 140, 180): f._toque('touchMove', [(x, 421)]); f.espera(16)
    f._toque('touchStart', [(180, 421), (300, 500)]); f.espera(60); f._toque('touchEnd', []); f.espera(500)
    check('um segundo dedo cancela o gesto', MES in f.titulo() and not f.ev("document.querySelector('.volta-sob')"))
    # botão ‹
    f.tocar_em('.topbar-volta', espera=700)
    check('o botão ‹ volta do mesmo jeito', f.titulo().startswith('Olá'))

    # ---------- cada lugar lembra de como foi deixado ----------
    f.menu('Lançamentos')
    f.pg.fill('.f-busca input', 'aluguel'); f.espera(400); f.ev('document.activeElement.blur()'); f.espera(200)
    n = f.pg.locator('.lanc-grade tbody tr').count()
    f.menu('Cartões'); f.voltar()
    check('Lançamentos volta com a busca que estava feita', f.pg.input_value('.f-busca input') == 'aluguel' and f.pg.locator('.lanc-grade tbody tr').count() == n, n)
    f.menu('Mês'); f.tocar_em('.mes-nav > .mes-titulo + .icon-btn', espera=500)
    check('mês seguinte', 'Janeiro' in f.titulo())
    f.menu('Ano'); f.voltar()
    check('o Mês volta no mês em que estava', 'Janeiro' in f.titulo(), f.titulo())
    f.menu('Início', 700); f.menu('Mês')

    # ---------- telas dentro de telas ----------
    f.menu('Configurações')
    check('Configurações abre como lista', f.pg.locator('.cfg-item').count() == 7)
    f.tocar_em('.cfg-item:has-text("Aparência")', espera=700)
    check('abre Aparência', f.titulo() == 'Aparência')
    f.voltar()
    check('voltar vai para a lista de Configurações', f.titulo() == 'Configurações' and f.pg.locator('.cfg-item').count() == 7, f.titulo())
    f.voltar()
    check('e de novo, para a tela de antes', MES in f.titulo() or SEGUINTE in f.titulo(), f.titulo())
    f.menu('Memórias'); f.tocar_em('.ano-card .btn.primary', espera=900)
    check('abre o relatório do ano', f.titulo() == f'Relatório de {date.today().year}', f.titulo())
    f.ev('window.scrollTo(0, 900)'); f.espera(150); f.voltar()
    check('voltar do relatório vai para Memórias', f.titulo() == 'Memórias')

    # ---------- janelas ----------
    f.menu('Início', 700)
    f.tocar_em('.doca-novo', espera=700)
    check('o + abre um novo gasto', f.pg.locator('.modal h2').inner_text() == 'Novo gasto')
    check('sem nada preenchido, voltar fecha direto', (f.ev('document.activeElement.blur()'), f.voltar(), f.pg.locator('.overlay:not(.saindo)').count())[-1] == 0)
    f.tocar_em('.doca-novo', espera=700)
    f.pg.keyboard.type('Pão'); f.espera(150)
    f.voltar(espera=900)
    check('com algo preenchido, a janela pergunta antes de sair', f.pg.locator('.modal h2', has_text='Sair sem salvar?').count() == 1)
    f.tocar_em('.modal button:has-text("Continuar aqui")', espera=600)
    check('continuar mantém o que foi escrito', f.pg.input_value('#ld-desc') == 'Pão')
    x, y = f.meio('.modal-head h2')
    f.arrastar(x, y, x, y + 330, espera=900)
    check('puxar para baixo também pergunta', f.pg.locator('.modal h2', has_text='Sair sem salvar?').count() == 1)
    f.tocar_em('.modal button:has-text("Sair sem salvar")', espera=700)
    check('sair sem salvar fecha tudo', f.pg.locator('.overlay:not(.saindo)').count() == 0)
    f.tocar_em('.hz-btn:has-text("Posso comprar")', espera=700)
    x, y = f.meio('.modal-head h2')
    f.arrastar(x, y, x, y + 40, ms=400, parar=240)
    check('puxar só um pouco devolve a janela ao lugar', f.pg.locator('.overlay:not(.saindo)').count() == 1 and f.ev("getComputedStyle(document.querySelector('.modal')).transform") == 'none')
    antes = f.rolagem()
    f.arrastar(200, y + 160, 200, y + 20)
    check('arrastar dentro da janela não mexe na página de trás', f.rolagem() == antes, (antes, f.rolagem()))
    f.arrastar(x, y, x, y + 330)
    check('puxar a janela para baixo fecha', f.pg.locator('.overlay:not(.saindo)').count() == 0)
    f.ev('window.scrollTo(0, 500)'); f.espera(150); f.tocar_em('.doca-novo', espera=600)
    dentro = f.rolagem(); f.ev("window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))"); f.espera(500)
    check('abrir e fechar uma janela deixa a página onde estava', dentro == 500 and f.rolagem() == 500, (dentro, f.rolagem()))
    f.ev('window.scrollTo(0, 0)'); f.espera(150)

    # ---------- passos ----------
    f.pg.click('.alerta button:has-text("Criar a minha")'); f.espera(900)
    check('voltou para as boas-vindas', f.pg.locator('.welcome').count() == 1)
    f.tocar_em('.acao-grande.principal', espera=700)
    f.pg.fill('.modal input', 'Casa'); f.ev('document.activeElement.blur()'); f.espera(200)
    f.tocar_em('.modal .btn.primary', espera=500)
    passo = lambda: f.ev("[...document.querySelectorAll('.modal .passos span')].filter((e) => e.className.includes('on')).length")
    p2 = passo()
    f.tocar_em('.modal .btn.primary', espera=500); p3 = passo()
    f.voltar(espera=800)
    check('na janela com passos, voltar vai para o passo anterior', p3 == p2 + 1 and passo() == p2, (p2, p3, passo()))
    f.voltar(espera=800)
    check('e o que foi escrito continua lá', f.pg.locator('.modal input').first.input_value() == 'Casa', f.pg.locator('.modal input').first.input_value())

    # ---------- tamanho da letra na hora ----------
    for _ in range(6):
        if f.pg.locator('.letras').count(): break
        f.tocar_em('.modal .btn.primary', espera=500)
    raiz = lambda: f.ev("getComputedStyle(document.documentElement).fontSize")
    a = raiz(); f.tocar_em('.letras button:has-text("Grande")', n=0, espera=300); g = raiz()
    f.tocar_em('.letras button:has-text("Muito grande")', espera=300); mg = raiz()
    check('a letra muda na hora, ao tocar em cada tamanho', (a, g, mg) == ('16px', '18px', '20px'), (a, g, mg))
    f.tocar_em('.modal .btn.primary:has-text("Criar planilha")', espera=1500)
    check('a planilha nasce com a letra escolhida', raiz() == '20px' and f.ev("window.__tena.store.meta('fonte')") == 'enorme')
    if f.pg.locator('.modal .btn.ghost:has-text("Agora não")').count(): f.tocar_em('.modal .btn.ghost:has-text("Agora não")', espera=700)
    f.menu('Configurações', 900); f.tocar_em('.cfg-item:has-text("Aparência")', espera=700)
    f.tocar_em('.letras button:has-text("Normal")', espera=400)
    check('e muda de volta em Configurações', raiz() == '16px' and f.ev("window.__tena.store.meta('fonte')") == 'normal')

    # ---------- botões de baixo e teclado ----------
    f.menu('Início', 700)
    f.tocar_em('.doca-novo', espera=600)
    check('digitando, os botões de baixo saem de cena', f.ev("getComputedStyle(document.querySelector('.doca')).visibility") == 'hidden')
    f.ev("window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))"); f.espera(700)
    check('fechou a janela com o campo em foco: os botões voltam', f.ev("getComputedStyle(document.querySelector('.doca')).visibility") == 'visible')

    # ---------- menu "⋯" ----------
    f.ev('window.__tena.file.abrirExemplo()'); f.espera(900)
    f.menu('Mês')
    f.tocar_em('.mes-grade .w-acoes .icon-btn', n=3, espera=450)
    r = f.ev("(() => { const r = document.querySelector('.menu').getBoundingClientRect(); const it = [...document.querySelectorAll('.menu button')].every((b) => { const q = b.getBoundingClientRect(); return document.elementFromPoint(q.left + q.width / 2, q.top + q.height / 2)?.closest('.menu') !== null; }); return [r.left, r.top, r.right, r.bottom, it]; })()")
    check('o menu "⋯" aparece inteiro, por cima de tudo', r[0] >= 0 and r[1] >= 0 and r[2] <= 402 and r[3] <= 812 and r[4], r)
    f.tocar(80, 300)
    check('tocar fora fecha o "⋯" sem abrir nada', f.pg.locator('.menu:not(.saindo *)').count() == 0 and f.pg.locator('.overlay').count() == 0)

    # ---------- a linha inteira responde ----------
    linha = f.pg.locator('.mes-grade tbody tr').nth(2); linha.scroll_into_view_if_needed(); cx = linha.bounding_box()
    nome = linha.locator('td').nth(2).inner_text().strip()
    f.tocar(cx['x'] + cx['width'] / 2, cx['y'] + cx['height'] - 7, espera=700)
    check('tocar em qualquer lugar da linha abre o lançamento', f.pg.locator('.overlay:not(.saindo) .modal').count() == 1 and f.pg.input_value('#ld-desc') == nome, nome)
    f.ev('document.activeElement.blur()'); f.voltar(espera=700)
    antes = f.ev("__tena.store.value(\"SELECT count(*) FROM lancamentos WHERE status = 'pago'\")")
    f.tocar_em('.mes-grade tbody tr:nth-child(3) .paybox', espera=700)
    depois = f.ev("__tena.store.value(\"SELECT count(*) FROM lancamentos WHERE status = 'pago'\")")
    check('tocar no círculo só marca como pago', abs(depois - antes) == 1 and f.pg.locator('.overlay').count() == 0, (antes, depois))

    # ---------- avisos ----------
    TOTAIS = "[__tena.store.value('SELECT count(*) FROM lancamentos'), __tena.store.value(\"SELECT count(*) FROM lancamentos WHERE status = 'pago'\")]"
    CIRCULO = '.mes-grade tbody tr:nth-child(3) .paybox'
    if 'on' not in f.pg.locator(CIRCULO).first.get_attribute('class').split(): f.tocar_em(CIRCULO, espera=400)  # começa pago, seja qual for o dia do teste
    f.espera(6200)  # o aviso do toque anterior já saiu
    f.tocar_em(CIRCULO, espera=400)  # desmarca (sem aviso)
    n0, p0 = f.ev(TOTAIS); f.tocar_em(CIRCULO, espera=500)  # marca como pago: aviso com "Desfazer"
    tinha = f.pg.locator('.toast button:has-text("Desfazer")').count()
    f.ev("__tena.ops.duplicarLancamento(__tena.store.value('SELECT id FROM lancamentos LIMIT 1'))"); f.espera(300)
    check('outra mudança tira o aviso de "Desfazer" antigo (ele desfaria a errada)', tinha == 1 and f.pg.locator('.toast button').count() == 0, tinha)
    f.tocar_em(CIRCULO, espera=400); f.tocar_em(CIRCULO, espera=500)
    alto = f.pg.locator('.toast button').first.bounding_box()['height']; p1 = f.ev(TOTAIS)[1]
    f.tocar_em('.toast button:has-text("Desfazer")', espera=500)
    n2, p2 = f.ev(TOTAIS)
    check('"Desfazer" do aviso desfaz só o pagamento, e o aviso sai', n2 == n0 + 1 and (p1, p2) == (p0 + 1, p0) and f.pg.locator('.toast button:has-text("Desfazer")').count() == 0, (n0, p0, p1, n2, p2))
    check('o botão do aviso é grande para o dedo', alto >= 40, alto)

    # ---------- conversa com o Tena ----------
    f.menu('Tena AI', 800)
    f.arrastar(4, 300, 190, 304, soltar=False)
    m = f.ev("(() => [document.querySelector('.ia-entrada'), document.querySelector('.main > .content')].map((e) => new DOMMatrix(getComputedStyle(e).transform).m41))()")
    check('na conversa, a caixa de texto anda junto com a tela', m[0] == m[1] and 170 < m[0] < 200, m)
    f.soltar()
    check('e o gesto volta para o Mês', MES in f.titulo() and f.pg.locator('.ia-entrada').count() == 0, f.titulo())

    # ---------- um toque é um toque ----------
    # O dedo sempre escorrega um pouco. No iPhone, segurar o "touchmove" cancela o clique: até 7 px, nada pode ser segurado.
    SEGURA = """([sel, dx, dy]) => { const el = document.querySelector(sel); const r = el.getBoundingClientRect(); const x = r.left + Math.min(20, r.width / 2), y = r.top + r.height / 2;
      const t = (a, b) => new Touch({ identifier: 7, target: el, clientX: a, clientY: b }); const o = (l) => ({ touches: l, targetTouches: l, changedTouches: l, bubbles: true, cancelable: true });
      el.dispatchEvent(new TouchEvent('touchstart', o([t(x, y)]))); const livre = el.dispatchEvent(new TouchEvent('touchmove', o([t(x + dx, y + dy)])));
      el.dispatchEvent(new TouchEvent('touchcancel', { touches: [], targetTouches: [], changedTouches: [t(x + dx, y + dy)], bubbles: true })); return !livre; }"""
    seguros = {}
    for sel in ('.topbar-volta', '.doca-menu', '.mes-grade .paybox'): seguros[sel] = [f.ev(SEGURA, [sel, 7, 2]), f.ev(SEGURA, [sel, 1, 6])]
    f.tocar_em('.doca-menu')
    for sel in ('.painel-telas button', '.painel-acoes button', '.doca-menu'): seguros['menu ' + sel] = [f.ev(SEGURA, [sel, 6, 3]), f.ev(SEGURA, [sel, 1, 7])]
    f.tocar(200, 20); f.tocar_em('.doca-novo', espera=700); f.ev('document.activeElement.blur()')
    for sel in ('.modal-foot .btn.primary', '.modal-foot .btn', '.modal-head .icon-btn:last-child'): seguros['janela ' + sel] = [f.ev(SEGURA, [sel, 6, 3]), f.ev(SEGURA, [sel, 1, 7])]
    check('dedo que escorrega até 7 px continua sendo um toque', not any(any(v) for v in seguros.values()), {k: v for k, v in seguros.items() if any(v)} or len(seguros))
    check('arrastar de verdade fora da parte que rola não leva a página junto', f.ev(SEGURA, ['.modal-foot .btn.primary', 0, 40]))
    f.voltar(espera=700)
    f.menu('Financiamentos', 900)
    f.tocar_em('.btn:has-text("Adiantar ou quitar")', espera=700)
    x, y = f.meio('.modal input[type="range"]'); b0 = f.pg.locator('.modal input[type="range"]').bounding_box(); v0 = f.pg.input_value('.modal input[type="range"]')
    minimo = f.ev("(() => { const r = document.querySelector('.modal input[type=range]'); return (r.value - r.min) / (r.max - r.min); })()")
    f.arrastar(b0['x'] + 10 + minimo * (b0['width'] - 20), y, b0['x'] + b0['width'] * 0.7, y + 4)
    check('o controle das parcelas arrasta, mesmo começando perto da borda', f.pg.locator('.overlay:not(.saindo)').count() == 1 and f.pg.input_value('.modal input[type="range"]') != v0, (v0, f.pg.input_value('.modal input[type="range"]') if f.pg.locator('.modal input[type="range"]').count() else 'fechou'))
    f.voltar(espera=700)
    check('só mexer no controle não faz a janela perguntar nada ao sair', f.pg.locator('.overlay:not(.saindo)').count() == 0, f.pg.locator('.overlay:not(.saindo) h2').all_inner_texts())
    for _ in range(2): f.ev("window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))"); f.espera(400)

    # ---------- depois do teclado ----------
    # O iOS 26 às vezes guarda o deslocamento do teclado que já fechou: sem campo em foco, ele não vale.
    f.ev("Object.defineProperty(visualViewport, 'offsetTop', { value: 24, configurable: true }); Object.defineProperty(visualViewport, 'height', { value: 780, configurable: true }); visualViewport.dispatchEvent(new Event('scroll'))"); f.espera(200)
    v = f.ev("[getComputedStyle(document.documentElement).getPropertyValue('--vv-topo'), getComputedStyle(document.documentElement).getPropertyValue('--vv-altura')]")
    check('teclado fechado: a tela volta a valer inteira', v == ['0px', '812px'], v)
    f.ev("delete visualViewport.offsetTop; delete visualViewport.height; visualViewport.dispatchEvent(new Event('scroll'))"); f.espera(150)

    # ---------- PDF ----------
    f.tocar_em('.doca-menu'); f.tocar_em('.painel-acoes button:has-text("Extrato em PDF")', espera=900)
    arq = f.ev("async () => { const a = window.__compartilhados.pop(); return a && [a.name, a.type, a.size, new TextDecoder().decode((await a.arrayBuffer()).slice(0, 5))]; }")
    check('o extrato em PDF vai pelo menu de compartilhar', bool(arq) and arq[0] == f'Extrato {MES.lower()} {date.today().year}.pdf' and arq[1] == 'application/pdf' and arq[3] == '%PDF-', arq)

    # ---------- bordas limpas ----------
    f.ev('window.scrollTo(0, 700)'); f.espera(500)
    im = Image.open(io.BytesIO(f.pg.screenshot())).convert('RGB'); W, H = im.size
    fundo = im.getpixel((4, H - 6))
    def sujeira(x0, y0, x1, y1): return sum(1 for y in range(y0, y1, 2) for x in range(x0, x1, 2) if max(abs(a - c) for a, c in zip(im.getpixel((x, y)), fundo)) > 26)
    base = sujeira(0, H - 44, W, H)
    entre = sujeira(330, H - 150, W - 160, H - 50)
    topo = sujeira(100, 0, 500, 14)
    check('nenhum pedaço de texto embaixo dos botões', base == 0 and entre == 0, (base, entre))
    check('nem colado na barra de status', topo == 0, topo)
    f.foto(f'{SAIDA}/gestos-bordas.png')

    check('nenhum erro no console', not f.erros, f.erros)
    f.fechar(); b.close()

print(f'\nFALHAS: {falhas if falhas else "nenhuma"}')
sys.exit(1 if falhas else 0)
