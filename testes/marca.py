"""5.5: o app se chama Trifena; o assistente continua Tena AI, e os arquivos continuam .tena.
Passa por todas as telas (computador e celular) atrás do nome antigo e confere o que sai do app: PDF, Excel, agenda e o site do iPhone."""
import base64, io, json, os, re, shutil, subprocess, sys, zipfile
from playwright.sync_api import sync_playwright
from base import ANTIGO, APP, APP_IPHONE, CHROME, SAIDA

falhas = []
def check(n, c, i=''):
    print(('OK   ' if c else 'FALHA') + ' ' + n + (f'  [{i}]' if i != '' else ''))
    if not c: falhas.append(n)

TELAS = ['inicio', 'assistente', 'mes', 'extrato', 'cartoes', 'financiamentos', 'metas', 'memorias', 'ano', 'lancamentos', 'fixas', 'config']
# "Tena" sozinho só pode ser o assistente (Tena AI) ou a homenagem na ajuda.
def sobra(txt): return [l.strip()[:90] for l in txt.split('\n') if re.search(r'\bTena\b(?! AI)', l) and 'homenagem' not in l]

with sync_playwright() as p:
    b = p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
    for nome, tela in {'computador': dict(viewport={'width': 1280, 'height': 900}), 'celular': dict(viewport={'width': 402, 'height': 812}, is_mobile=True, has_touch=True)}.items():
        ctx = b.new_context(locale='pt-BR', **tela); pg = ctx.new_page(); erros = []
        pg.on('pageerror', lambda e: erros.append(str(e)))
        pg.goto(APP); pg.wait_for_timeout(1500)
        check(f'{nome}: o nome desenhado é Trifena, com a folha no i', pg.locator('.welcome-nome svg[aria-label="Trifena"] path').count() == 2 and pg.title().startswith('Trifena'), pg.title())
        s = {'boas-vindas': sobra(pg.inner_text('body'))}
        pg.evaluate('__tena.file.abrirExemplo()'); pg.wait_for_timeout(900)
        for t in TELAS:
            pg.evaluate("(t) => window.dispatchEvent(new CustomEvent('tena:ir', { detail: t }))", t); pg.wait_for_timeout(400)
            s[t] = sobra(pg.inner_text('body')) + sobra('\n'.join(pg.evaluate("[...document.querySelectorAll('[title], [aria-label]')].map((e) => (e.title || '') + '\\n' + (e.getAttribute('aria-label') || '')).filter((x) => !/Mensagem para o Tena|Conversa com o Tena/.test(x))")))
        if nome == 'computador': pg.locator('.nav-item', has_text='Como usar').click()
        else: pg.locator('.doca-menu').click(); pg.wait_for_timeout(400); pg.locator('.painel-acoes button', has_text='Como usar').click()
        pg.wait_for_timeout(500); ajuda = pg.inner_text('.modal'); s['ajuda'] = sobra(ajuda)
        check(f'{nome}: a ajuda diz a versão e a homenagem', 'Trifena, versão 5.' in ajuda and 'homenagem à Trifena, a Tena' in ajuda)
        s = {k: v for k, v in s.items() if v}
        check(f'{nome}: nenhuma tela com o nome antigo', not s, s)
        check(f'{nome}: o assistente continua Tena AI', pg.locator('.nav-item', has_text='Tena AI').count() == 1 if nome == 'computador' else 'Tena AI' in ajuda)
        check(f'{nome}: nenhum erro', not erros, erros)
        if nome == 'computador':
            pdf = base64.b64decode(pg.evaluate("(() => { const d = __tena.pdf.pdfExtrato(new Date().toISOString().slice(0, 7)); let s = ''; for (let i = 0; i < d.bytes.length; i += 8192) s += String.fromCharCode(...d.bytes.subarray(i, i + 8192)); return btoa(s); })()"))
            open(f'{SAIDA}/marca.pdf', 'wb').write(pdf)
            check('PDF feito pelo Trifena', b'/Producer (Trifena)' in pdf and b'(Tena)' not in pdf)
            if shutil.which('pdftotext'):
                t = subprocess.run(['pdftotext', '-layout', f'{SAIDA}/marca.pdf', '-'], capture_output=True, text=True).stdout
                check('rodapé do PDF com o nome novo', 'Trifena ·' in t and not sobra(t), sobra(t))
            x = zipfile.ZipFile(io.BytesIO(base64.b64decode(pg.evaluate("(async () => { const r = await __tena.montarExcel(new Date().getFullYear()); const u = new Uint8Array(r instanceof Blob ? await r.arrayBuffer() : r); let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(s); })()"))))
            tudo = ' '.join(x.read(n).decode('utf-8', 'ignore') for n in x.namelist() if n.endswith('.xml'))
            check('Excel feito pelo Trifena', 'Gerado pelo Trifena' in tudo and '<dc:creator>Trifena<' in tudo and not re.search(r'\bTena\b(?! AI)', tudo))
            # planilhas antigas: .tena desta e de versões anteriores e .compasso
            v1 = base64.b64encode(open(ANTIGO, 'rb').read()).decode()
            r = pg.evaluate("""async (b64) => { const u = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)); await __tena.file.carregar(u, 'Antiga.compasso', null); return [__tena.store.isOpen, __tena.store.file.fileName, __tena.store.value('SELECT count(*) FROM lancamentos')]; }""", v1)
            check('planilha antiga (.compasso) abre', r[0] and r[2] > 0, r)
            r = pg.evaluate("""async () => { const u = __tena.store.exportBytes(); await __tena.file.carregar(u, 'Minhas finanças.tena', null); return [__tena.store.isOpen, __tena.store.file.fileName]; }""")
            check('planilha .tena abre com o mesmo nome', r == [True, 'Minhas finanças.tena'], r)
        ctx.close()
    b.close()

man = json.load(open(f'{APP_IPHONE}/manifest.webmanifest', encoding='utf-8')); html = open(f'{APP_IPHONE}/index.html', encoding='utf-8').read()
check('iPhone: o ícone novo se chama Trifena', man['name'] == man['short_name'] == 'Trifena' and '<meta name="apple-mobile-web-app-title" content="Trifena" />' in html, man['short_name'])
print(f'\nFALHAS: {falhas if falhas else "nenhuma"}')
sys.exit(1 if falhas else 0)
