import re
from playwright.sync_api import sync_playwright
falhas = []
def check(n, c, i=''):
    print(('OK   ' if c else 'FALHA') + ' ' + n + (f'  [{i}]' if i else ''))
    if not c: falhas.append(n)
URL = '' + (__import__('pathlib').Path(__file__).resolve().parents[1] / 'dist' / 'index.html').as_uri() + ''
AUDITA = r"""() => {
  const lum = (r,g,b) => { const f = c => { c/=255; return c <= 0.03928 ? c/12.92 : Math.pow((c+0.055)/1.055, 2.4); }; return 0.2126*f(r)+0.7152*f(g)+0.0722*f(b); };
  const parse = s => { const m = s.match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return { r:p[0], g:p[1], b:p[2], a: p.length > 3 ? p[3] : 1 }; };
  const fundo = el => { let e = el; while (e && e.nodeType === 1) { const cs = getComputedStyle(e); if (cs.backgroundImage && cs.backgroundImage !== 'none' && !cs.backgroundImage.startsWith('url')) return 'grad'; const c = parse(cs.backgroundColor); if (c && c.a > 0.5) return c; e = e.parentElement; } return parse(getComputedStyle(document.body).backgroundColor); };
  let pequenos = [], baixos = [];
  for (const el of document.querySelectorAll('body *')) {
    if (el.closest('.sr-only, .cab-oculto, .nav-item, kbd, .seg-txt, .novo-rapido')) continue;
    const txt = [...el.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join('').trim();
    if (!txt) continue;
    const r = el.getBoundingClientRect(); if (r.width < 1 || r.height < 1) continue;
    const cs = getComputedStyle(el); if (cs.visibility === 'hidden' || parseFloat(cs.opacity) < 0.05) continue;
    const fs = parseFloat(cs.fontSize);
    if (fs < 12.95) pequenos.push(txt.slice(0, 25) + ' ' + fs);
    if (el.namespaceURI === 'http://www.w3.org/2000/svg') continue;
    const c = parse(cs.color), f = fundo(el);
    if (c && f && f !== 'grad' && c.a >= 1) { const l1 = lum(c.r,c.g,c.b), l2 = lum(f.r,f.g,f.b); const ratio = (Math.max(l1,l2)+0.05)/(Math.min(l1,l2)+0.05); const grande = fs >= 24 || (fs >= 18.66 && parseInt(cs.fontWeight) >= 700); if (ratio < (grande ? 3 : 4.5)) baixos.push(txt.slice(0, 25) + ' ' + ratio.toFixed(2)); }
  }
  return { pequenos: pequenos.slice(0, 5), np: pequenos.length, baixos: baixos.slice(0, 5), nb: baixos.length };
}"""
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=__import__('os').environ.get('CHROME', '/usr/bin/google-chrome'), args=['--no-sandbox'])
    logs = []
    def pagina(**kw):
        pg = b.new_page(locale='pt-BR', **kw)
        pg.on('pageerror', lambda e: logs.append(f'PAGEERROR: {e}'))
        pg.on('console', lambda m: logs.append(m.text) if m.type == 'error' else None)
        return pg
    # ícone da nova planilha no escuro
    pg = pagina(viewport={'width': 1440, 'height': 900}, color_scheme='dark', reduced_motion='reduce')
    pg.goto(URL); pg.wait_for_timeout(900)
    cor = pg.evaluate("() => { const cs = getComputedStyle(document.querySelector('.acao-grande.principal .ic')); return [cs.color, cs.backgroundColor]; }")
    check('ícone de nova planilha legível no escuro', cor[0] == 'rgb(3, 38, 28)' and cor[1] == 'rgb(47, 208, 127)', cor)
    pg.close()

    pg = pagina(viewport={'width': 1440, 'height': 900}, reduced_motion='reduce')
    pg.goto(URL); pg.wait_for_timeout(900)
    pg.evaluate("async () => { await window.__tena.file.abrirExemplo(); }"); pg.wait_for_timeout(1000)
    # balão: passar o mouse e Esc
    pg.locator('.faixa .kpi').first.hover(); pg.wait_for_timeout(450)
    check('passar o mouse em "Saldo hoje" abre o balão das contas', pg.locator('.pop', has_text='Saldo por conta').count() == 1)
    pg.keyboard.press('Escape'); pg.wait_for_timeout(200)
    check('Esc fecha o balão', pg.locator('.pop').count() == 0)
    # conferir saldo pelo Início
    pg.locator('.faixa .kpi').first.click(); pg.wait_for_timeout(300)
    pg.locator('.pop button', has_text='Conferir').first.click(); pg.wait_for_timeout(400)
    pg.locator('#cs-real').fill('7800'); pg.wait_for_timeout(150)
    pg.locator('.modal').get_by_role('button', name=re.compile('Lançar ajuste')).click(); pg.wait_for_timeout(400)
    s = pg.evaluate("() => { const c = window.__tena.ops.contas()[0]; return window.__tena.calc.saldoHoje(c.id); }")
    check('conferir com o banco pelo Início ajusta o saldo', s == 780000, s)
    # Mês enxuto
    pg.evaluate("() => window.dispatchEvent(new CustomEvent('tena:ir', { detail: 'mes' }))"); pg.wait_for_timeout(700)
    cab = pg.evaluate("() => [...document.querySelectorAll('.mes-grade thead')].every(t => t.getBoundingClientRect().height < 2)")
    check('Mês sem cabeçalhos de tabela repetidos', cab)
    check('cada seção mostra um resumo só', pg.locator('.secao-resumo').count() >= 4 and pg.locator('.secao-tot').count() == 0)
    check('etiquetas "fixa" viraram ícones', pg.locator('.mes-grade .tag', has_text='fixa').count() == 0 and pg.locator('.mes-grade .tag-ic').count() > 3)
    pg.locator('.secao-resumo').first.hover(); pg.wait_for_timeout(450)
    check('balão do resumo da seção mostra previsto, pago e falta', pg.locator('.pop', has_text='Previsto no mês').count() == 1)
    pg.mouse.move(5, 5); pg.wait_for_timeout(300)
    # valor pago diferente aparece embaixo do valor
    # (uma conta deste mês criada aqui, para o teste valer em qualquer dia)
    r = pg.evaluate("""() => { const t = window.__tena, s = t.store, o = t.ops; const hoje = s.value("SELECT date('now','localtime')");
      const saida = s.value("SELECT id FROM secoes WHERE tipo = 'saida' AND sistema IS NULL ORDER BY ordem LIMIT 1");
      const id = o.criarLancamento({ descricao: 'Conta teste', secao_id: saida, categoria_id: null, conta_id: o.contaPadraoId(), valor: 10000, vencimento: hoje, repetir: 'nao' });
      o.marcarPago(id, true, 9000, hoje); return id; }""")
    pg.wait_for_timeout(400)
    check('valor pago diferente aparece como "pago R$ 90,00"', pg.locator('.pago-dif', has_text='pago R$ 90,00').count() == 1)
    # calendário
    pg.get_by_role('radio', name='Calendário').click(); pg.wait_for_timeout(500)
    check('calendário aparece', pg.locator('.cal-dia').count() >= 28)
    pg.locator('.cal-dia', has_text=re.compile(r'^20')).first.click(); pg.wait_for_timeout(300)
    det = pg.locator('.cal-detalhe').inner_text()
    check('tocar no dia 20 lista as contas do dia', 'Internet e celular' in det and 'DAS do MEI' in det, det.replace('\n', ' | ')[:80])
    pg.evaluate("""() => { const t = window.__tena, s = t.store, o = t.ops; const hoje = s.value("SELECT date('now','localtime')");
      const saida = s.value("SELECT id FROM secoes WHERE tipo = 'saida' AND sistema IS NULL ORDER BY ordem LIMIT 1");
      o.criarLancamento({ descricao: 'Conta do calendário', secao_id: saida, categoria_id: null, conta_id: o.contaPadraoId(), valor: 5000, vencimento: hoje, repetir: 'nao' }); }""")
    pg.wait_for_timeout(400)
    dia = pg.evaluate("() => new Date().getDate()")
    pg.locator('.cal-dia', has_text=re.compile(rf'^{dia}(?!\\d)')).first.click(); pg.wait_for_timeout(300)
    pg.locator('xpath=//*[contains(@class,"cal-detalhe")]//*[contains(text(),"Conta do calendário")]/ancestor::*[.//button[contains(@class,"paybox")]][1]//button[contains(@class,"paybox")]').first.click(); pg.wait_for_timeout(400)
    st = pg.evaluate("() => window.__tena.store.value(\"SELECT status FROM lancamentos WHERE descricao = 'Conta do calendário'\")")
    check('pagar pelo calendário', st == 'pago', st)
    pg.get_by_role('button', name='Lançar neste dia').click(); pg.wait_for_timeout(400)
    data = pg.evaluate("() => document.querySelector('.modal input[type=date]')?.value")
    hoje_iso = pg.evaluate("() => window.__tena.store.value(\"SELECT date('now','localtime')\")")
    check('"Lançar neste dia" já vem com a data do dia escolhido', data == hoje_iso, data)
    pg.keyboard.press('Escape'); pg.wait_for_timeout(300)
    pg.get_by_role('radio', name='Lista').click(); pg.wait_for_timeout(300)
    # "+" e tecla N
    pg.evaluate("() => window.dispatchEvent(new CustomEvent('tena:ir', { detail: 'metas' }))"); pg.wait_for_timeout(600)
    pg.keyboard.press('n'); pg.wait_for_timeout(400)
    check('tecla N abre novo gasto em Gastos extras', pg.locator('.modal-head', has_text='Novo gasto').count() == 1)
    pg.locator('.modal input').first.fill('Pão de queijo')
    pg.locator('.modal .input.money').first.fill('1250')
    pg.locator('.modal').get_by_role('button', name='Adicionar', exact=True).click(); pg.wait_for_timeout(400)
    n = pg.evaluate("() => window.__tena.store.value(\"SELECT count(*) FROM lancamentos l JOIN secoes s ON s.id = l.secao_id WHERE l.descricao = 'Pão de queijo' AND s.nome = 'Gastos extras'\")")
    check('gasto rápido salvo', n == 1, n)
    # Ano sem meses vazios
    pg.evaluate("() => window.dispatchEvent(new CustomEvent('tena:ir', { detail: 'ano' }))"); pg.wait_for_timeout(700)
    check('Ano junta os meses antes do início numa linha', pg.locator('.antes-inicio').count() == 1 and pg.locator('text=antes do início').count() == 1)
    # auditoria de letras e contraste
    for tema in ['light', 'dark']:
        for larg in [1440, 390]:
            a = pagina(viewport={'width': larg, 'height': 900}, color_scheme=tema, reduced_motion='reduce', is_mobile=larg < 600, has_touch=larg < 600)
            a.goto(URL); a.wait_for_timeout(700)
            a.evaluate("async () => { await window.__tena.file.abrirExemplo(); }")
            if tema == 'dark': a.evaluate("() => window.__tena.store.mutate(() => window.__tena.store.setMeta('tema', 'escuro'))")
            a.wait_for_timeout(500)
            tot_p = tot_b = 0; ex_p = []; ex_b = []
            for t in ['inicio', 'mes', 'extrato', 'cartoes', 'financiamentos', 'metas', 'memorias', 'ano', 'lancamentos', 'fixas', 'config']:
                a.evaluate(f"() => window.dispatchEvent(new CustomEvent('tena:ir', {{ detail: '{t}' }}))"); a.wait_for_timeout(450)
                r = a.evaluate(AUDITA); tot_p += r['np']; tot_b += r['nb']; ex_p += r['pequenos'][:2]; ex_b += [f'{t}: ' + x for x in r['baixos'][:2]]
            check(f'letras com pelo menos 13 px ({tema}, {larg} px)', tot_p == 0, ex_p[:4])
            check(f'contraste mínimo de leitura ({tema}, {larg} px)', tot_b == 0, ex_b[:4])
            a.close()
    print('\n'.join(logs) or 'sem erros no console')
    print('RESULTADO:', 'TUDO OK' if not falhas else f'{len(falhas)} FALHA(S): ' + ', '.join(falhas))
    b.close()
