"""5.1: Tena AI (frases, perguntas, baixas, desfazer, tela de conversa), saldo à vista no Início,
aviso de pagamento com o saldo novo, pílula elástica e espaçamentos numa escala só."""
import sys
from playwright.sync_api import sync_playwright
from base import APP, CHROME

falhas = []
def check(n, c, i=''):
    print(('OK   ' if c else 'FALHA') + ' ' + n + (f'  [{i}]' if i else ''))
    if not c: falhas.append(n)

URL = APP

# Prepara a planilha de exemplo com um cartão e uma conta chamados "Nubank" (o mesmo nome, de propósito),
# uma compra de hoje no cartão e contas em aberto conhecidas, com datas relativas a hoje.
PREPARO = """() => { const t = window.__tena, s = t.store, o = t.ops;
  const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const daqui = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return iso(d); };
  t.cartoes.salvarCartao({ nome: 'Nubank', cor: '#8a05be', limite: 800000, fechamento: 3, vencimento: 10, conta_id: o.contaPadraoId() });
  o.salvarConta({ nome: 'Nubank', tipo: 'corrente', saldo_inicial: 470000, data_inicial: daqui(-40), cor: '#8a05be' });
  const nubank = s.value("SELECT id FROM cartoes WHERE nome = 'Nubank'");
  t.cartoes.criarCompra({ cartao_id: nubank, descricao: 'Compras do mês', categoria_id: null, data: daqui(0), valor: 350000, parcelas: 1, mensal: false });
  const saida = s.value("SELECT id FROM secoes WHERE tipo = 'saida' AND sistema IS NULL ORDER BY ordem LIMIT 1");
  const entrada = s.value("SELECT id FROM secoes WHERE tipo = 'entrada' AND sistema IS NULL ORDER BY ordem LIMIT 1");
  o.criarLancamento({ descricao: 'Conta de gás', secao_id: saida, categoria_id: null, conta_id: o.contaPadraoId(), valor: 9800, vencimento: daqui(3), repetir: 'nao' });
  o.criarLancamento({ descricao: 'Cachê SESC', secao_id: entrada, categoria_id: null, conta_id: o.contaPadraoId(), valor: 95000, vencimento: daqui(5), repetir: 'nao' });
  return { hoje: daqui(0), ontem: daqui(-1) }; }"""

LER = """(f) => { const t = window.__tena, a = t.assistente, s = t.store;
  const i = a.interpretar(f);
  const nome = (tab, id) => id ? s.value(`SELECT nome FROM ${tab} WHERE id = ?`, [id]) : null;
  const r = { acao: i.acao };
  if (i.acao === 'lancar') Object.assign(r, { tipo: i.tipo, desc: i.descricao, valor: i.valor, parcela: i.valorEhParcela, data: i.data, pago: i.pago,
    forma: i.forma ? (i.forma.tipo === 'cartao' ? 'cartão ' + nome('cartoes', i.forma.cartaoId) : 'conta ' + nome('contas', i.forma.contaId)) : null,
    parcelas: i.parcelas, mensal: i.mensal, cat: nome('categorias', i.categoriaId) });
  if (i.acao === 'pagar') Object.assign(r, { alvos: i.ids.map((id) => s.value('SELECT descricao FROM lancamentos WHERE id = ?', [id])), valor: i.valor });
  if (i.acao === 'falta') Object.assign(r, { campo: i.campo, pergunta: i.pergunta, opcoes: i.opcoes.map((x) => x.rotulo) });
  if (i.acao === 'pergunta') Object.assign(r, { assunto: i.assunto, resposta: a.responder(i).texto });
  if (i.acao === 'aviso') r.texto = i.texto;
  return r; }"""

def proximo_dia(hoje, dia):
    """O próximo dia `dia` a partir de hoje (deste mês, ou do seguinte se já passou)."""
    import datetime
    d = datetime.date.fromisoformat(hoje)
    try:
        alvo = d.replace(day=dia)
    except ValueError:
        alvo = None
    if alvo is None or alvo < d:
        y, m = (d.year + (d.month == 12), 1 if d.month == 12 else d.month + 1)
        alvo = datetime.date(y, m, dia)
    return alvo.isoformat()

with sync_playwright() as p:
    b = p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
    pg = b.new_page(viewport={'width': 1440, 'height': 900}, locale='pt-BR', reduced_motion='reduce')
    erros = []
    pg.on('pageerror', lambda e: erros.append(str(e)))
    pg.goto(URL); pg.wait_for_timeout(800)
    pg.evaluate("async () => { await window.__tena.file.abrirExemplo(); }"); pg.wait_for_timeout(800)
    datas = pg.evaluate(PREPARO)
    ler = lambda f: pg.evaluate(LER, f)

    # --- frases ---
    r = ler('abasteci o carro, no crédito pelo cartão Nubank, R$150,00')
    check('crédito no cartão pelo nome: valor, cartão, categoria e descrição', r.get('acao') == 'lancar' and r['valor'] == 15000 and r['forma'] == 'cartão Nubank' and r['cat'] == 'Transporte' and r['desc'] == 'Abasteci o carro', r)
    r = ler('abasteci o carro 150 no nubank')
    check('mesmo nome no cartão e na conta: pergunta qual', r.get('acao') == 'falta' and r['campo'] == 'forma' and len(r['opcoes']) == 2, r)
    r = ler('mercado 230 no débito')
    check('débito: conta, valor e categoria', r.get('acao') == 'lancar' and r['valor'] == 23000 and r['forma'].startswith('conta') and r['cat'] == 'Alimentação' and r['pago'], r)
    r = ler('almocei 35')
    check('"almocei 35" vira Almoço, R$ 35', r.get('desc') == 'Almoço' and r.get('valor') == 3500 and r.get('cat') == 'Alimentação', r)
    r = ler('comprei uma TV de 3.000 em 10x no Nubank')
    check('parcelado: total, 10x, cartão (parcela indica crédito)', r.get('acao') == 'lancar' and r['valor'] == 300000 and r['parcelas'] == 10 and r['forma'] == 'cartão Nubank' and r['desc'] == 'TV' and not r['parcela'], r)
    r = ler('comprei um celular em 10x de 250 no cartão principal')
    check('"10x de 250": valor da parcela', r.get('valor') == 25000 and r.get('parcela') and r.get('parcelas') == 10 and r.get('forma') == 'cartão Cartão principal', r)
    r = ler('recebi 800 do cachê da SENAI')
    check('entrada nova (não confunde com outro cachê)', r.get('acao') == 'lancar' and r['tipo'] == 'entrada' and r['valor'] == 80000 and r['cat'] == 'Cachês' and r['desc'] == 'Cachê da SENAI', r)
    r = ler('recebi o cachê do SESC')
    check('"recebi o cachê do SESC": dá baixa na entrada em aberto', r.get('acao') == 'pagar' and r['alvos'] == ['Cachê SESC'], r)
    r = ler('luz 230 vence dia 10')
    check('"vence dia 10": a pagar, no próximo dia 10', r.get('acao') == 'lancar' and not r['pago'] and r['data'] == proximo_dia(datas['hoje'], 10) and r['valor'] == 23000, r)
    r = ler('uber 23,50 ontem')
    check('"ontem" e centavos com vírgula', r.get('data') == datas['ontem'] and r.get('valor') == 2350 and r.get('cat') == 'Transporte', r)
    r = ler('150.50 de gasolina')
    check('centavos com ponto', r.get('valor') == 15050 and r.get('desc') == 'Gasolina', r)
    r = ler('gastei 1,5 mil no conserto do carro')
    check('"1,5 mil"', r.get('valor') == 150000 and r.get('desc') == 'Conserto do carro', r)
    r = ler('assinei netflix 55,90 por mês no crédito do nubank')
    check('assinatura no cartão', r.get('acao') == 'lancar' and r['mensal'] and r['forma'] == 'cartão Nubank' and r['valor'] == 5590, r)
    r = ler('pix de 50 pro João')
    check('"pix de 50 pro João"', r.get('desc') == 'Pix para João' and r.get('valor') == 5000, r)
    r = ler('paguei o gás')
    check('"paguei o gás": dá baixa na conta em aberto', r.get('acao') == 'pagar' and r['alvos'] == ['Conta de gás'], r)
    r = ler('paguei a fatura do nubank')
    check('"paguei a fatura do nubank": a fatura certa', r.get('acao') == 'pagar' and len(r['alvos']) == 1 and 'Nubank' in r['alvos'][0], r)
    r = ler('paguei a fatura')
    check('"paguei a fatura" com vários cartões: pergunta qual', r.get('acao') == 'falta' and r['campo'] == 'qual' and len(r['opcoes']) >= 2, r)
    r = ler('transferi 500 para a poupança')
    check('transferência entre contas não vira gasto', r.get('acao') == 'aviso', r)
    r = ler('qual a capital da França?')
    check('pergunta de fora: não inventa', r.get('acao') == 'nao-entendi', r)
    for frase, assunto, trecho in [
        ('quanto posso gastar?', 'livre', 'gastar'),
        ('qual meu saldo?', 'saldo', 'Em conta hoje'),
        ('quanto gastei com alimentação este mês?', 'gastos', 'alimentação'),
        ('o que vence esta semana?', 'vencimentos', ''),
        ('quanto está a fatura do nubank?', 'fatura', 'R$ 3.500,00'),
        ('posso comprar um celular de 2.500 em 10x no nubank?', 'comprar', 'R$ 2.500,00 em 10x'),
        ('resumo do mês', 'resumo', 'entraram'),
        ('oi', 'oi', 'Oi'),
    ]:
        r = ler(frase)
        check(f'pergunta "{frase}"', r.get('acao') == 'pergunta' and r.get('assunto') == assunto and trecho in r.get('resposta', ''), r)

    # --- completar a pergunta do Tena ---
    r = pg.evaluate("""() => { const a = window.__tena.assistente;
      const f = a.interpretar('abasteci o carro no cartão principal');
      const i = a.interpretar('120', f);
      return { antes: f.acao + ':' + f.campo, depois: i.acao, valor: i.valor }; }""")
    check('responde o valor que faltava', r == {'antes': 'falta:valor', 'depois': 'lancar', 'valor': 12000}, r)
    r = pg.evaluate("""() => { const a = window.__tena.assistente;
      const f = a.interpretar('abasteci o carro 150 no nubank');
      const i = a.aplicarOpcao(f, f.opcoes[0]);
      return { acao: i.acao, cartao: i.forma && i.forma.tipo }; }""")
    check('escolhe "crédito" no botão', r == {'acao': 'lancar', 'cartao': 'cartao'}, r)

    # --- fazer e desfazer ---
    r = pg.evaluate("""() => { const t = window.__tena, a = t.assistente, s = t.store, c = t.calc;
      const antes = c.saldoDisponivelHoje();
      const feito = a.executar(a.interpretar('mercado 230 no débito'));
      const depois = c.saldoDisponivelHoje();
      feito.desfazer();
      return { caiu: antes - depois, volta: c.saldoDisponivelHoje() === antes, texto: feito.texto }; }""")
    check('gasto no débito baixa o saldo e o desfazer devolve', r['caiu'] == 23000 and r['volta'] and 'Em conta hoje' in r['texto'], r)
    r = pg.evaluate("""() => { const t = window.__tena, a = t.assistente, s = t.store;
      const n = () => Number(s.value('SELECT count(*) FROM compras'));
      const antes = n();
      const feito = a.executar(a.interpretar('comprei um celular em 10x de 250 no cartão principal'));
      const total = s.value('SELECT valor FROM compras ORDER BY id DESC LIMIT 1');
      const parcelas = s.value('SELECT parcelas FROM compras ORDER BY id DESC LIMIT 1');
      feito.desfazer();
      return { total, parcelas, volta: n() === antes }; }""")
    check('compra parcelada no cartão: total 2.500 em 10x; desfazer apaga', r == {'total': 250000, 'parcelas': 10, 'volta': True}, r)
    r = pg.evaluate("""() => { const t = window.__tena, a = t.assistente, s = t.store;
      const n = () => Number(s.value("SELECT count(*) FROM lancamentos WHERE descricao = 'Geladeira'"));
      const feito = a.executar(a.interpretar('geladeira 3.000 em 10x no boleto'));
      const criadas = n(); const cada = s.value("SELECT valor_previsto FROM lancamentos WHERE descricao = 'Geladeira' LIMIT 1");
      feito.desfazer();
      return { criadas, cada, depois: n() }; }""")
    check('parcelado no boleto: 10 parcelas de 300 para pagar; desfazer apaga todas', r == {'criadas': 10, 'cada': 30000, 'depois': 0}, r)
    r = pg.evaluate("""() => { const t = window.__tena, a = t.assistente, s = t.store;
      const st = () => s.value("SELECT status FROM lancamentos WHERE descricao = 'Conta de gás'");
      const feito = a.executar(a.interpretar('paguei o gás'));
      const pago = st(); feito.desfazer();
      return { pago, depois: st() }; }""")
    check('baixa e desfazer da baixa', r == {'pago': 'pago', 'depois': 'aberto'}, r)

    # --- a tela ---
    pg.locator('.sidebar .nav-item', has_text='Tena AI').first.click(); pg.wait_for_timeout(600)
    check('aba Tena AI no menu, com exemplos', pg.locator('.ia-exemplos .chip-btn').count() >= 5)
    campo = pg.get_by_label('Mensagem para o Tena')
    campo.fill('abasteci o carro 150 no nubank'); campo.press('Enter'); pg.wait_for_timeout(500)
    pg.get_by_role('button', name='Crédito, cartão Nubank').click(); pg.wait_for_timeout(500)
    ultima = pg.locator('.ia-msg.tena').last
    check('conversa: pergunta, botão e confirmação com detalhes', 'no cartão Nubank' in ultima.inner_text() and ultima.locator('dl.ia-linhas').count() == 1)
    ultima.get_by_role('button', name='Desfazer').click(); pg.wait_for_timeout(400)
    check('Desfazer na conversa', 'Desfeito.' in ultima.inner_text() and int(pg.evaluate("() => window.__tena.store.value(\"SELECT count(*) FROM compras WHERE descricao = 'Abasteci o carro'\")")) == 0)
    campo.fill('mercado 230 no débito'); campo.press('Enter'); pg.wait_for_timeout(500)
    pg.locator('.ia-msg.tena').last.get_by_role('button', name='Editar').click(); pg.wait_for_timeout(500)
    check('Editar abre a janela do lançamento', pg.locator('.modal').count() == 1 and 'Mercado' in pg.locator('.modal input').first.input_value())
    pg.keyboard.press('Escape'); pg.wait_for_timeout(300)
    n = pg.locator('.ia-msg').count()
    pg.locator('.sidebar .nav-item', has_text='Mês').first.click(); pg.wait_for_timeout(400)
    pg.locator('.sidebar .nav-item', has_text='Tena AI').first.click(); pg.wait_for_timeout(400)
    check('a conversa continua ao voltar de outra aba', pg.locator('.ia-msg').count() == n, n)
    menores = pg.evaluate("""() => [...document.querySelectorAll('.ia *')].filter((e) => e.childNodes.length && [...e.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim()) && parseFloat(getComputedStyle(e).fontSize) < 13 && !e.closest('.sr-only')).length""")
    check('nenhuma letra menor que 13px na conversa', menores == 0, menores)
    pg.evaluate("async () => { await window.__tena.file.abrirExemplo(); }"); pg.wait_for_timeout(800)
    pg.evaluate("() => window.dispatchEvent(new CustomEvent('tena:ir', { detail: 'assistente' }))"); pg.wait_for_timeout(500)
    check('outra planilha aberta: conversa nova', pg.locator('.ia-msg').count() == 0)

    # --- espaçamentos numa escala só (lidos das regras carregadas) ---
    fora = pg.evaluate("""() => {
      const ok = new Set([0, 1, 2, 4, 6, 8, 12, 16, 20, 24, 28, 32, 40, 48, 56, 64, 80, 96, 112, 120, 128]);
      const props = ['padding-top', 'padding-right', 'padding-bottom', 'padding-left', 'margin-top', 'margin-right', 'margin-bottom', 'margin-left', 'row-gap', 'column-gap'];
      const fora = new Set();
      const ver = (rules) => { for (const r of rules) {
        if (r.cssRules && !(r instanceof CSSStyleRule)) { ver(r.cssRules); continue; }
        if (!(r instanceof CSSStyleRule)) continue;
        for (const pr of props) { const v = r.style.getPropertyValue(pr); if (!v) continue;
          for (const m of v.matchAll(/(-?\\d*\\.?\\d+)(rem|px)/g)) { const px = Math.abs(parseFloat(m[1]) * (m[2] === 'rem' ? 16 : 1));
            const grande = px >= 64 && Math.abs(px / 8 - Math.round(px / 8)) < 1e-6;
            if (px >= 1.6 && !grande && !ok.has(Math.round(px * 100) / 100)) fora.add(`${r.selectorText} ${pr}: ${v}`); } } } };
      for (const sh of document.styleSheets) { try { ver(sh.cssRules); } catch (e) {} }
      return [...fora]; }""")
    check('todos os espaçamentos estão na escala (degraus de 4 px; acima de 64 px, de 8 em 8)', not fora, '; '.join(fora[:4]))
    # --- movimento (5.2): cascata ao abrir uma tela e cartões-botão que sobem sob o mouse ---
    pg.emulate_media(reduced_motion='no-preference')
    r = pg.evaluate("""async () => {
      window.dispatchEvent(new CustomEvent('tena:ir', { detail: 'metas' }));
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const blocos = [...document.querySelectorAll('.main > .content .cascata')];
      const atrasos = blocos.map((e) => parseFloat(getComputedStyle(e).animationDelay) * 1000);
      const dur = blocos.length ? parseFloat(getComputedStyle(blocos[0]).animationDuration) * 1000 : 0;
      await new Promise((r) => setTimeout(r, 700));
      return { n: blocos.length, maxAtraso: Math.round(Math.max(0, ...atrasos)), dur: Math.round(dur), restantes: document.querySelectorAll('.cascata').length }; }""")
    check('cascata: blocos chegam um depois do outro e tudo termina em menos de meio segundo', r['n'] >= 3 and r['maxAtraso'] + r['dur'] < 500 and r['restantes'] == 0, r)
    pg.evaluate("() => window.dispatchEvent(new CustomEvent('tena:ir', { detail: 'assistente' }))"); pg.wait_for_timeout(700)
    chip = pg.locator('.ia-exemplos .chip-btn').first
    y0 = chip.evaluate("e => e.getBoundingClientRect().top"); chip.hover(); pg.wait_for_timeout(400)
    subiu = y0 - chip.evaluate("e => e.getBoundingClientRect().top")
    check('cartão-botão sobe um pouco sob o mouse', 1.5 <= subiu <= 3, subiu)
    pg.mouse.move(5, 5); pg.emulate_media(reduced_motion='reduce'); pg.wait_for_timeout(300)
    r = pg.evaluate("""async () => {
      window.dispatchEvent(new CustomEvent('tena:ir', { detail: 'cartoes' }));
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const b = document.querySelector('.main > .content .cascata');
      return b ? parseFloat(getComputedStyle(b).animationDuration) * 1000 : 0; }""")
    check('com "reduzir movimento", a cascata praticamente some', r < 1, r)
    check('nenhum erro na página (computador)', not erros, '; '.join(erros[:3]))
    pg.close()

    # --- celular: saldo à vista, rótulos, aviso, teclado, pílula ---
    pg = b.new_page(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True, locale='pt-BR', reduced_motion='reduce')
    erros2 = []
    pg.on('pageerror', lambda e: erros2.append(str(e)))
    pg.goto(URL); pg.wait_for_timeout(800)
    pg.evaluate("async () => { await window.__tena.file.abrirExemplo(); }"); pg.wait_for_timeout(1200)
    saldo = pg.locator('.hz-saldo')
    caixa = saldo.bounding_box()
    check('"Em conta hoje" aparece na primeira tela do celular', saldo.count() == 1 and caixa and caixa['y'] + caixa['height'] < 760 and 'Em conta hoje' in saldo.inner_text(), caixa)
    botoes = pg.locator('.hz-acoes').inner_text()
    mes = pg.evaluate("() => new Date().toLocaleDateString('pt-BR', { month: 'long' })")
    check('botões dizem o mês ("Abrir dezembro")', f'Abrir {mes}' in botoes and f'Extrato de {mes}' in botoes, botoes)
    pg.evaluate("""() => { const t = window.__tena, s = t.store, o = t.ops; const saida = s.value("SELECT id FROM secoes WHERE tipo = 'saida' AND sistema IS NULL ORDER BY ordem LIMIT 1");
      const d = new Date(); const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      o.criarLancamento({ descricao: 'Fatura teste', secao_id: saida, categoria_id: null, conta_id: o.contaPadraoId(), valor: 350000, vencimento: iso, repetir: 'nao' }); }""")
    pg.evaluate("() => window.dispatchEvent(new CustomEvent('tena:ir', { detail: 'mes' }))"); pg.wait_for_timeout(800)
    caixinha = pg.locator('xpath=//*[contains(text(),"Fatura teste")]/ancestor::*[.//button[contains(@class,"paybox")]][1]//button[contains(@class,"paybox")]').first
    caixinha.scroll_into_view_if_needed(); caixinha.click(); pg.wait_for_timeout(600)
    aviso = pg.locator('.toast').first.inner_text()
    largura_aviso = pg.locator('.toast').first.bounding_box()['width']
    check('aviso de pagamento mostra o saldo novo e explica o livre', 'Em conta hoje' in aviso and 'já contava' in aviso, aviso)
    check('aviso usa a largura da tela (não vira uma coluna estreita)', largura_aviso > 300, largura_aviso)
    pg.locator('.doca-menu').click(); pg.wait_for_timeout(300)
    pg.locator('.painel-telas button', has_text='Tena AI').click(); pg.wait_for_timeout(500)
    campo = pg.get_by_label('Mensagem para o Tena')
    campo.fill('uber 23,50 ontem'); campo.press('Enter'); pg.wait_for_timeout(500)
    ult = pg.locator('.ia-msg').last.bounding_box(); cx = pg.locator('.ia-entrada').bounding_box()
    check('celular: a resposta fica acima da caixa de texto', ult['y'] + ult['height'] <= cx['y'], (ult, cx))
    # o teclado do iPhone encolhe só a área visível (visualViewport), não a página
    campo.focus()
    pg.evaluate("() => { Object.defineProperty(visualViewport, 'height', { get: () => 470, configurable: true }); visualViewport.dispatchEvent(new Event('resize')); }"); pg.wait_for_timeout(600)
    cx = pg.locator('.ia-entrada').bounding_box()
    check('teclado aberto: caixa logo acima dele', 380 < cx['y'] and cx['y'] + cx['height'] <= 470, cx)
    pg.evaluate("() => { delete visualViewport.height; document.activeElement?.blur(); visualViewport.dispatchEvent(new Event('resize')); }"); pg.wait_for_timeout(300)
    check('teclado fechado: a caixa volta para baixo', pg.locator('.ia-entrada').bounding_box()['y'] > 700)
    # pílula elástica do menu do lado (computador): estica no caminho e chega certinho (com "reduzir movimento" desligado)
    pg.close()
    pg = b.new_page(viewport={'width': 1280, 'height': 860}, locale='pt-BR', reduced_motion='reduce')
    pg.on('pageerror', lambda e: erros2.append(str(e)))
    pg.goto(URL); pg.wait_for_timeout(800)
    pg.evaluate("async () => { await window.__tena.file.abrirExemplo(); }"); pg.wait_for_timeout(1200)
    pg.emulate_media(reduced_motion='no-preference')
    r = pg.evaluate("""async () => {
      const pill = document.querySelector('.nav-pill');
      const item = [...document.querySelectorAll('.sidebar .nav-item')].find((b) => b.textContent.trim() === 'Cartões');
      const larguras = []; const t0 = performance.now(); item.click();
      while (performance.now() - t0 < 750) { larguras.push(pill.getBoundingClientRect().height); await new Promise((r) => requestAnimationFrame(r)); }
      const a = pill.getBoundingClientRect(), b = item.getBoundingClientRect();
      return { max: Math.round(Math.max(...larguras)), fim: Math.round(a.height), alvo: Math.round(b.height), x: Math.round(a.top - b.top) }; }""")
    check('pílula estica no caminho e para exatamente no item', r['max'] > r['alvo'] * 1.4 and abs(r['fim'] - r['alvo']) <= 1 and abs(r['x']) <= 1, r)
    pg.emulate_media(reduced_motion='reduce')
    r = pg.evaluate("""async () => {
      const pill = document.querySelector('.nav-pill');
      const item = [...document.querySelectorAll('.sidebar .nav-item')].find((b) => b.textContent.trim() === 'Mês');
      const larguras = []; const t0 = performance.now(); item.click();
      while (performance.now() - t0 < 400) { larguras.push(pill.getBoundingClientRect().height); await new Promise((r) => requestAnimationFrame(r)); }
      return { max: Math.round(Math.max(...larguras)), alvo: Math.round(item.getBoundingClientRect().height) }; }""")
    check('com "reduzir movimento", a pílula só troca de lugar', r['max'] <= r['alvo'] + 1, r)
    check('nenhum erro na página (celular e menu do lado)', not erros2, '; '.join(erros2[:3]))
    b.close()

print(f'\n{len(falhas)} falha(s)')
sys.exit(1 if falhas else 0)
