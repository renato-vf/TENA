"""5.6: o Início começa pelo saldo atual, o gráfico fica numa aba (e nenhum gráfico acende com o dedo que só rola a página)
e o app abre pela tela inicial, a menos que a pessoa escolha a última planilha. Toques de verdade (fone.py)."""
import re, sys
from playwright.sync_api import sync_playwright
from fone import Fone, servir
from base import APP_IPHONE, CHROME, SAIDA

falhas = []
def check(n, c, i=''):
    print(('OK   ' if c else 'FALHA') + ' ' + n + (f'  [{i}]' if i != '' else ''))
    if not c: falhas.append(n)

URL, _ = servir(APP_IPHONE, 8773)
centavos = lambda t: int(re.sub(r'\D', '', t)) * (-1 if re.search(r'[−-]\s?R|R\$\s?[−-]', t) else 1)

with sync_playwright() as p:
    b = p.chromium.launch(executable_path=CHROME, args=['--no-sandbox', '--overscroll-history-navigation=0'])
    f = Fone(b, URL, extra="localStorage.setItem('tena:dica-voltar', '1');")
    f.ev('window.__tena.file.abrirExemplo()'); f.espera(2400)

    # ---------- o saldo atual em destaque, o livre para gastar logo abaixo ----------
    painel = f.pg.inner_text('.horizonte')
    check('o painel começa pelo saldo atual, e o livre para gastar vem logo abaixo', -1 < painel.index('Saldo atual') < painel.index('Livre para gastar até'), painel[:120].replace('\n', ' | '))
    n = f.ev("({ disp: __tena.calc.saldoDisponivelHoje(), total: __tena.calc.saldoHoje(), livre: __tena.calc.livreParaGastar(new Date().toISOString().slice(0, 7)).livre })")
    grande, menor = centavos(f.pg.inner_text('.hz-valor .hz-num .sr-only') or f.pg.locator('.hz-valor .sr-only').text_content()), centavos(f.pg.inner_text('.hz-livre-valor'))
    check('o número grande é o saldo das contas do dia a dia', grande == n['disp'], (grande, n))
    check('o de baixo é o livre para gastar', menor == max(0, n['livre']), (menor, n))
    tam = f.ev("['.hz-num', '.hz-livre-valor'].map((q) => parseFloat(getComputedStyle(document.querySelector(q)).fontSize))")
    check('o saldo é bem maior que o livre para gastar', tam[0] > 1.8 * tam[1], tam)
    check('a poupança não aparece no painel', 'oupança' not in painel and n['total'] != n['disp'])
    faixa = f.pg.locator('.faixa .kpi').first.inner_text()
    check('a soma com a poupança fica embaixo, com outro nome', 'Todas as contas' in faixa and centavos(faixa) == n['total'], faixa.replace('\n', ' '))
    f.tocar_em('.faixa .kpi')
    check('e abre o saldo de cada conta', 'Poupança' in f.pg.inner_text('.pop') and f.pg.locator('.pop .btn', has_text='Conferir').count() >= 2)
    f.tocar(200, 40)
    f.ev("""(() => { const t = __tena, c = t.ops.contas()[0]; const l = t.store.all("SELECT id FROM lancamentos WHERE status = 'aberto' AND conta_id = ? AND valor_previsto > 0 LIMIT 1", [c.id])[0]; t.ops.marcarPago(l.id, true); })()"""); f.espera(1300)
    depois = centavos(f.pg.locator('.hz-valor .sr-only').text_content())
    check('dar baixa numa conta muda o número grande', depois != grande and depois == f.ev('__tena.calc.saldoDisponivelHoje()'), (grande, depois))
    f.ev('__tena.store.undo()'); f.espera(300)

    # ---------- o gráfico numa aba ----------
    aba = f.pg.locator('.hz-aba-botao')
    check('o gráfico fica guardado numa aba, fechada', aba.count() == 1 and aba.get_attribute('aria-expanded') == 'false' and f.pg.locator('.hz-grafico').count() == 0 and 'Próximos 30 dias' in aba.inner_text())
    f.ev('window.scrollTo(0, 0)'); x, y = f.meio('.hz-aba-botao')
    f.arrastar(x, y, x, y - 220)
    check('rolar a página com o dedo em cima da aba não abre nada', f.rolagem() > 120 and f.pg.locator('.hz-grafico').count() == 0, f.rolagem())
    f.ev('window.scrollTo(0, 0)'); f.espera(200); f.tocar_em('.hz-aba-botao', espera=1500)
    m = f.ev("(() => { const g = document.querySelector('.hz-grafico')?.getBoundingClientRect(); return g && { alto: Math.round(g.height), fim: Math.round(g.bottom), doca: Math.round(document.querySelector('.doca').getBoundingClientRect().top) }; })()")
    check('um toque abre o gráfico na mesma página', m and m['alto'] > 150 and aba.get_attribute('aria-expanded') == 'true', m)
    check('e a página sobe o que falta para ele caber', m and m['fim'] <= m['doca'], m)
    f.foto(f'{SAIDA}/inicio_aba.png')
    bolha = lambda: float(f.ev("getComputedStyle(document.querySelector('.hz-bolha')).opacity"))
    # rolar por cima do gráfico: nem durante, nem depois
    x, y = f.meio('.hz-grafico'); r0 = f.rolagem()
    f.arrastar(x, y, x + 6, y - 130, soltar=False); durante = bolha(); f.soltar()
    check('rolar a página por cima do gráfico não acende nada', durante == 0 and bolha() == 0 and f.rolagem() - r0 > 60, (durante, bolha(), r0, f.rolagem()))
    x, y = f.meio('.hz-grafico')
    f.arrastar(x, y, x - 4, y + 120, soltar=False); durante = bolha(); f.soltar()
    check('nem descendo', durante == 0 and bolha() == 0)
    # tocar e deslizar para os lados: aí, sim
    x, y = f.meio('.hz-grafico'); r0 = f.rolagem()
    f.tocar(x, y); check('um toque mostra o saldo daquele dia', bolha() == 1 and 'R$' in f.pg.inner_text('.hz-bolha'), f.pg.inner_text('.hz-bolha').replace('\n', ' '))
    antes = f.pg.inner_text('.hz-bolha-dia')
    f.arrastar(x - 60, y, x + 90, y + 8, soltar=False); dia = f.pg.inner_text('.hz-bolha-dia'); f.soltar(espera=200)
    check('deslizar para os lados percorre os dias, sem rolar a página', dia != antes and bolha() == 1 and f.rolagem() == r0, (antes, dia))
    f.espera(3600); check('e some sozinho depois', bolha() == 0)

    # ---------- os outros gráficos seguem a mesma regra ----------
    for tela, nome in [('inicio', 'barras do Início'), ('extrato', 'saldo dia a dia do Extrato'), ('ano', 'entradas e saídas do Ano')]:
        f.ev(f"window.dispatchEvent(new CustomEvent('tena:ir', {{ detail: '{tela}' }}))"); f.espera(700)
        f.pg.locator('.chart').first.scroll_into_view_if_needed(); f.espera(200)
        x, y = f.meio('.chart'); y = min(max(y, 200), 560); r0 = f.rolagem()
        f.arrastar(x, y, x + 4, y - 120, soltar=False); durante = f.pg.locator('.dica').count(); f.soltar()
        andou = abs(f.rolagem() - r0)
        x, y = f.meio('.chart'); f.tocar(x, y)
        check(f'{nome}: rolar não acende, tocar acende', durante == 0 and andou > 40 and f.pg.locator('.dica').count() == 1, (durante, andou, f.pg.locator('.dica').count()))
    # a aba fica como foi deixada ao voltar; pelo menu, começa fechada
    f.menu('Início'); check('pelo menu, o Início abre com o gráfico guardado', f.pg.locator('.hz-grafico').count() == 0)
    f.tocar_em('.hz-aba-botao', espera=900); f.menu('Metas'); f.voltar()
    check('ao voltar para o Início, o gráfico continua aberto', f.titulo().startswith('Olá') and f.pg.locator('.hz-grafico').count() == 1, f.titulo())
    f.tocar_em('.hz-aba-botao', espera=800); check('outro toque guarda de novo', f.pg.locator('.hz-grafico').count() == 0)

    # ---------- planilha sem nada: sem número inventado ----------
    f.ev("__tena.file.fechar()"); f.espera(500)
    f.ev("""__tena.file.criarNovo({ nome: 'Minhas finanças', dono: 'Ana', modelo: 'pessoal', inicio: new Date().toISOString().slice(0, 10), contaNome: 'Conta principal', saldoInicial: 25000, fonte: 'normal', modo: 'completo', tutorial: false })"""); f.espera(2000)
    painel = f.pg.inner_text('.horizonte')
    check('planilha nova: mostra o saldo e convida a lançar', 'Lance suas entradas' in painel and centavos(f.pg.locator('.hz-valor .sr-only').text_content()) == 25000 and f.pg.locator('.hz-livre-valor').count() == 0 and f.pg.locator('.hz-aba').count() == 0, painel.replace('\n', ' | ')[:160])
    check('com uma conta só, a linha leva o nome dela', 'Conta principal' in f.pg.locator('.faixa .kpi').first.inner_text())

    # ---------- por onde o app começa ----------
    aberta = lambda: f.ev('__tena.store.isOpen')
    recarrega = lambda ms=1400: (f.pg.reload(), f.espera(ms))
    f.espera(1200); recarrega()
    check('ao abrir, o app começa na tela inicial', not aberta() and f.pg.locator('.welcome').count() == 1 and f.pg.locator('.guardada').count() == 1)
    cartao = f.pg.inner_text('.guardada')
    check('com a última planilha pronta para abrir', 'Minhas finanças' in cartao and 'última mudança hoje' in cartao and 'Abrir' in cartao, cartao.replace('\n', ' | '))
    c = f.pg.locator('.guardada').bounding_box()
    check('o cartão está à vista sem rolar e já apareceu', c['y'] + c['height'] < 812 and f.ev("getComputedStyle(document.querySelector('.guardada')).opacity") == '1', c)
    f.foto(f'{SAIDA}/inicio_tela_inicial.png')
    f.tocar(c['x'] + 40, c['y'] + c['height'] / 2, espera=1200)
    check('um toque em qualquer parte do cartão abre a planilha no Início', aberta() and f.titulo().startswith('Olá, Ana'), f.titulo())
    # a escolha nas Configurações
    f.menu('Configurações'); f.tocar_em('.cfg-item:has-text("Geral")', espera=700)
    linha = f.pg.locator('.linha-aj', has_text='Ao abrir o Trifena')
    check('a opção está em Configurações › Geral, com a tela inicial escolhida', linha.count() == 1 and linha.locator('[aria-checked="true"]').inner_text() == 'Tela inicial')
    f.foto(f'{SAIDA}/inicio_config.png')
    f.tocar_em('.linha-aj:has-text("Ao abrir o Trifena") button:has-text("Última planilha")'); recarrega()
    check('escolhendo a última planilha, o app abre direto nela', aberta() and f.pg.locator('.welcome').count() == 0)
    f.menu('Configurações'); f.tocar_em('.cfg-item:has-text("Geral")', espera=700)
    check('e a escolha fica marcada', f.pg.locator('.linha-aj', has_text='Ao abrir o Trifena').locator('[aria-checked="true"]').inner_text() == 'Última planilha')
    f.tocar_em('.linha-aj:has-text("Ao abrir o Trifena") button:has-text("Tela inicial")'); f.menu('Mês')
    # sair do app e voltar
    f.ev("""(() => { let v = 'visible'; Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => v }); const agora = Date.now.bind(Date); let soma = 0; Date.now = () => agora() + soma;
      window.__fora = (min) => { v = 'hidden'; document.dispatchEvent(new Event('visibilitychange')); soma += min * 60000; v = 'visible'; document.dispatchEvent(new Event('visibilitychange')); }; })()""")
    f.ev('__fora(5)'); f.espera(500); check('sair por 5 minutos e voltar: tudo como estava', aberta() and f.pg.locator('.mes-titulo').count() == 1)
    f.tocar_em('.doca-novo', espera=600); f.ev('__fora(60)'); f.espera(500)
    check('com uma janela aberta, nada se perde', aberta() and f.pg.locator('.modal').count() == 1)
    f.pg.keyboard.press('Escape'); f.espera(400)
    f.ev("__tena.ops.setPreferencias({ dono: 'Bia' })"); f.ev('__fora(60)'); f.espera(900)
    check('voltar uma hora depois é como abrir de novo: tela inicial', not aberta() and f.pg.locator('.guardada').count() == 1)
    f.tocar_em('.guardada', espera=1000); check('com a última mudança guardada', f.titulo().startswith('Olá, Bia'), f.titulo())
    # trocar de versão no meio do uso não tira a pessoa do lugar
    f.menu('Extrato do mês'); f.ev("""sessionStorage.setItem('tena:retomar', JSON.stringify({ tela: 'extrato' }))"""); recarrega()
    check('ao recarregar para trocar de versão, volta para onde estava', aberta() and 'Extrato' in f.pg.inner_text('.topbar'), f.titulo())
    recarrega(); check('só daquela vez', not aberta())
    # a tela inicial acompanha o tema e a letra da última planilha
    f.tocar_em('.guardada', espera=900); f.ev("__tena.ops.setPreferencias({ tema: 'claro', fonte: 'enorme' })"); f.espera(900); recarrega()
    check('a tela inicial usa o tema e a letra da última planilha', f.ev("[document.documentElement.dataset.theme, document.documentElement.dataset.fonte].join()") == 'light,enorme' and not aberta())
    check('sem erros', not f.erros, f.erros[:4])
    f.fechar()

    # ---------- lista longa: desenha aos poucos, conforme a página rola ----------
    f = Fone(b, URL, extra="localStorage.setItem('tena:dica-voltar', '1');"); f.ev('window.__tena.file.abrirExemplo()'); f.espera(900)
    f.ev("""(() => { const t = __tena, s = t.store.value("SELECT id FROM secoes WHERE tipo = 'saida' AND sistema IS NULL ORDER BY ordem LIMIT 1"), ano = new Date().getFullYear();
      t.store.mutate(() => { for (let i = 0; i < 400; i++) t.store.run(`INSERT INTO lancamentos (descricao, secao_id, conta_id, valor_previsto, vencimento, competencia, status, criado_em, atualizado_em) VALUES (?, ?, ?, 1000, ?, ?, 'aberto', 'x', 'x')`, [`Compra ${i}`, s, t.ops.contaPadraoId(), `${ano}-0${1 + (i % 9)}-10`, `${ano}-0${1 + (i % 9)}`]); }); })()""")
    f.menu('Lançamentos', espera=900); linhas = f.pg.locator('.lanc-grade tbody tr'); n0 = linhas.count()
    f.ev('window.scrollTo(0, document.documentElement.scrollHeight)'); f.espera(600); n1 = linhas.count()
    for _ in range(8): f.ev('window.scrollTo(0, document.documentElement.scrollHeight)'); f.espera(350)
    total = f.ev("__tena.store.value(`SELECT count(*) FROM lancamentos WHERE status <> 'cancelado' AND competencia LIKE ?`, [new Date().getFullYear() + '-%'])")
    check('Lançamentos começa com poucas linhas e cresce sozinho até o fim', n0 == 80 and n1 > n0 and linhas.count() == total and f.pg.locator('button', has_text='Mostrar mais').count() == 0, (n0, n1, linhas.count(), total))
    check('sem erros na lista longa', not f.erros, f.erros[:3]); f.fechar()

    # ---------- no tablet, o gráfico fica à vista, com a mesma regra para o dedo ----------
    f = Fone(b, URL, largura=820, altura=700); f.ev('window.__tena.file.abrirExemplo()'); f.espera(1200)
    check('no tablet, o gráfico aparece sem aba', f.pg.locator('.hz-aba').count() == 0 and f.pg.locator('.hz-grafico').is_visible())
    f.pg.locator('.hz-grafico').scroll_into_view_if_needed(); x, y = f.meio('.hz-grafico'); y = min(y, 600)
    f.arrastar(x, y, x + 5, y - 140, soltar=False); durante = f.ev("getComputedStyle(document.querySelector('.hz-bolha')).opacity"); f.soltar()
    check('no tablet, rolar por cima do gráfico não acende nada', durante == '0' and f.ev("getComputedStyle(document.querySelector('.hz-bolha')).opacity") == '0' and f.rolagem() > 50, (durante, f.rolagem()))
    x, y = f.meio('.hz-grafico'); f.tocar(x, max(y, 90)); check('e um toque mostra o dia', f.ev("getComputedStyle(document.querySelector('.hz-bolha')).opacity") == '1')
    check('sem erros no tablet', not f.erros, f.erros[:3]); f.fechar(); b.close()

print(f'\nFALHAS: {falhas if falhas else "nenhuma"}')
sys.exit(1 if falhas else 0)
