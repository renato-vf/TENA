"""Teclado do celular: simula o comportamento do iPhone (a área visível encolhe e desliza)
e confere que as janelas cabem inteiras acima do teclado."""
import re, sys
from playwright.sync_api import sync_playwright

falhas = []
def check(n, c, i=''):
    print(('OK   ' if c else 'FALHA') + ' ' + n + (f'  [{i}]' if i else ''))
    if not c: falhas.append(n)

URL = '' + (__import__('pathlib').Path(__file__).resolve().parents[1] / 'dist' / 'index.html').as_uri() + ''
SAIDA = sys.argv[1] if len(sys.argv) > 1 else str(__import__('pathlib').Path(__file__).resolve().parent / 'saida')
# Área visível falsa, controlada pelo teste: no iPhone o teclado encolhe só a área visível.
FALSO_VV = r"""(() => {
  const t = new EventTarget();
  const st = {};
  const v = (k, d) => (st[k] ?? d());
  Object.defineProperty(t, 'height', { get: () => v('height', () => innerHeight) });
  Object.defineProperty(t, 'width', { get: () => v('width', () => innerWidth) });
  Object.defineProperty(t, 'offsetTop', { get: () => v('offsetTop', () => 0) });
  Object.defineProperty(t, 'offsetLeft', { get: () => v('offsetLeft', () => 0) });
  Object.defineProperty(t, 'scale', { get: () => 1 });
  window.__vv = { set(o) { Object.assign(st, o); t.dispatchEvent(new Event('resize')); t.dispatchEvent(new Event('scroll')); }, st };
  Object.defineProperty(window, 'visualViewport', { value: t, configurable: true });
})();"""
TECLADO = 300  # altura do teclado, em px CSS

def desenhar_teclado(pg, topo, altura):
    """Pinta o teclado na captura, para ver o que ficaria coberto."""
    pg.evaluate("""([topo, h]) => { let k = document.getElementById('__kb'); if (!k) { k = document.createElement('div'); k.id='__kb'; document.body.appendChild(k); }
      Object.assign(k.style, { position:'fixed', left:'0', right:'0', top: (topo + h) + 'px', height: '%dpx', background:'rgba(20,20,20,.92)', zIndex: 9999, pointerEvents:'none' }); }""" % TECLADO, [topo, altura])

def tirar_teclado(pg):
    pg.evaluate("() => document.getElementById('__kb')?.remove()")

def caixa(pg, sel):
    return pg.evaluate("s => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return [r.top, r.bottom]; }", sel)

with sync_playwright() as p:
    b = p.chromium.launch(executable_path=__import__('os').environ.get('CHROME', '/usr/bin/google-chrome'), args=['--no-sandbox'])
    logs = []
    ctx = b.new_context(locale='pt-BR', viewport={'width': 390, 'height': 664}, device_scale_factor=2, is_mobile=True, has_touch=True, reduced_motion='reduce')
    ctx.add_init_script(FALSO_VV)
    pg = ctx.new_page()
    pg.on('pageerror', lambda e: logs.append(f'PAGEERROR: {e}'))
    pg.goto(URL); pg.wait_for_timeout(900)
    check('aparelho de toque reconhecido', pg.evaluate("() => document.documentElement.classList.contains('toque')"))

    # ---- Nova planilha (o caso do vídeo)
    pg.locator('.acao-grande.principal').tap(); pg.wait_for_timeout(500)
    check('no celular o teclado não abre sozinho na Nova planilha', pg.evaluate("() => document.activeElement?.id !== 'na-nome'"))
    pg.locator('#na-nome').tap(); pg.wait_for_timeout(150)
    H = 664 - TECLADO
    pg.evaluate(f"() => window.__vv.set({{ height: {H} }})"); pg.wait_for_timeout(250)
    cls = pg.evaluate("() => document.documentElement.className")
    check('teclado aberto é percebido', 'teclado' in cls and 'digitando' in cls, cls)
    m = caixa(pg, '.modal'); f = caixa(pg, '.modal-foot')
    check('janela inteira acima do teclado', m and m[0] >= 0 and m[1] <= H + 0.5, (m, H))
    check('botão Continuar visível acima do teclado', f and f[1] <= H + 0.5, f)
    campo = caixa(pg, '#na-nome')
    check('campo em foco visível', campo and campo[0] >= 0 and campo[1] <= H, campo)
    desenhar_teclado(pg, 0, H); pg.screenshot(path=f'{SAIDA}/teclado_nova_planilha.png'); tirar_teclado(pg)
    # o iPhone desliza a área visível para mostrar o campo: a janela acompanha
    pg.evaluate(f"() => window.__vv.set({{ offsetTop: 140 }})"); pg.wait_for_timeout(250)
    m = caixa(pg, '.modal')
    check('janela acompanha quando o iPhone desliza a tela', m and m[0] >= 140 and m[1] <= 140 + H + 0.5, m)
    desenhar_teclado(pg, 140, H); pg.screenshot(path=f'{SAIDA}/teclado_deslizado.png'); tirar_teclado(pg)
    pg.evaluate("() => window.__vv.set({ offsetTop: 0 })"); pg.wait_for_timeout(150)
    # tocar numa parte vazia da janela fecha o teclado
    pg.locator('.modal h3').tap(); pg.wait_for_timeout(150)
    check('tocar numa parte vazia da janela fecha o teclado', pg.evaluate("() => !['INPUT','TEXTAREA'].includes(document.activeElement?.tagName)"))
    pg.evaluate("() => window.__vv.set({ height: 664 })"); pg.wait_for_timeout(200)
    check('teclado fechado é percebido', pg.evaluate("() => !document.documentElement.classList.contains('teclado')"))
    # tocar no fundo com o teclado aberto só fecha o teclado
    pg.locator('#na-dono').tap(); pg.evaluate(f"() => window.__vv.set({{ height: {H} }})"); pg.wait_for_timeout(200)
    pg.touchscreen.tap(195, 4); pg.wait_for_timeout(250)
    check('tocar fora com o teclado aberto não fecha a janela', pg.locator('.modal').count() == 1)
    check('…mas fecha o teclado', pg.evaluate("() => document.activeElement?.tagName !== 'INPUT'"))
    pg.evaluate("() => window.__vv.set({ height: 664 })"); pg.wait_for_timeout(150)
    # tecla Enter do teclado
    hint = pg.evaluate("() => [document.getElementById('na-nome').getAttribute('enterkeyhint'), document.getElementById('na-dono').getAttribute('enterkeyhint')]")
    check('tecla Enter mostra "seguinte" nos campos', hint == ['next', 'next'], hint)
    pg.locator('#na-nome').tap(); pg.keyboard.press('Enter'); pg.wait_for_timeout(300)
    check('Enter no nome avança para o passo seguinte', pg.locator('.modelos').count() == 1)
    fs = pg.evaluate("() => [...document.querySelectorAll('input, select, textarea')].map(e => parseFloat(getComputedStyle(e).fontSize))")
    check('campos com letra de 16px ou mais (sem zoom do iPhone)', all(x >= 16 for x in fs), fs)
    pg.locator('.modal .icon-btn[aria-label="Fechar"]').tap(); pg.wait_for_timeout(300)

    # ---- Novo lançamento numa planilha com dados
    pg.evaluate("async () => { await window.__tena.file.abrirExemplo(); }"); pg.wait_for_timeout(1200)
    pg.locator('.novo-rapido').tap(); pg.wait_for_timeout(500)
    pg.locator('#ld-desc').tap(); pg.evaluate(f"() => window.__vv.set({{ height: {H} }})"); pg.wait_for_timeout(250)
    check('Descrição mostra "seguinte" no teclado', pg.evaluate("() => document.getElementById('ld-desc').getAttribute('enterkeyhint')") == 'next')
    pg.keyboard.type('Padaria'); pg.keyboard.press('Enter'); pg.wait_for_timeout(300)
    ativo = pg.evaluate("() => [document.activeElement?.tagName, document.activeElement?.className, document.activeElement?.id]")
    check('Enter na descrição leva ao próximo campo (não salva sem valor)', pg.locator('.modal').count() == 1 and ativo[0] == 'INPUT' and ativo[2] != 'ld-desc', ativo)
    m = caixa(pg, '.modal'); f = caixa(pg, '.modal-foot')
    check('lançamento: janela e botões acima do teclado', m and m[1] <= H + 0.5 and f[1] <= H + 0.5, (m, f))
    foco = pg.evaluate("() => { const r = document.activeElement.getBoundingClientRect(); const c = document.querySelector('.modal-body').getBoundingClientRect(); return [r.top, r.bottom, c.top, c.bottom]; }")
    pg.wait_for_timeout(600)
    foco = pg.evaluate("() => { const r = document.activeElement.getBoundingClientRect(); const c = document.querySelector('.modal-body').getBoundingClientRect(); return [r.top, r.bottom, c.top, c.bottom]; }")
    check('campo em foco rolado para dentro da área visível', foco[0] >= foco[2] - 1 and foco[1] <= foco[3] + 1, foco)
    desenhar_teclado(pg, 0, H); pg.screenshot(path=f'{SAIDA}/teclado_lancamento.png'); tirar_teclado(pg)
    pg.evaluate("() => window.__vv.set({ height: 664 })"); pg.wait_for_timeout(150)
    pg.keyboard.press('Escape'); pg.wait_for_timeout(300)
    if pg.locator('.modal').count():  # pode perguntar se descarta
        pg.locator('.modal').get_by_role('button', name=re.compile('Descartar|Sair|Fechar sem')).first.tap(); pg.wait_for_timeout(300)

    # ---- barra de baixo some enquanto se digita
    pg.evaluate("() => window.dispatchEvent(new CustomEvent('tena:ir', { detail: 'mes' }))"); pg.wait_for_timeout(800)
    pg.locator('.mes-grade .w-valor .cell-edit').first.tap(); pg.wait_for_timeout(200)
    vis = pg.evaluate("() => getComputedStyle(document.querySelector('.sidebar')).visibility")
    check('barra de baixo some enquanto se digita', vis == 'hidden', vis)
    fs = pg.evaluate("() => parseFloat(getComputedStyle(document.activeElement).fontSize)")
    check('edição na tabela com letra de 16px (sem zoom)', fs >= 16, fs)
    pg.keyboard.press('Escape'); pg.evaluate("() => document.activeElement?.blur()"); pg.wait_for_timeout(450)
    vis = pg.evaluate("() => getComputedStyle(document.querySelector('.sidebar')).visibility")
    check('barra de baixo volta depois', vis == 'visible', vis)

    # ---- busca rápida com teclado
    pg.evaluate("() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true }))"); pg.wait_for_timeout(400)
    if pg.locator('.busca').count():
        pg.evaluate(f"() => window.__vv.set({{ height: {H} }})"); pg.wait_for_timeout(250)
        bb = caixa(pg, '.busca')
        check('busca rápida cabe acima do teclado', bb and bb[1] <= H + 0.5, bb)
        pg.evaluate("() => window.__vv.set({ height: 664 })")
    check('sem erros na página', not logs, logs[:3])
    ctx.close()

    # ---- no computador nada muda
    pg = b.new_page(locale='pt-BR', viewport={'width': 1440, 'height': 900}, reduced_motion='reduce')
    pg.goto(URL); pg.wait_for_timeout(800)
    pg.locator('.acao-grande.principal').click(); pg.wait_for_timeout(400)
    check('computador: nome da planilha já vem em foco', pg.evaluate("() => document.activeElement?.id") == 'na-nome')
    check('computador: sem classe de toque', pg.evaluate("() => !document.documentElement.classList.contains('toque')"))
    pg.locator('#na-nome').press('Enter'); pg.wait_for_timeout(300)
    check('computador: Enter avança o passo', pg.locator('.modelos').count() == 1)
    pg.close()
    b.close()

print('\n' + ('TUDO CERTO' if not falhas else f'{len(falhas)} FALHA(S): ' + '; '.join(falhas)))
sys.exit(1 if falhas else 0)
