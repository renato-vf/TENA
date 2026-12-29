"""5.3 e 5.4: Trifena no iPhone (site para instalar na tela de início).
Simula um iPhone: sem acesso direto a arquivos, menu de compartilhar falso, "aberto como app",
margens do entalhe. Serve o dist-iphone por http://localhost (o service worker precisa disso)."""
import base64, http.server, os, shutil, socketserver, sys, threading, datetime
from playwright.sync_api import sync_playwright
from base import APP, APP_IPHONE, CHROME, SAIDA

falhas = []
def check(n, c, i=''):
    print(('OK   ' if c else 'FALHA') + ' ' + n + (f'  [{i}]' if i else ''))
    if not c: falhas.append(n)

SITE = f'{SAIDA}/site-iphone'
shutil.rmtree(SITE, ignore_errors=True)
shutil.copytree(APP_IPHONE, SITE)

class Silencioso(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **k): super().__init__(*a, directory=SITE, **k)
    def log_message(self, *a): pass
    def end_headers(self):
        self.send_header('Cache-Control', 'max-age=600')  # como o GitHub Pages
        super().end_headers()
socketserver.TCPServer.allow_reuse_address = True
srv = socketserver.ThreadingTCPServer(('127.0.0.1', 8765), Silencioso)
threading.Thread(target=srv.serve_forever, daemon=True).start()
URL = 'http://localhost:8765/'

UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1'

def iphone_init(como_app):
    return """
for (const k of ['showSaveFilePicker', 'showOpenFilePicker', 'showDirectoryPicker']) {
  try { delete window[k]; } catch (e) {}
  if (typeof window[k] === 'function') Object.defineProperty(window, k, { value: undefined, configurable: true });
}
window.__compartilhados = [];
navigator.canShare = (d) => !!(d && d.files && d.files.length);
navigator.share = async (d) => { window.__compartilhados.push(...d.files); };
""" + ("""
const mm = window.matchMedia.bind(window);
window.matchMedia = (q) => q.includes('display-mode: standalone')
  ? { matches: true, media: q, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent() { return false; } }
  : mm(q);
""" if como_app else '')

hoje = datetime.date.today().isoformat()

with sync_playwright() as p:
    b = p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])

    # ---------- uma planilha .tena "do computador" para importar ----------
    d = b.new_page()
    d.goto(APP); d.wait_for_timeout(600)
    b64 = d.evaluate("""async () => { await window.__tena.file.abrirExemplo(); const b = window.__tena.store.exportBytes();
      let s = ''; for (const x of b) s += String.fromCharCode(x); return btoa(s); }""")
    open(f'{SAIDA}/Exemplo 2026-12-20.tena', 'wb').write(base64.b64decode(b64))
    d.close()

    # ---------- no Safari, antes de instalar ----------
    ctx = b.new_context(viewport={'width': 393, 'height': 852}, device_scale_factor=2, is_mobile=True, has_touch=True, user_agent=UA, locale='pt-BR', reduced_motion='reduce')
    ctx.add_init_script(iphone_init(False))
    pg = ctx.new_page(); erros = []; pg.on('pageerror', lambda e: erros.append(str(e)))
    pg.goto(URL); pg.wait_for_timeout(1200)
    check('modo aparelho liga no site instalável sem acesso a arquivos', pg.evaluate('window.__tena.aparelho.MODO_APARELHO') is True)
    check('nome do aparelho: iPhone', pg.evaluate('window.__tena.aparelho.NESTE') == 'neste iPhone')
    check('no Safari: pede para instalar antes de começar', pg.locator('.instalar').is_visible() and 'Adicionar à Tela de Início' in pg.inner_text('.instalar'))
    check('boas-vindas: "Importar planilha" no lugar de "Abrir"', pg.locator('.acao-grande', has_text='Importar planilha').count() == 1)
    check('boas-vindas: avisa que apagar o ícone apaga os dados', 'Apagar o ícone do Trifena apaga a planilha junto' in pg.inner_text('.welcome'))
    check('sem classe como-app numa aba do navegador', not pg.evaluate("document.documentElement.classList.contains('como-app')"))
    pg.screenshot(path=f'{SAIDA}/iphone_safari.png')
    ctx.close()

    # ---------- aberto como app ----------
    ctx = b.new_context(viewport={'width': 393, 'height': 852}, device_scale_factor=2, is_mobile=True, has_touch=True, user_agent=UA, locale='pt-BR', reduced_motion='reduce')
    ctx.add_init_script(iphone_init(True))
    pg = ctx.new_page(); erros = []; pg.on('pageerror', lambda e: erros.append(str(e)))
    pg.goto(URL); pg.wait_for_timeout(1500)
    check('como app: sem o aviso de instalar', pg.locator('.instalar').count() == 0)
    check('como app: classe como-app', pg.evaluate("document.documentElement.classList.contains('como-app')"))
    sw = pg.evaluate("async () => { const r = await navigator.serviceWorker.getRegistration(); return !!(r && r.active); }")
    check('service worker registrado e ativo', sw)
    pg.reload(); pg.wait_for_timeout(1200)
    check('service worker controla a página depois de recarregar', pg.evaluate('!!navigator.serviceWorker.controller'))
    cache = pg.evaluate("async () => { const ks = await caches.keys(); const c = await caches.open(ks.find((k) => k.startsWith('tena-'))); return (await c.keys()).map((r) => new URL(r.url).pathname); }")
    check('app guardado no aparelho (página, manifest, ícones)', '/' in cache and '/manifest.webmanifest' in cache and '/icones/icone-180.png' in cache, cache)

    # cria a planilha pelo assistente de "Nova planilha"
    pg.click('.acao-grande.principal'); pg.wait_for_timeout(300)
    for _ in range(3):
        pg.click('.modal button.btn.primary'); pg.wait_for_timeout(250)
    pg.click('.modal button.btn.primary:has-text("Criar planilha")'); pg.wait_for_timeout(1200)
    if pg.locator('.modal').count():  # tutorial opcional
        pg.keyboard.press('Escape'); pg.wait_for_timeout(300)
    check('planilha criada e aberta', pg.evaluate('window.__tena.store.isOpen'))
    g = pg.evaluate("async () => { const g = await window.__tena.aparelho.lerDoAparelho(); return g && { nome: g.nome, tam: g.bytes.length }; }")
    check('guardada no aparelho logo depois de criar', bool(g) and g['nome'] == 'Minhas finanças.tena' and g['tam'] > 1000, g)
    check('nada pendente depois de guardar', not pg.evaluate('window.__tena.store.dirty'))

    # um lançamento: é guardado sozinho em menos de um segundo
    pg.evaluate("""() => { const o = window.__tena.ops, s = window.__tena.store;
      const saida = s.value("SELECT id FROM secoes WHERE tipo = 'saida' AND sistema IS NULL ORDER BY ordem LIMIT 1");
      o.criarLancamento({ descricao: 'Padaria do teste', secao_id: saida, categoria_id: null, conta_id: o.contaPadraoId(), valor: 1250, vencimento: '%s', repetir: 'nao' }); }""" % hoje)
    pg.wait_for_timeout(900)
    check('mudança guardada sozinha (sem botão Salvar)', not pg.evaluate('window.__tena.store.dirty'))
    check('sem botão Salvar na barra de cima', pg.locator('.topbar button:has-text("Salvar")').count() == 0)

    # o Tena AI também grava no aparelho
    pg.evaluate("async () => { const a = window.__tena.assistente; const i = a.interpretar('abasteci o carro 150 hoje'); if (i.acao === 'lancar') a.executar(i); }")
    pg.wait_for_timeout(900)
    check('Tena AI: lançamento guardado no aparelho', not pg.evaluate('window.__tena.store.dirty'))

    # ao sair do app (fica em segundo plano), grava na hora
    pg.evaluate("""() => { const o = window.__tena.ops, s = window.__tena.store;
      const saida = s.value("SELECT id FROM secoes WHERE tipo = 'saida' AND sistema IS NULL ORDER BY ordem LIMIT 1");
      o.criarLancamento({ descricao: 'Feira rápida', secao_id: saida, categoria_id: null, conta_id: o.contaPadraoId(), valor: 3000, vencimento: '%s', repetir: 'nao' });
      Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true }); document.dispatchEvent(new Event('visibilitychange')); }""" % hoje)
    pg.wait_for_timeout(150)
    pg.reload(); pg.wait_for_timeout(1500)
    check('o app abre na tela inicial, com a planilha guardada à mão', not pg.evaluate('window.__tena.store.isOpen') and 'Minhas finanças' in pg.inner_text('.guardada'))
    pg.click('.guardada'); pg.wait_for_timeout(900)
    n = pg.evaluate("window.__tena.store.value(\"SELECT count(*) FROM lancamentos WHERE descricao IN ('Padaria do teste', 'Feira rápida')\")")
    check('os lançamentos continuam lá depois de fechar e abrir', n == 2, n)

    # sem internet
    ctx.set_offline(True)
    pg.reload(); pg.wait_for_timeout(1500); pg.click('.guardada'); pg.wait_for_timeout(900)
    check('sem internet: o app abre e a planilha também', pg.evaluate('window.__tena.store.isOpen'))
    ctx.set_offline(False)

    # ---------- enviar cópia ----------
    pg.click('.doca-menu'); pg.wait_for_timeout(400)
    itens = [t.strip() for t in pg.locator('.painel-acoes button').all_inner_texts()]
    check('menu do celular: enviar, importar, trocar', {'Enviar cópia', 'Importar', 'Trocar planilha'} <= set(itens) and 'Salvar como' not in itens and 'Fechar planilha' not in itens, itens)
    pg.click('.painel-acoes button:has-text("Enviar cópia")'); pg.wait_for_timeout(600)
    texto = pg.inner_text('.modal')
    check('janela Enviar uma cópia com o nome datado', f'Minhas finanças {hoje}.tena' in texto, texto[:200])
    check('janela fala do Google Drive e do WhatsApp', 'Google Drive' in texto and 'WhatsApp' in texto)
    pg.screenshot(path=f'{SAIDA}/iphone_enviar.png')
    pg.click('.modal button:has-text("Compartilhar")'); pg.wait_for_timeout(500)
    env = pg.evaluate("""async () => { const f = window.__compartilhados[0]; if (!f) return null; const b = new Uint8Array(await f.arrayBuffer());
      return { nome: f.name, sqlite: window.__tena.cripto.isSqlite(b), tam: b.length }; }""")
    check('menu de compartilhar recebeu o .tena', bool(env) and env['sqlite'] and env['nome'].endswith('.tena'), env)
    check('janela fecha e avisa', pg.locator('.modal').count() == 0 and 'Cópia enviada' in pg.inner_text('.toasts'))
    ult = pg.evaluate('window.__tena.backup.ultimoBackup()')
    check('cópia anotada (zera o lembrete)', bool(ult))

    # o arquivo enviado abre no computador
    d = b.new_page()
    d.goto(APP); d.wait_for_timeout(600)
    raw = pg.evaluate("async () => { const b = new Uint8Array(await window.__compartilhados[0].arrayBuffer()); let s = ''; for (const x of b) s += String.fromCharCode(x); return btoa(s); }")
    ok = d.evaluate("async (b64) => { const s = atob(b64); const b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i); return window.__tena.file.carregar(b, 'Minhas finanças.tena', null); }", raw)
    nd = d.evaluate("window.__tena.store.value(\"SELECT count(*) FROM lancamentos WHERE descricao IN ('Padaria do teste', 'Feira rápida')\")")
    check('a cópia enviada abre no Trifena do computador, com tudo', ok and nd == 2, nd)
    d.close()

    # ---------- Excel pelo menu de compartilhar ----------
    pg.evaluate('window.__compartilhados.length = 0')
    pg.click('.doca-menu'); pg.wait_for_timeout(400)
    pg.click('.painel-acoes button:has-text("Excel")'); pg.wait_for_timeout(300)
    pg.locator('.modal button.escolha, .modal .escolhas button').nth(1).click(); pg.wait_for_timeout(700)
    xl = pg.evaluate("() => window.__compartilhados.map((f) => f.name)")
    check('Excel vai pelo menu de compartilhar', len(xl) == 1 and xl[0].endswith('.xlsx'), xl)

    # ---------- importar (substitui, com a anterior guardada) ----------
    pg.click('.doca-menu'); pg.wait_for_timeout(400)
    with pg.expect_file_chooser() as fc:
        pg.click('.painel-acoes button:has-text("Importar")')
    escolha = fc.value
    check('importar: escolhe qualquer arquivo (sem filtro que deixa o .tena cinza no iPhone)', pg.evaluate("() => { const i = document.querySelector('input[type=file]'); return !i || !i.accept; }"))
    escolha.set_files(f'{SAIDA}/Exemplo 2026-12-20.tena'); pg.wait_for_timeout(700)
    texto = pg.inner_text('.modal') if pg.locator('.modal').count() else ''
    check('pergunta antes de substituir a planilha do iPhone', 'Substituir a planilha neste iPhone' in texto and 'Enviar uma cópia antes' in texto, texto[:160])
    pg.screenshot(path=f'{SAIDA}/iphone_substituir.png')
    pg.click('.modal button:has-text("Substituir")'); pg.wait_for_timeout(1200)
    g = pg.evaluate("async () => { const g = await window.__tena.aparelho.lerDoAparelho(); const a = await window.__tena.aparelho.lerAnterior(); return { g: g.nome, a: a && a.nome }; }")
    check('importada vira a planilha do iPhone, sem a data no nome', g['g'] == 'Exemplo.tena', g)
    check('a de antes fica como planilha anterior', g['a'] == 'Minhas finanças.tena', g)
    check('importada aberta', pg.evaluate("window.__tena.store.value('SELECT count(*) FROM lancamentos')") > 50)

    # restaurar a anterior em Configurações
    r = pg.evaluate("async () => window.__tena.file.restaurarAnterior()")
    g = pg.evaluate("async () => { const g = await window.__tena.aparelho.lerDoAparelho(); const a = await window.__tena.aparelho.lerAnterior(); return { g: g.nome, a: a && a.nome }; }")
    check('restaurar a anterior troca as duas de lugar', r and g == {'g': 'Minhas finanças.tena', 'a': 'Exemplo.tena'}, g)
    n = pg.evaluate("window.__tena.store.value(\"SELECT count(*) FROM lancamentos WHERE descricao IN ('Padaria do teste', 'Feira rápida')\")")
    check('de volta à planilha com os lançamentos do teste', n == 2, n)

    # ---------- senha ----------
    pg.evaluate("async () => { await window.__tena.file.definirSenha('tena123'); }"); pg.wait_for_timeout(900)
    cifrada = pg.evaluate("async () => { const g = await window.__tena.aparelho.lerDoAparelho(); return window.__tena.cripto.isEncrypted(g.bytes); }")
    check('com senha, o que fica no iPhone vai criptografado', cifrada)
    pg.reload(); pg.wait_for_timeout(1500)
    check('com senha, a tela inicial não pergunta nada antes da hora', pg.locator('.modal').count() == 0 and pg.locator('.guardada').count() == 1)
    pg.click('.guardada'); pg.wait_for_timeout(500)
    check('ao abrir, pede a senha', pg.locator('.modal input[type=password]').count() == 1)
    pg.click('.modal button:has-text("Cancelar")'); pg.wait_for_timeout(500)
    check('cancelando a senha: boas-vindas com a planilha guardada', pg.locator('.guardada').count() == 1 and 'Minhas finanças' in pg.inner_text('.guardada'))
    pg.screenshot(path=f'{SAIDA}/iphone_guardada.png')
    pg.click('.guardada'); pg.wait_for_timeout(400)
    pg.fill('.modal input[type=password]', 'tena123'); pg.keyboard.press('Enter'); pg.wait_for_timeout(1200)
    check('com a senha certa, abre', pg.evaluate('window.__tena.store.isOpen'))

    # trocar de planilha: volta para as boas-vindas sem perder nada
    pg.click('.doca-menu'); pg.wait_for_timeout(400)
    pg.click('.painel-acoes button:has-text("Trocar planilha")'); pg.wait_for_timeout(800)
    check('trocar de planilha: boas-vindas com a guardada para abrir', pg.locator('.guardada').count() == 1 and not pg.evaluate('window.__tena.store.isOpen'))
    pg.click('.acao-grande:has-text("Criar nova planilha")'); pg.wait_for_timeout(300)
    for _ in range(3):
        pg.click('.modal button.btn.primary'); pg.wait_for_timeout(250)
    pg.click('.modal button.btn.primary:has-text("Criar planilha")'); pg.wait_for_timeout(700)
    texto = pg.inner_text('body')
    check('criar outra também pergunta antes de substituir', 'Substituir a planilha neste iPhone' in texto)
    pg.click('.modal button:has-text("Enviar uma cópia antes")'); pg.wait_for_timeout(800)
    texto = pg.inner_text('body')
    check('"Enviar uma cópia antes" abre o envio (com a guardada, mesmo sem nada aberto)', 'Enviar uma cópia' in texto and f'Minhas finanças {hoje}.tena' in texto)
    pg.keyboard.press('Escape'); pg.wait_for_timeout(300)
    pg.keyboard.press('Escape'); pg.wait_for_timeout(300)
    g = pg.evaluate("async () => (await window.__tena.aparelho.lerDoAparelho()).nome")
    check('nada foi substituído', g == 'Minhas finanças.tena')

    # ---------- margens do iPhone (entalhe e barra do início) ----------
    pg.click('.guardada'); pg.wait_for_timeout(300)
    pg.fill('.modal input[type=password]', 'tena123'); pg.keyboard.press('Enter'); pg.wait_for_timeout(1200)
    pg.evaluate("() => { const r = document.documentElement.style; r.setProperty('--sa-t', '47px'); r.setProperty('--sa-b', '34px'); }")
    pg.wait_for_timeout(300)
    m = pg.evaluate("""() => { const bar = document.querySelector('.doca').getBoundingClientRect(); const top = document.querySelector('.topbar').getBoundingClientRect();
      return { barBaixo: innerHeight - bar.bottom, topo: top.top }; }""")
    check('botões de baixo acima da barra do início do iPhone', 22 <= m['barBaixo'] <= 32, m)
    check('barra de cima abaixo da barra de status', m['topo'] >= 47, m)
    pg.screenshot(path=f'{SAIDA}/iphone_inicio.png')
    pg.evaluate("() => { document.documentElement.dataset.theme = 'dark'; }")
    pg.emulate_media(color_scheme='dark'); pg.wait_for_timeout(400)
    pg.screenshot(path=f'{SAIDA}/iphone_inicio_escuro.png')
    pg.emulate_media(color_scheme='light')

    # ---------- versão nova ----------
    sw = open(f'{SITE}/sw.js').read()
    open(f'{SITE}/sw.js', 'w').write(sw.replace("const VERSAO = '", "const VERSAO = 'nova-"))
    pg.evaluate("async () => { const r = await navigator.serviceWorker.getRegistration(); await r.update(); }")
    pg.wait_for_timeout(2500)
    check('versão nova: avisa e oferece abrir agora', 'Versão nova do Trifena' in pg.inner_text('.toasts'), pg.inner_text('.toasts'))
    ks = pg.evaluate("caches.keys()")
    check('versão nova: só o cache novo fica', len(ks) == 1 and 'nova-' in ks[0], ks)
    pg.evaluate("window.dispatchEvent(new CustomEvent('tena:ir', { detail: 'metas' }))"); pg.wait_for_timeout(400)
    pg.click('.toast button:has-text("Abrir agora")'); pg.wait_for_timeout(1800)
    check('"Abrir agora" volta direto para a planilha (que pede a senha dela)', pg.locator('.modal input[type=password]').count() == 1)
    pg.fill('.modal input[type=password]', 'tena123'); pg.keyboard.press('Enter'); pg.wait_for_timeout(1200)
    check('e para a tela onde a pessoa estava', pg.evaluate('window.__tena.store.isOpen') and pg.inner_text('.content h1') == 'Metas', pg.locator('.content h1').all_inner_texts())

    check('sem erros na página', not erros, erros[:3])
    ctx.close()

    # ---------- no computador (Chrome), o mesmo site segue com arquivos ----------
    ctx = b.new_context(viewport={'width': 1440, 'height': 900}, locale='pt-BR')
    pg = ctx.new_page(); pg.goto(URL); pg.wait_for_timeout(1200)
    check('no Chrome do computador: modo arquivo, como o Trifena.html', pg.evaluate('window.__tena.aparelho.MODO_APARELHO') is False and pg.locator('.acao-grande', has_text='Abrir planilha').count() == 1)
    ctx.close()

    # ---------- o Trifena.html de sempre não muda ----------
    pg = b.new_page(); pg.goto(APP); pg.wait_for_timeout(800)
    check('Trifena.html: sem modo aparelho e sem service worker', pg.evaluate('window.__tena.aparelho.MODO_APARELHO') is False and pg.evaluate("!document.querySelector('meta[name=tena-app]')"))
    b.close()

srv.shutdown()
print()
print('FALHAS:', falhas if falhas else 'nenhuma')
sys.exit(1 if falhas else 0)
