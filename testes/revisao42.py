"""4.2: total do extrato no celular, assinaturas do cartão, cor de destaque em tudo (com contraste),
Configurações redesenhadas, sugestões enquanto digita, cor livre e comparação com o mês anterior."""
import re, sys
from playwright.sync_api import sync_playwright
from base import APP, CHROME

falhas = []
def check(n, c, i=''):
    print(('OK   ' if c else 'FALHA') + ' ' + n + (f'  [{i}]' if i else ''))
    if not c: falhas.append(n)

URL = APP

def lum(hexc):
    hexc = hexc.strip().lstrip('#')
    if len(hexc) == 3: hexc = ''.join(c * 2 for c in hexc)
    r, g, b = (int(hexc[i:i + 2], 16) / 255 for i in (0, 2, 4))
    f = lambda c: c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b)

def contraste(a, b):
    x, y = sorted([lum(a), lum(b)], reverse=True)
    return (x + 0.05) / (y + 0.05)

def ir(pg, tela):
    pg.evaluate(f"() => window.dispatchEvent(new CustomEvent('tena:ir', {{ detail: '{tela}' }}))"); pg.wait_for_timeout(700)

def cor(pg, c, tema='claro', escolhida=True):
    pg.evaluate(f"() => window.__tena.store.mutate(() => {{ const s = window.__tena.store; s.setMeta('destaque', '{c}'); s.setMeta('destaque_escolhido', '{'1' if escolhida else '0'}'); s.setMeta('tema', '{tema}'); }})")
    pg.wait_for_timeout(250)

def var(pg, nome):
    return pg.evaluate(f"() => getComputedStyle(document.documentElement).getPropertyValue('{nome}').trim()")

with sync_playwright() as p:
    b = p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
    logs = []

    # ---------- celular ----------
    pg = b.new_page(viewport={'width': 390, 'height': 844}, locale='pt-BR', reduced_motion='reduce', is_mobile=True, has_touch=True)
    pg.on('pageerror', lambda e: logs.append(f'PAGEERROR: {e}'))
    pg.goto(URL); pg.wait_for_timeout(800)
    pg.evaluate("async () => { await window.__tena.file.abrirExemplo(); }"); pg.wait_for_timeout(700)
    ir(pg, 'extrato')
    caixas = pg.evaluate("""() => [...document.querySelectorAll('.extrato-grade tfoot td')].map(td => { const r = td.getBoundingClientRect(); return [td.cellIndex, r.top, r.bottom, r.left, r.right, getComputedStyle(td).display, td.innerText.trim()]; })""")
    vis = [c for c in caixas if c[5] != 'none' and c[6]]
    sobrepoe = any(not (a[2] <= c[1] + 0.5 or c[2] <= a[1] + 0.5) for i, a in enumerate(vis) for c in vis[i + 1:] if not (a[4] <= c[3] or c[4] <= a[3]))
    check('extrato (celular): total do mês sem números sobrepostos', not sobrepoe and len(vis) >= 4, [(c[0], c[6][:22]) for c in vis])
    textos = ' | '.join(c[6] for c in vis)
    check('extrato (celular): total mostra Entradas, Saídas e Saldo no fim do mês', 'R$ 6.900,00' in textos and 'R$ 5.140,69' in textos and 'R$ 13.308,63' in textos, textos[:120])
    rotulos = pg.evaluate("""() => [4,5,6].map(i => getComputedStyle(document.querySelector(`.extrato-grade tfoot td:nth-child(${i})`), '::before').content)""")
    check('extrato (celular): cada valor do total tem o seu rótulo', rotulos == ['"Entradas"', '"Saídas"', '"Saldo no fim do mês"'], rotulos)

    ir(pg, 'config')
    larguras = {}
    for aba in ['Geral', 'Aparência', 'Seções do mês', 'Categorias', 'Contas bancárias', 'Quanto posso gastar', 'Senha e arquivo']:
        pg.locator('.cfg-item', has_text=aba).click(); pg.wait_for_timeout(400)
        larguras[aba] = pg.evaluate("() => document.documentElement.scrollWidth") if pg.locator('.page-head h1').inner_text() == aba else 9999
        pg.locator('.topbar-volta').click(); pg.wait_for_timeout(300)
    check('configurações (celular): cada parte abre na própria tela e volta para a lista', pg.locator('.cfg-item').count() == 7)
    check('configurações (celular): nenhuma parte estoura a largura da tela', all(w <= 391 for w in larguras.values()), larguras)
    pg.locator('.cfg-item', has_text='Contas bancárias').click(); pg.wait_for_timeout(400)
    pos = pg.evaluate("""() => { const li = document.querySelector('.lista-aj li.com-valor'); const v = li.querySelector('.lista-aj-valor').getBoundingClientRect(); const n = li.querySelector('.lista-aj-nome').getBoundingClientRect(); return [v.top < n.bottom + 30, v.right <= innerWidth]; }""")
    check('contas (celular): saldo ao lado do nome, dentro da tela', all(pos), pos)
    pg.close()

    # ---------- computador ----------
    pg = b.new_page(viewport={'width': 1440, 'height': 900}, locale='pt-BR', reduced_motion='reduce')
    pg.on('pageerror', lambda e: logs.append(f'PAGEERROR: {e}'))
    pg.goto(URL); pg.wait_for_timeout(800)
    pg.evaluate("async () => { await window.__tena.file.abrirExemplo(); }"); pg.wait_for_timeout(700)

    # cartões: assinaturas e fatura
    ir(pg, 'cartoes')
    a = pg.evaluate("""() => { const li = document.querySelector('.assinaturas li'); if (!li) return null; const n = li.querySelector('.assin-nome').getBoundingClientRect(), m = li.querySelector('.assin-meta').getBoundingClientRect(); return { empilhado: m.top >= n.bottom - 1, cancelar: !!li.querySelector('.assin-cancelar'), meta: li.querySelector('.assin-meta').innerText, valor: li.querySelector('.assin-valor').innerText }; }""")
    check('assinaturas: nome em cima, custo por ano embaixo', a and a['empilhado'] and 'por ano' in a['meta'], a)
    check('assinaturas: valor por mês e botão "Cancelar" escrito', a and '/mês' in a['valor'] and a['cancelar'], a)
    check('assinaturas: total por ano das assinaturas ativas', pg.locator('.assin-ano', has_text='Por ano').count() == 1)
    alturas = pg.evaluate("() => [...document.querySelectorAll('.fatura-grade tbody tr')].map(tr => Math.round(tr.getBoundingClientRect().height))")
    check('fatura: cada compra numa linha só', alturas and max(alturas) < 52, alturas)
    caixas = pg.evaluate("""() => [...document.querySelectorAll('.add-compra > *')].map(e => { const r = e.getBoundingClientRect(); return [Math.round(r.top), Math.round(r.right)]; })""")
    dentro = pg.evaluate("() => { const f = document.querySelector('.add-compra').getBoundingClientRect(); return [...document.querySelectorAll('.add-compra > *')].every(e => e.getBoundingClientRect().right <= f.right + 1); }")
    tops = sorted(c[0] for c in caixas)
    linhas = 1 + sum(1 for x, y in zip(tops, tops[1:]) if y - x > 8)
    check('compra rápida: campos em duas linhas e a dica, nada sai do quadro', dentro and linhas == 3, (linhas, caixas))

    # cor de destaque: tudo acompanha, com contraste
    ir(pg, 'inicio')
    for c in ['#02505b', '#2563eb', '#16a34a', '#ea580c', '#7c3aed', '#dc2626', '#0891b2', '#ca8a04', '#be185d', '#0d9488', '#4f46e5', '#65a30d', '#475569', '#ffff00', '#00ffff', '#ff00ff', '#ffffff', '#000000', '#e11d48']:
        for tema in ['claro', 'escuro']:
            cor(pg, c, tema)
            acc, acct, br, brt = var(pg, '--accent'), var(pg, '--accent-text'), var(pg, '--broto'), var(pg, '--broto-text')
            fundo = '#ffffff' if tema == 'claro' else var(pg, '--surface')
            ok = contraste(acc, acct) >= 4.5 and contraste(br, brt) >= 4.5 and contraste(acc, fundo) >= 4.5
            if not ok: check(f'contraste da paleta {c} ({tema})', False, (acc, acct, br, brt, fundo))
    check('paleta: contraste mínimo em 19 cores x 2 temas, inclusive extremas (texto sobre a cor e a cor sobre o fundo)', not any('contraste da paleta' in f for f in falhas))
    cor(pg, '#7c3aed', 'claro'); pg.wait_for_timeout(500)  # a cor muda aos poucos
    mais = pg.evaluate("() => getComputedStyle(document.querySelector('.novo-rapido > svg')).backgroundColor")
    painel = pg.evaluate("() => getComputedStyle(document.querySelector('.horizonte')).backgroundImage")
    br = var(pg, '--broto')
    rgb = tuple(int(br.lstrip('#')[i:i + 2], 16) for i in (0, 2, 4))
    check('cor escolhida: o "+" segue a cor', mais.replace(' ', '') == f'rgb({rgb[0]},{rgb[1]},{rgb[2]})', (mais, br))
    hz = var(pg, '--hz-a'); hzrgb = tuple(int(hz.lstrip('#')[i:i + 2], 16) for i in (0, 2, 4))
    check('cor escolhida: o painel do Início segue a cor', f'rgb({hzrgb[0]}, {hzrgb[1]}, {hzrgb[2]})' in painel, (hz, painel[:90]))
    check('cor escolhida: fundos ganham o tom da cor', var(pg, '--bg') not in ('', '#edf2f0'), var(pg, '--bg'))
    cor(pg, '#2563eb', 'claro', escolhida=True)
    check('azul escolhido vale (antes virava a cor da marca)', var(pg, '--accent') == '#2563eb', var(pg, '--accent'))
    cor(pg, '#2563eb', 'claro', escolhida=False)
    check('arquivo antigo com azul padrão continua com a cor da marca', var(pg, '--accent') == '#02505b', var(pg, '--accent'))
    cor(pg, '#02505b', 'claro', escolhida=True)
    check('cor da marca: fundos originais', var(pg, '--bg') in ('', '#edf2f0') and var(pg, '--accent') == '#02505b', (var(pg, '--bg'), var(pg, '--accent')))

    # comparação com o mês anterior nos detalhes da categoria
    pg.locator('.cat-linha').first.hover(); pg.wait_for_timeout(450)
    check('Início: detalhes da categoria comparam com o mês anterior', pg.locator('.pop .pop-nota', has_text='novembro').count() == 1)

    # configurações
    ir(pg, 'config')
    check('configurações: abas acessíveis (role tab)', pg.get_by_role('tab').count() == 7 and pg.get_by_role('tab', name='Geral').get_attribute('aria-selected') == 'true')
    pg.locator('#cg-nome').fill('Finanças da casa'); pg.locator('#cg-nome').press('Enter'); pg.wait_for_timeout(300)
    check('geral: nome salva sozinho ao sair do campo', pg.evaluate("() => window.__tena.store.meta('nome')") == 'Finanças da casa')
    check('geral: mostra "Salvo"', pg.locator('.selo-salvo.on', has_text='Salvo').count() == 1)
    pg.get_by_role('tab', name='Quanto posso gastar').click(); pg.wait_for_timeout(300)
    antes = pg.locator('.cfg-numeros b').first.inner_text()
    pg.locator('#g-margem').fill('500,00'); pg.locator('#g-margem').press('Tab'); pg.wait_for_timeout(300)
    depois = pg.locator('.cfg-numeros b').first.inner_text()
    check('quanto posso gastar: margem salva sozinha e o resultado muda na hora', pg.evaluate("() => window.__tena.store.meta('margem')") == '50000' and antes != depois, (antes, depois))
    pg.get_by_role('tab', name='Seções do mês').click(); pg.wait_for_timeout(300)
    check('seções: cada uma diz o tipo e o uso', pg.locator('.lista-aj-meta', has_text='lançamentos').count() >= 3 and pg.locator('.lista-aj-meta', has_text='automática').count() >= 2)
    pg.get_by_role('tab', name='Categorias').click(); pg.wait_for_timeout(300)
    check('categorias: gasto do mês contra o limite', pg.locator('.lista-aj-barra').count() >= 1 and pg.locator('.lista-aj-meta', has_text='neste mês').count() >= 3)
    pg.get_by_role('tab', name='Aparência').click(); pg.wait_for_timeout(300)
    check('aparência: cores com nome e marcação da escolhida', pg.get_by_role('radio', name='Roxo').count() == 1 and pg.locator('.cores [aria-checked="true"]').count() == 1)
    pg.evaluate("""() => { const i = document.querySelector('.cor-livre input'); i.value = '#e11d48'; i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true })); }"""); pg.wait_for_timeout(300)
    check('cor livre: qualquer cor vira o destaque', pg.evaluate("() => window.__tena.store.meta('destaque')") == '#e11d48' and pg.locator('.cor-livre.on').count() == 1)
    check('cor livre: o nome aparece como personalizada', pg.locator('.linha-aj-dica', has_text='Cor personalizada').count() == 1)

    # sugestões enquanto digita
    pg.locator('.novo-rapido').click(); pg.wait_for_timeout(400)
    pg.locator('#ld-desc').fill(''); pg.locator('#ld-desc').type('aluG'); pg.wait_for_timeout(250)
    check('sugestões: aparecem ao digitar (sem diferenciar maiúsculas)', pg.locator('.sugestoes [role=option]', has_text='Aluguel').count() == 1)
    pg.keyboard.press('ArrowDown'); pg.keyboard.press('Enter'); pg.wait_for_timeout(300)
    r = pg.evaluate("() => ({ d: document.getElementById('ld-desc').value, v: document.getElementById('ld-valor').value, s: document.getElementById('ld-secao').selectedOptions[0].textContent, aberta: !!document.querySelector('.sugestoes') })")
    check('sugestões: escolher preenche descrição, seção e valor', r['d'] == 'Aluguel' and r['v'] == '1.250,00' and r['s'] == 'Gastos fixos' and not r['aberta'], r)
    pg.locator('#ld-desc').fill('Algo totalmente novo'); pg.wait_for_timeout(200)
    check('sugestões: nada aparece quando não há parecido', pg.locator('.sugestoes').count() == 0)
    pg.locator('#ld-desc').fill('mer'); pg.wait_for_timeout(200)
    pg.keyboard.press('Escape'); pg.wait_for_timeout(200)
    check('sugestões: Esc fecha a lista e não a janela', pg.locator('.sugestoes').count() == 0 and pg.locator('.modal').count() == 1)
    check('sem erros na página', not logs, logs[:3])
    b.close()

print('\n' + ('TUDO CERTO' if not falhas else f'{len(falhas)} FALHA(S): ' + '; '.join(falhas)))
sys.exit(1 if falhas else 0)
