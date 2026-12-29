"""Com o olho fechado, nenhum valor fica à mostra: passa por todas as telas, balões, janelas, avisos e respostas do Tena AI
(computador e celular) atrás de um valor sem borrão. O borrão precisa ser forte para o tamanho da letra: num número grande,
um raio pequeno ainda deixa ler. Em gráficos (SVG), só vale o filtro do próprio SVG: o Safari ignora blur() ali."""
import sys
from playwright.sync_api import sync_playwright
from base import APP, CHROME, SAIDA

falhas = []
def check(n, c, i=''):
    print(('OK   ' if c else 'FALHA') + ' ' + n + (f'  [{i}]' if i != '' else ''))
    if not c: falhas.append(n)

A_MOSTRA = r"""() => {
  const valor = /R\$\s?[−-]?\s?\d|(?<![\d/.,])\d{1,3}(?:\.\d{3})*,\d{2}(?!\d)|\d (?:mil|mi)\b/;
  const visivel = (el) => { const r = el.getBoundingClientRect(), cs = getComputedStyle(el); return r.width > 1 && r.height > 1 && cs.visibility !== 'hidden'; };
  const escondido = (el) => {
    const letra = parseFloat(getComputedStyle(el).fontSize);
    for (let e = el; e; e = e.parentElement) {
      const f = getComputedStyle(e).filter;
      if (/url\(/.test(f)) return true;
      const px = Number(/blur\(([\d.]+)px\)/.exec(f)?.[1] ?? 0);
      if (px >= Math.max(6.5, 0.28 * letra) && !(e instanceof SVGElement && e.tagName !== 'svg')) return true;
    }
    return false;
  };
  const fora = [];
  const nos = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (nos.nextNode()) {
    const t = nos.currentNode.nodeValue, pai = nos.currentNode.parentElement;
    if (!pai || pai.closest('script, style, option, .sr-only, .modal .field > .hint, .saindo')) continue;
    if (!valor.test(t) && !(pai.closest('.hz-num-vis') && /\d/.test(t))) continue;
    if (visivel(pai) && !escondido(pai)) fora.push(`${pai.closest('.modal, .pop, .toast') ? 'janela ' : ''}${pai.className?.baseVal ?? pai.className ?? ''}: ${t.trim().slice(0, 70)}`);
  }
  for (const c of document.querySelectorAll('input')) if (!c.closest('.modal') && valor.test(c.value) && visivel(c) && !escondido(c) && c !== document.activeElement) fora.push(`campo ${c.id}: ${c.value}`);
  return [...new Set(fora)];
}"""

with sync_playwright() as p:
    b = p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
    for nome, tela in {'computador': dict(viewport={'width': 1360, 'height': 900}), 'celular': dict(viewport={'width': 402, 'height': 812}, is_mobile=True, has_touch=True)}.items():
        cel = nome == 'celular'
        ctx = b.new_context(locale='pt-BR', reduced_motion='reduce', **tela); pg = ctx.new_page(); erros = []
        pg.on('pageerror', lambda e: erros.append(str(e)))
        pg.goto(APP); pg.wait_for_timeout(900)
        pg.evaluate('__tena.file.abrirExemplo()'); pg.wait_for_timeout(900)
        achou = pg.evaluate(A_MOSTRA)
        check(f'{nome}: com o olho aberto, os valores aparecem', len(achou) > 10, len(achou))
        pg.locator('.topbar button[aria-label="Esconder valores"]').click(); pg.wait_for_timeout(200)
        vistos = {}
        def olhar(onde):
            pg.wait_for_timeout(260); l = pg.evaluate(A_MOSTRA)
            vistos[onde] = l
            if l: print('   ', nome, '·', onde, l[:6])
        def ir(t): pg.evaluate("(t) => { window.dispatchEvent(new CustomEvent('tena:ir', { detail: t })); window.scrollTo(0, 0); }", t); pg.wait_for_timeout(350)
        def fechar():
            for _ in range(4):
                if not pg.locator('.overlay:not(.saindo), .painel, .pop').count(): return
                pg.keyboard.press('Escape'); pg.wait_for_timeout(250)
        def janela(onde, *cliques):
            try:
                for c in cliques:
                    alvo = pg.locator(c).first; alvo.scroll_into_view_if_needed(timeout=2500); alvo.click(timeout=2500); pg.wait_for_timeout(250)
                olhar(onde)
            except Exception as e: check(f'{nome}: abriu {onde}', False, str(e)[:120])
            fechar()

        for t in ['inicio', 'mes', 'extrato', 'cartoes', 'financiamentos', 'metas', 'memorias', 'ano', 'lancamentos', 'fixas', 'config']:
            ir(t); olhar(t)
            baloes = pg.locator('.main .pop-alvo')
            for i in range(min(baloes.count(), 14)):
                if not baloes.nth(i).is_visible(): continue
                baloes.nth(i).scroll_into_view_if_needed(); baloes.nth(i).click(); pg.wait_for_timeout(60)
                if pg.locator('.pop').count(): olhar(f'{t}: balão {i + 1}')
                pg.keyboard.press('Escape'); pg.wait_for_timeout(60)
        ir('inicio')
        if cel: pg.locator('.hz-aba-botao').click(); olhar('gráfico do Início aberto')
        pg.locator('.hz-grafico').focus(); pg.keyboard.press('ArrowRight'); pg.keyboard.press('ArrowRight'); olhar('bolha do gráfico')
        check(f'{nome}: a bolha do gráfico apareceu', pg.locator('.hz-bolha b').count() == 1)
        janela('conferir saldo', '.faixa .kpi', '.pop .btn')
        def simular():
            pg.locator('.hz-btn', has_text='Posso comprar').click(); pg.wait_for_timeout(250)
            pg.locator('#pc-valor').fill('900'); pg.locator('.modal .btn.primary').last.click(); pg.wait_for_timeout(300)
        try: simular()
        except Exception as e: check(f'{nome}: abriu Posso comprar', False, str(e)[:100])
        olhar('Posso comprar'); check(f'{nome}: na janela, o olho fechado também aparece', pg.locator('.modal-olho').is_visible())
        fechar()
        ir('mes'); janela('editar lançamento', '.mes-grade tbody tr:not(.sub-item) .cell-edit' if not cel else '.mes-grade td:nth-child(3) .cell-edit')
        ir('mes'); pg.locator('.page-head .seg button', has_text='Calendário').click(); olhar('calendário'); pg.locator('.page-head .seg button', has_text='Lista').click()
        ir('cartoes'); janela('nova compra', '.page-head .btn.primary'); janela('pagar fatura', '.fatura-total .btn.primary')
        ir('financiamentos'); janela('adiantar parcelas', '.card.fin .btn:has-text("Adiantar")'); janela('novo financiamento', '.page-head .btn.primary')
        ir('metas'); janela('nova meta', '.page-head .btn.primary'); janela('guardar', '.card.meta .btn.primary')
        ir('memorias'); pg.locator('.ano-card .btn.primary').first.click(); pg.wait_for_timeout(500); olhar('relatório do ano')
        for aba in ['Geral', 'Aparência', 'Seções', 'Categorias', 'Contas', 'Quanto', 'Senha']:
            ir('inicio'); ir('config'); pg.locator('.cfg-item' if cel else '.cfg-abas button', has_text=aba).first.click(); pg.wait_for_timeout(250); olhar(f'configurações: {aba}')
        pg.evaluate("__tena.ops.setPreferencias({ margem: '50000' })"); ir('inicio'); ir('config'); olhar('configurações com margem'); ir('extrato'); olhar('extrato com margem')
        ir('assistente')
        for frase in ['mercado 230 no débito', 'qual meu saldo?', 'quanto posso gastar?', 'o que vence esta semana?', 'quanto gastei este mês?', 'como está a fatura?', 'dá para comprar um celular de 3000?']:
            pg.locator('.ia-entrada textarea').fill(frase); pg.keyboard.press('Enter'); pg.wait_for_timeout(250)
        check(f'{nome}: o Tena AI respondeu com valores', pg.locator('.ia-conversa .vlr').count() >= 6, pg.locator('.ia-conversa .vlr').count()); olhar('Tena AI')
        pg.evaluate("__tena.store && window.dispatchEvent(new CustomEvent('tena:ir', { detail: 'inicio' }))"); pg.wait_for_timeout(300)
        # um valor ruim (devendo) também some, com a frase e tudo
        pg.evaluate("""() => { const t = __tena, s = t.store.value("SELECT id FROM secoes WHERE tipo = 'saida' AND sistema IS NULL ORDER BY ordem LIMIT 1");
          t.ops.criarLancamento({ descricao: 'Susto', secao_id: s, categoria_id: null, conta_id: t.ops.contaPadraoId(), valor: 90000000, vencimento: new Date().toLocaleDateString('sv'), repetir: 'nao' }); }""")
        pg.wait_for_timeout(400); olhar('Início no vermelho'); check(f'{nome}: o Início mostra quanto falta', 'Faltam' in pg.inner_text('.hz-livre'))
        ruins = {k: v for k, v in vistos.items() if v}
        check(f'{nome}: nenhum valor à mostra em {len(vistos)} lugares', not ruins, {k: v[:3] for k, v in list(ruins.items())[:8]})
        # o que não é valor continua legível
        ir('mes'); datas = pg.evaluate("[...document.querySelectorAll('.w-dia .dia, .w-dia.dia')].filter((e) => e.getClientRects().length).map((e) => getComputedStyle(e).filter)")
        check(f'{nome}: as datas continuam legíveis', len(datas) > 5 and all(d == 'none' for d in datas), len(datas))
        ir('inicio'); pg.screenshot(path=f'{SAIDA}/privado_{nome}.png')
        # o olho da janela mostra tudo de novo, no app inteiro
        pg.locator('.hz-btn', has_text='Posso comprar').click(); pg.wait_for_timeout(300); pg.locator('#pc-valor').fill('900'); pg.locator('.modal .btn.primary').last.click(); pg.wait_for_timeout(300)
        pg.locator('.modal-olho').click(); pg.wait_for_timeout(200)
        check(f'{nome}: o olho da janela mostra os valores e some', pg.evaluate("document.documentElement.dataset.privado") == '' and pg.locator('.modal-olho').count() == 0 and len(pg.evaluate(A_MOSTRA)) > 3)
        fechar(); check(f'{nome}: sem erros', not erros, erros[:3]); ctx.close()

    # a escolha continua valendo quando o app abre de novo
    ctx = b.new_context(locale='pt-BR', viewport={'width': 402, 'height': 812}, is_mobile=True, has_touch=True); pg = ctx.new_page(); pg.goto(APP); pg.wait_for_timeout(700)
    pg.evaluate("localStorage.setItem('tena:privado', '1')"); pg.reload(); pg.wait_for_timeout(700); pg.evaluate('__tena.file.abrirExemplo()'); pg.wait_for_timeout(120)
    check('com o olho fechado, o app já abre escondendo', pg.evaluate("document.documentElement.dataset.privado") == '1' and not pg.evaluate(A_MOSTRA), pg.evaluate(A_MOSTRA)[:3])
    b.close()

print(f'\nFALHAS: {falhas if falhas else "nenhuma"}')
sys.exit(1 if falhas else 0)
