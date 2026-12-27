"""Um iPhone de mentira no Chrome, com dedo de verdade: os toques passam pelo protocolo do navegador
(Input.dispatchTouchEvent), então rolagem, touchstart/touchmove/touchend e cliques acontecem como num aparelho."""
import http.server, os, shutil, socketserver, threading, time
from base import SAIDA

UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1'

INICIO = """
for (const k of ['showSaveFilePicker', 'showOpenFilePicker', 'showDirectoryPicker']) {
  try { delete window[k]; } catch (e) {}
  if (typeof window[k] === 'function') Object.defineProperty(window, k, { value: undefined, configurable: true });
}
window.__compartilhados = [];
navigator.canShare = (d) => !!(d && d.files && d.files.length);
navigator.share = async (d) => { window.__compartilhados.push(...d.files); };
const mm = window.matchMedia.bind(window);
window.matchMedia = (q) => q.includes('display-mode: standalone')
  ? { matches: true, media: q, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent() { return false; } }
  : mm(q);
const st = document.createElement('style');
st.textContent = ':root{--sa-t:0px!important;--sa-b:34px!important;--sa-l:0px!important;--sa-r:0px!important}';
const por = () => document.documentElement ? document.documentElement.appendChild(st) : setTimeout(por, 0);
por();
"""

def servir(pasta, porta):
    """Serve uma cópia da pasta em http://localhost:<porta>/ (o service worker precisa de http). Devolve (url, pasta servida)."""
    site = f'{SAIDA}/site-{porta}'
    shutil.rmtree(site, ignore_errors=True); shutil.copytree(pasta, site)
    class H(http.server.SimpleHTTPRequestHandler):
        def __init__(s, *a, **k): super().__init__(*a, directory=site, **k)
        def log_message(s, *a): pass
    socketserver.ThreadingTCPServer.allow_reuse_address = True
    srv = socketserver.ThreadingTCPServer(('127.0.0.1', porta), H)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return f'http://localhost:{porta}/', site

class Fone:
    def __init__(self, navegador, url, largura=402, altura=812, escuro=True, movimento='no-preference', extra=''):
        self.w, self.h = largura, altura
        self.ctx = navegador.new_context(viewport={'width': largura, 'height': altura}, device_scale_factor=2, is_mobile=True, has_touch=True, user_agent=UA,
                                         locale='pt-BR', color_scheme='dark' if escuro else 'light', reduced_motion=movimento)
        self.ctx.add_init_script(INICIO + extra)
        self.pg = self.ctx.new_page(); self.erros = []
        self.pg.on('pageerror', lambda e: self.erros.append(str(e)))
        self.pg.on('console', lambda m: m.type == 'error' and self.erros.append(m.text))
        self.cdp = self.ctx.new_cdp_session(self.pg)
        self.pg.goto(url); self.pg.wait_for_timeout(1000)

    def espera(self, ms): self.pg.wait_for_timeout(ms)
    def ev(self, js, *a): return self.pg.evaluate(js, *a)

    def _toque(self, tipo, pontos):
        self.cdp.send('Input.dispatchTouchEvent', {'type': tipo, 'touchPoints': [{'x': x, 'y': y, 'id': i} for i, (x, y) in enumerate(pontos)]})

    def arrastar(self, x0, y0, x1, y1, ms=260, passos=14, soltar=True, espera=650, parar=0):
        """Dedo que desce em (x0, y0), anda até (x1, y1) e sobe. `parar`: ms parado antes de soltar (sem velocidade)."""
        self._toque('touchStart', [(x0, y0)])
        for i in range(1, passos + 1):
            k = i / passos
            self._toque('touchMove', [(x0 + (x1 - x0) * k, y0 + (y1 - y0) * k)])
            time.sleep(ms / passos / 1000)
        if parar:
            for _ in range(4):
                time.sleep(parar / 4000); self._toque('touchMove', [(x1, y1)])
        if soltar:
            self._toque('touchEnd', [])
            self.espera(espera)

    def soltar(self, espera=650): self._toque('touchEnd', []); self.espera(espera)

    def tocar(self, x, y, espera=450):
        self._toque('touchStart', [(x, y)]); time.sleep(0.05); self._toque('touchEnd', []); self.espera(espera)

    def meio(self, sel, n=0):
        b = self.pg.locator(sel).nth(n).bounding_box(); return b['x'] + b['width'] / 2, b['y'] + b['height'] / 2

    def tocar_em(self, sel, n=0, espera=450):
        self.pg.locator(sel).nth(n).scroll_into_view_if_needed(); self.tocar(*self.meio(sel, n), espera=espera)

    def voltar(self, y=400, **k): self.arrastar(4, y, 330, y + 12, **k)

    def menu(self, rotulo, espera=600):
        self.tocar_em('.doca-menu'); self.tocar_em(f'.painel-telas button:has-text("{rotulo}")', espera=espera)

    def titulo(self):
        return self.ev("(() => { const c = document.querySelector('.main > .content'); const t = c?.querySelector('.mes-titulo') ?? c?.querySelector('h1'); return t ? t.textContent.trim() : ''; })()")

    def rolagem(self): return self.ev('Math.round(window.scrollY)')
    def foto(self, caminho): self.pg.screenshot(path=caminho)
    def fechar(self): self.ctx.close()
