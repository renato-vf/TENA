"""Auditoria de todas as telas e janelas: letra mínima de 13 px, contraste de leitura, largura, nomes para leitores de tela
e, no celular, alvos de toque de pelo menos 40 px e campos com letra de 16 px (sem o zoom do iPhone).
Uso: auditoria.py light|dark <largura> [grande|enorme]"""
import sys, json, collections, re
from playwright.sync_api import sync_playwright
from base import APP, CHROME
JS = r"""() => {
  const lum = (r,g,b) => { const f = c => { c/=255; return c <= 0.03928 ? c/12.92 : Math.pow((c+0.055)/1.055, 2.4); }; return 0.2126*f(r)+0.7152*f(g)+0.0722*f(b); };
  const parse = s => { const m = s.match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return { r:p[0], g:p[1], b:p[2], a: p.length > 3 ? p[3] : 1 }; };
  const fundo = el => { let e = el; let cor = null; while (e && e.nodeType === 1) { const cs = getComputedStyle(e); if (cs.backgroundImage && cs.backgroundImage !== 'none' && !cs.backgroundImage.startsWith('url')) return 'grad'; const c = parse(cs.backgroundColor); if (c && c.a > 0.5) return c; e = e.parentElement; } return parse(getComputedStyle(document.body).backgroundColor); };
  const out = [];
  const vis = el => { const r = el.getBoundingClientRect(); if (r.width < 1 || r.height < 1) return false; const cs = getComputedStyle(el); return cs.visibility !== 'hidden' && cs.display !== 'none' && parseFloat(cs.opacity) > 0.05; };
  for (const el of document.querySelectorAll('body *')) {
    if (el.closest('.sr-only')) continue;
    const txt = [...el.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join('').trim();
    if (!txt) continue;
    if (!vis(el)) continue;
    const cs = getComputedStyle(el);
    const fs = parseFloat(cs.fontSize);
    const sig = el.tagName.toLowerCase() + (typeof el.className === 'string' && el.className ? '.' + el.className.trim().split(/\s+/).slice(0,3).join('.') : (el.className && el.className.baseVal ? '.' + el.className.baseVal.split(/\s+/)[0] : '')) + ' < ' + (el.parentElement ? (el.parentElement.className && typeof el.parentElement.className === 'string' ? el.parentElement.className.split(/\s+/)[0] : el.parentElement.tagName.toLowerCase()) : '');
    let ratio = null;
    if (el.namespaceURI !== 'http://www.w3.org/2000/svg') {
      const c = parse(cs.color); const f = fundo(el);
      if (c && f && f !== 'grad') { const l1 = lum(c.r,c.g,c.b), l2 = lum(f.r,f.g,f.b); ratio = (Math.max(l1,l2)+0.05)/(Math.min(l1,l2)+0.05); if (c.a < 1) ratio = null; }
    }
    const bold = parseInt(cs.fontWeight) >= 700;
    const grande = fs >= 24 || (fs >= 18.66 && bold);
    out.push({ sig, fs: Math.round(fs*10)/10, txt: txt.slice(0,40), ratio: ratio ? Math.round(ratio*100)/100 : null, grande });
  }
  return out;
}"""
SEM_NOME = r"""() => [...document.querySelectorAll('button, a[href], [role=button], [role=tab], [role=switch], [role=radio], [role=option], input:not([type=hidden]), select, textarea')]
  .filter(el => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' && !el.closest('[aria-hidden=true]'); })
  .filter(el => {
    const lb = el.getAttribute('aria-labelledby');
    const n = (el.getAttribute('aria-label') || '').trim() || (lb && (document.getElementById(lb)?.textContent || '').trim()) || (el.labels && el.labels.length ? el.labels[0].textContent.trim() : '') || (el.title || '').trim() || (el.textContent || '').trim() || (el.placeholder || '').trim();
    return !n;
  }).map(el => el.outerHTML.replace(/\s+/g, ' ').slice(0, 140))"""
TOQUE = r"""() => { const out = [];
  for (const el of document.querySelectorAll('button, a[href], [role=button], [role=switch], input, select, textarea, summary')) {
    const r = el.getBoundingClientRect(); const cs = getComputedStyle(el);
    if (r.width < 1 || r.height < 1 || cs.visibility === 'hidden' || el.closest('[aria-hidden=true], [inert]')) continue;
    if (/INPUT|SELECT|TEXTAREA/.test(el.tagName) && !['checkbox', 'radio', 'range', 'color'].includes(el.type) && parseFloat(cs.fontSize) < 16) out.push(['campo ' + cs.fontSize, el.outerHTML.slice(0, 90)]);
    // a área que recebe o toque pode ser maior que o desenho (::after)
    const af = getComputedStyle(el, '::after'); let h = r.height, w = r.width;
    if (af.content !== 'none' && af.position === 'absolute') { h = Math.max(h, r.height - parseFloat(af.top || 0) - parseFloat(af.bottom || 0)); w = Math.max(w, r.width - parseFloat(af.left || 0) - parseFloat(af.right || 0)); }
    if ((h < 40 || w < 36) && !el.closest('p, label, .linha-aj-dica') && el.type !== 'checkbox' && el.type !== 'range') out.push([`${Math.round(w)}x${Math.round(h)}`, (el.className || el.tagName) + ' ' + (el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 30)]);
  }
  return out; }"""
tema, largura = sys.argv[1], int(sys.argv[2])
fonte = sys.argv[3] if len(sys.argv) > 3 else 'normal'
cel = largura < 600
telas = ['inicio','assistente','mes','extrato','cartoes','financiamentos','metas','memorias','ano','lancamentos','fixas','config']
pequenos = collections.Counter(); ex_p = {}; contraste = collections.Counter(); ex_c = {}
toques = {}; estouro = []; sem_nome = collections.Counter(); ex_n = {}; nao_cabe = []; nao_abriu = []; erros = []
CONHECIDOS_P = ('kbd', 'nav-label')
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
    kw = dict(viewport={'width': largura, 'height': 844 if cel else 900}, locale='pt-BR', color_scheme=tema, reduced_motion='reduce')
    if cel: kw.update(is_mobile=True, has_touch=True)
    pg = b.new_page(**kw)
    pg.on('pageerror', lambda e: erros.append(str(e)[:160]))
    pg.on('console', lambda m: erros.append(m.text[:160]) if m.type == 'error' and 'net::' not in m.text else None)
    pg.goto(APP); pg.wait_for_timeout(1200)
    def coleta(nome, escopo=None):
        for r in pg.evaluate(JS):
            if r['fs'] < 13 and not any(k in r['sig'] for k in CONHECIDOS_P):
                k = (r['sig'], r['fs']); pequenos[k] += 1; ex_p.setdefault(k, (nome, r['txt']))
            if r['ratio'] is not None and r['ratio'] < (3 if r['grande'] else 4.5) and 'nav-label' not in r['sig']:
                k = (r['sig'], r['ratio']); contraste[k] += 1; ex_c.setdefault(k, (nome, r['txt'], r['fs']))
        for h in pg.evaluate(SEM_NOME):
            k = re.sub(r'(id|for|aria-controls|aria-activedescendant)="[^"]*"', '', h)[:100]; sem_nome[k] += 1; ex_n.setdefault(k, nome)
        if cel:
            for q, d in pg.evaluate(TOQUE): toques.setdefault((q, d), nome)
        if pg.evaluate("() => document.documentElement.scrollWidth > innerWidth + 1"):
            estouro.append((nome, pg.evaluate("() => document.documentElement.scrollWidth")))
        m = pg.evaluate("() => { const m = document.querySelector('.modal'); if (!m) return null; const r = m.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.right), Math.round(r.bottom), innerWidth, innerHeight]; }")
        if m and (m[0] < 0 or m[1] < 0 or m[2] > m[4] + 1 or m[3] > m[5] + 1): nao_cabe.append((nome, m))
    def fechar():
        for _ in range(3):
            if not pg.locator('.modal, .busca').count(): return
            pg.keyboard.press('Escape'); pg.wait_for_timeout(300)
            bt = pg.locator('.modal').get_by_role('button', name=re.compile('^(Descartar|Sair sem salvar|Fechar sem salvar)'))
            if bt.count(): bt.first.click(); pg.wait_for_timeout(250)
    def janela(nome, abrir):
        try:
            abrir(); pg.wait_for_timeout(500)
            if not pg.locator('.modal, .busca').count(): nao_abriu.append(nome); return
            coleta(nome)
        except Exception as e:
            nao_abriu.append(f'{nome} ({type(e).__name__})')
        finally:
            fechar()
    def botao(nome, exato=False):
        return lambda: pg.get_by_role('button', name=nome, exact=exato).first.click(timeout=3000)
    def ir(t):
        pg.evaluate(f"() => window.dispatchEvent(new CustomEvent('tena:ir', {{ detail: '{t}' }}))"); pg.wait_for_timeout(800)
    coleta('boasvindas')
    janela('nova planilha', lambda: pg.locator('.acao-grande.principal').click())
    pg.evaluate("async () => { await window.__tena.file.abrirExemplo(); }"); pg.wait_for_timeout(800)
    if tema == 'dark': pg.evaluate("() => window.__tena.store.mutate(() => window.__tena.store.setMeta('tema', 'escuro'))"); pg.wait_for_timeout(300)
    if fonte != 'normal': pg.evaluate(f"() => window.__tena.ops.setPreferencias({{ fonte: '{fonte}' }})"); pg.wait_for_timeout(300)
    for t in telas:
        ir(t)
        if t == 'assistente':
            coleta('assistente vazio')
            for frase in ['abasteci o carro 150 no cartão principal', 'paguei a fatura', 'quanto posso gastar?', 'almocei 35']:
                pg.get_by_label('Mensagem para o Tena').fill(frase); pg.get_by_label('Mensagem para o Tena').press('Enter'); pg.wait_for_timeout(400)
            pg.locator('.ia-msg.tena').last.get_by_role('button', name='Desfazer').click(); pg.wait_for_timeout(300)
            janela('editar pelo Tena AI', lambda: pg.locator('.ia-msg.tena').filter(has=pg.get_by_role('button', name='Editar')).first.get_by_role('button', name='Editar').click())
        coleta(t)
        if t == 'inicio':
            janela('novo lançamento', lambda: pg.locator('.doca-novo' if cel else '.novo-rapido').click())
            janela('busca rápida', lambda: pg.keyboard.press('Control+k'))
            janela('como usar', lambda: pg.locator('.nav-item', has_text='Como usar').click() if not cel else (pg.locator('.doca-menu').click(), pg.wait_for_timeout(300), pg.locator('.painel-acoes button', has_text='Como usar').click()))
            if cel:
                pg.locator('.doca-menu').click(); pg.wait_for_timeout(400); coleta('o menu'); pg.locator('.doca-menu').click(); pg.wait_for_timeout(300)
        if t == 'mes':
            def abrir_edicao():
                pg.locator('.toast').first.wait_for(state='detached', timeout=9000)  # a dica do gesto de voltar passa por cima da primeira linha
                pg.locator('.mes-grade .w-acoes .icon-btn').first.click(force=True); pg.wait_for_timeout(300)
                if not pg.locator('.modal').count():
                    pg.locator('.menu button, [role=menuitem]').filter(has_text=re.compile('Editar')).first.click(timeout=2000)
            janela('editar lançamento', abrir_edicao)
        if t == 'cartoes':
            janela('nova compra', botao('Nova compra'))
            janela('novo cartão', botao('Novo cartão'))
            janela('posso comprar', botao('Posso comprar?'))
            janela('pagar fatura', botao('Pagar fatura'))
        if t == 'financiamentos':
            janela('novo financiamento', botao('Novo financiamento'))
            janela('adiantar parcelas', botao(re.compile('Adiantar')))
        if t == 'metas':
            janela('nova meta', botao('Nova meta'))
            janela('guardar na meta', botao(re.compile('^Guardar')))
        if t == 'fixas':
            janela('nova fixa', botao(re.compile('^Nova')))
        if t == 'config':
            for aba in ['Aparência','Seções do mês','Categorias','Contas bancárias','Quanto posso gastar','Senha e arquivo']:
                if cel: ir('inicio'); ir('config'); pg.locator('.cfg-item', has_text=aba).click()
                else: pg.get_by_role('tab', name=aba).click()
                pg.wait_for_timeout(350); coleta('config:' + aba)
                if aba == 'Seções do mês': janela('nova seção', botao('Nova seção'))
                if aba == 'Categorias': janela('nova categoria', botao('Nova', True))
                if aba == 'Contas bancárias':
                    janela('nova conta', botao('Nova conta'))
                    janela('conferir saldo', botao('Conferir'))
                if aba == 'Senha e arquivo': janela('proteger com senha', botao('Proteger com senha'))
    b.close()
print(f'##### {tema} {largura}px letra {fonte}')
print('letras < 13px:', sum(pequenos.values())); [print('   ', k, v, ex_p[k]) for k, v in pequenos.most_common(8)]
print('contraste baixo:', sum(contraste.values())); [print('   ', k, v, ex_c[k]) for k, v in contraste.most_common(8)]
print('página mais larga que a tela:', estouro)
print('janelas que não cabem:', nao_cabe)
print('controles sem nome:', sum(sem_nome.values())); [print('   ', v, ex_n[k], k) for k, v in sem_nome.most_common(10)]
print('janelas que não abriram:', nao_abriu)
if cel: print('toques pequenos ou campos com letra pequena:', len(toques)); [print('   ', k, v) for k, v in list(toques.items())[:40]]
print('erros:', erros[:5])
