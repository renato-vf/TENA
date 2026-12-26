"""Teste de ponta a ponta do Tena no Chrome (com acesso a arquivos simulado)."""
import base64, json, sys, datetime
from playwright.sync_api import sync_playwright, expect

URL = '' + (__import__('pathlib').Path(__file__).resolve().parents[1] / 'dist' / 'index.html').as_uri() + ''
SHOTS = 'saida/shots'
hoje = datetime.date.today()
ym = hoje.strftime('%Y-%m')
def add_months(ymv, n):
    y, m = map(int, ymv.split('-'))
    t = y * 12 + (m - 1) + n
    return f'{t // 12}-{t % 12 + 1:02d}'
prox = add_months(ym, 1)
prox2 = add_months(ym, 2)
prox3 = add_months(ym, 3)

FAKE_FS = r"""
(() => {
  window.__fs = {};
  const mk = (name) => ({
    kind: 'file', name,
    async getFile() { const b = window.__fs[name] || new Uint8Array(); return new File([b], name); },
    async createWritable() {
      const parts = [];
      return {
        async write(d) { const buf = d instanceof Blob ? new Uint8Array(await d.arrayBuffer()) : d instanceof ArrayBuffer ? new Uint8Array(d) : new Uint8Array(d.buffer ? d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength) : d); parts.push(buf); },
        async close() { const n = parts.reduce((s, p) => s + p.length, 0); const out = new Uint8Array(n); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } window.__fs[name] = out; window.__fsWrites = (window.__fsWrites || 0) + 1; },
      };
    },
    async queryPermission() { return 'granted'; },
    async requestPermission() { return 'granted'; },
    async isSameEntry(o) { return o && o.name === name; },
  });
  window.showSaveFilePicker = async (opts) => mk((opts && opts.suggestedName) || 'arquivo.tena');
  window.showOpenFilePicker = async () => [mk(window.__abrir || Object.keys(window.__fs)[0])];
})();
"""

erros = []
def check(cond, msg):
    print(('OK   ' if cond else 'FALHA') + ' ' + msg)
    if not cond:
        erros.append(msg)

with sync_playwright() as p:
    b = p.chromium.launch(executable_path=__import__('os').environ.get('CHROME', '/usr/bin/google-chrome'), args=['--no-sandbox'])
    ctx = b.new_context(viewport={'width': 1360, 'height': 900}, locale='pt-BR', timezone_id='America/Sao_Paulo')
    ctx.add_init_script(FAKE_FS)
    pg = ctx.new_page()
    logs = []
    pg.on('console', lambda m: logs.append(f'{m.type}: {m.text}') if m.type in ('error', 'warning') else None)
    pg.on('pageerror', lambda e: logs.append(f'PAGEERROR: {e}'))
    pg.on('dialog', lambda d: d.accept())
    pg.goto(URL)
    pg.wait_for_timeout(800)
    ev = lambda js: pg.evaluate(js)

    # ---------- 1. nova planilha pelo assistente ----------
    pg.get_by_text('Criar nova planilha').click()
    pg.locator('#na-nome').fill('Teste Ana')
    pg.get_by_role('button', name='Continuar').click()
    pg.get_by_text('Autônomo / freelancer').click()
    pg.get_by_role('button', name='Continuar').click()
    pg.get_by_role('radio', name='No dia 1º de um mês').click()
    pg.locator('#na-mes').fill(ym)
    pg.locator('#na-saldo').fill('1.000,00')
    pg.get_by_role('button', name='Continuar').click()
    pg.screenshot(path=f'{SHOTS}/10_wizard_final.png')
    pg.get_by_role('switch', name='Fazer o tutorial de primeiros passos').click()  # testa o caminho sem tutorial
    pg.get_by_role('button', name='Criar planilha').click()
    pg.wait_for_timeout(600)
    check(ev("__tena.store.file.fileName") == 'Teste Ana.tena', 'arquivo novo com o nome certo')
    check(pg.get_by_text('ainda não foi salva num arquivo').is_visible(), 'aviso de "ainda não salvo" aparece')

    # ---------- 2. lançamentos rápidos na tela do mês ----------
    pg.locator('.sidebar').get_by_text('Mês', exact=True).click()
    pg.wait_for_timeout(300)
    def rapido(secao, desc, valor, dia, fixo):
        pg.get_by_role('button', name=f'Adicionar em {secao}').click()
        linha = pg.locator('.add-row')
        linha.get_by_label('Descrição').fill(desc)
        linha.get_by_label('Valor').fill(valor)
        linha.get_by_label('Dia do vencimento').fill(str(dia))
        if fixo:
            linha.get_by_label('todo mês').check()
        linha.get_by_role('button', name='Adicionar').click()
        pg.wait_for_timeout(150)
        linha.get_by_role('button', name='Fechar').click()
    rapido('Entradas', 'Salário', '3200', 5, True)
    rapido('Gastos fixos', 'Aluguel', '1.250,00', 10, True)
    rapido('Gastos fixos', 'Luz', '160', 15, True)
    rapido('Gastos extras', 'Presente', '120', 20, False)

    # parcelado pelo formulário completo
    pg.locator('.novo-rapido').click()
    pg.locator('#ld-desc').fill('Celular')
    secao_extras = ev("__tena.store.value(\"SELECT id FROM secoes WHERE nome='Gastos extras'\")")
    pg.locator('#ld-secao').select_option(str(secao_extras))
    pg.locator('#ld-valor').fill('299')
    pg.locator('#ld-venc').fill(f'{ym}-12')
    pg.get_by_role('radio', name='Parcelado').click()
    pg.get_by_label('Número de parcelas').fill('12')
    pg.screenshot(path=f'{SHOTS}/11_dialogo_parcelado.png')
    pg.get_by_role('button', name='Adicionar', exact=True).click()
    pg.wait_for_timeout(400)

    n_rec = ev("__tena.store.value('SELECT count(*) FROM recorrencias')")
    check(n_rec == 4, f'4 repetições criadas (salário, aluguel, luz, celular): {n_rec}')
    n_cel = ev("__tena.store.value(\"SELECT count(*) FROM lancamentos WHERE descricao='Celular'\")")
    check(n_cel == 12, f'celular gerou 12 parcelas: {n_cel}')
    r = ev(f"__tena.calc.resumoMes('{ym}')")
    esperado_fim = 100000 + 320000 - (125000 + 16000 + 12000 + 29900)
    check(r['inicio'] == 100000, f"saldo no início do mês = R$ 1.000,00 ({r['inicio']})")
    check(r['fim'] == esperado_fim, f"previsto no fim = {esperado_fim} ({r['fim']})")

    # ---------- 3. marcar como pago ----------
    pg.locator('tr', has_text='Salário').get_by_role('button', name='Marcar como recebido').click()
    pg.wait_for_timeout(200)
    sal = ev(f"__tena.store.get(\"SELECT * FROM lancamentos WHERE descricao='Salário' AND competencia='{ym}'\")")
    check(sal['status'] == 'pago' and sal['valor_pago'] == 320000, 'salário marcado como recebido')
    esperado_data = f'{ym}-05' if hoje.day >= 5 else hoje.isoformat()
    check(sal['data_pagamento'] == esperado_data, f"data do recebimento = {esperado_data} ({sal['data_pagamento']})")
    saldo_hoje = ev("__tena.calc.saldoHoje()")
    check(saldo_hoje == (420000 if hoje.day >= 5 else 420000), f'saldo hoje = R$ 4.200,00 ({saldo_hoje})')
    r2 = ev(f"__tena.calc.resumoMes('{ym}')")
    check(r2['fim'] == esperado_fim, 'previsão do fim do mês não muda ao marcar pago')
    pg.screenshot(path=f'{SHOTS}/12_mes_novo.png', full_page=True)

    # ---------- 4. próximo mês e edição com escopo ----------
    pg.get_by_role('button', name='Próximo mês').click()
    pg.wait_for_timeout(300)
    itens_prox = ev(f"__tena.store.all(\"SELECT descricao, parcela FROM lancamentos WHERE competencia='{prox}' AND status<>'cancelado' ORDER BY descricao\")")
    nomes = sorted(i['descricao'] for i in itens_prox)
    check(nomes == ['Aluguel', 'Celular', 'Luz', 'Salário'], f'próximo mês tem as fixas e a parcela: {nomes}')
    check(any(i['descricao'] == 'Celular' and i['parcela'] == 2 for i in itens_prox), 'celular aparece como parcela 2/12')
    linha_luz = pg.locator('tr', has_text='Luz')
    linha_luz.get_by_label('Valor previsto').click() if linha_luz.get_by_label('Valor previsto').count() else linha_luz.locator('.cell-edit.num').nth(1).click()
    pg.wait_for_timeout(100)
    inp = pg.locator('input.cell-input')
    inp.fill('180')
    inp.press('Enter')
    pg.wait_for_timeout(200)
    pg.screenshot(path=f'{SHOTS}/13_escopo.png')
    pg.get_by_text('Neste e nos próximos meses').click()
    pg.wait_for_timeout(300)
    luz = {x['competencia']: x['valor_previsto'] for x in ev("__tena.store.all(\"SELECT competencia, valor_previsto FROM lancamentos WHERE descricao='Luz'\")")}
    check(luz.get(ym) == 16000 and luz.get(prox) == 18000 and luz.get(prox2) == 18000, f'luz: R$ 160 no mês atual, R$ 180 daqui pra frente ({luz.get(ym)}, {luz.get(prox)}, {luz.get(prox2)})')
    check(ev("__tena.store.value(\"SELECT valor FROM recorrencias WHERE descricao='Luz'\")") == 18000, 'a conta fixa Luz passou a R$ 180')

    # ---------- 5. excluir só um mês e desfazer ----------
    pg.get_by_role('button', name='Próximo mês').click()
    pg.wait_for_timeout(300)
    pg.locator('tr', has_text='Aluguel').get_by_role('button', name='Mais ações').click()
    pg.get_by_role('menuitem', name='Excluir…').click()
    pg.get_by_text(f'Só ', exact=False).first.click()
    pg.wait_for_timeout(300)
    st = ev(f"__tena.store.value(\"SELECT status FROM lancamentos WHERE descricao='Aluguel' AND competencia='{prox2}'\")")
    check(st == 'cancelado', f'aluguel removido só de {prox2} ({st})')
    st3 = ev(f"__tena.store.value(\"SELECT status FROM lancamentos WHERE descricao='Aluguel' AND competencia='{prox3}'\")")
    check(st3 == 'aberto', f'aluguel continua em {prox3}')
    pg.keyboard.press('Control+z')
    pg.wait_for_timeout(300)
    st = ev(f"__tena.store.value(\"SELECT status FROM lancamentos WHERE descricao='Aluguel' AND competencia='{prox2}'\")")
    check(st == 'aberto', f'Ctrl+Z desfez a exclusão ({st})')

    # ---------- 6. salvar (Ctrl+S) e salvamento automático ----------
    pg.keyboard.press('Control+s')
    pg.wait_for_timeout(800)
    tem = ev("!!window.__fs['Teste Ana.tena']")
    check(tem, 'Ctrl+S gravou Teste Ana.tena')
    cab = ev("String.fromCharCode(...window.__fs['Teste Ana.tena'].slice(0, 15))")
    check(cab == 'SQLite format 3', f'arquivo salvo é um banco SQLite ({cab})')
    check(ev("__tena.store.dirty") is False, 'depois de salvar, nada pendente')
    gravacoes = ev("window.__fsWrites")
    rapido_ok = True
    pg.get_by_role('button', name='Mês anterior').click()
    pg.get_by_role('button', name='Mês anterior').click()
    rapido('Gastos extras', 'Farmácia', '45,90', 3, False)
    pg.wait_for_timeout(2600)
    check(ev("window.__fsWrites") > gravacoes, 'salvamento automático gravou depois da mudança')
    check(ev("__tena.store.dirty") is False, 'status volta para "Salvo"')

    # ---------- 7. senha ----------
    pg.locator('.sidebar').get_by_text('Configurações', exact=True).click()
    pg.get_by_role('tab', name='Senha e arquivo').click()
    pg.get_by_role('button', name='Proteger com senha').click()
    pg.get_by_label('Senha', exact=True).fill('segredo123')
    pg.get_by_label('Repita a senha').fill('segredo123')
    pg.get_by_role('button', name='Definir senha').click()
    pg.wait_for_timeout(3500)
    cab = ev("String.fromCharCode(...window.__fs['Teste Ana.tena'].slice(0, 8))")
    check(cab == 'CMPSENC1', f'arquivo passou a ser gravado criptografado ({cab})')
    n_lanc = ev("__tena.store.value('SELECT count(*) FROM lancamentos')")

    # ---------- 8. exportar para Excel ----------
    for ano in (hoje.year, hoje.year + 1):
        b64 = ev(f"(() => {{ const u = __tena.montarExcel({ano}); let s = ''; for (let i = 0; i < u.length; i++) s += String.fromCharCode(u[i]); return btoa(s); }})()")
        open(f'saida/teste_{ano}.xlsx', 'wb').write(base64.b64decode(b64))
    print('     xlsx gerados')

    # ---------- 9. fechar e reabrir com senha ----------
    pg.get_by_role('button', name='Arquivo', exact=True).click()
    pg.get_by_role('menuitem', name='Fechar planilha').click()
    pg.wait_for_timeout(400)
    check(pg.get_by_text('Criar nova planilha').is_visible(), 'voltou para a tela inicial')
    ev("window.__abrir = 'Teste Ana.tena'")
    pg.get_by_text('Abrir planilha').click()
    pg.wait_for_timeout(300)
    pg.get_by_label('Senha', exact=True).fill('errada')
    pg.get_by_role('button', name='Abrir', exact=True).click()
    pg.wait_for_timeout(1500)
    check(pg.get_by_text('Senha incorreta').is_visible(), 'senha errada é recusada')
    pg.get_by_label('Senha', exact=True).fill('segredo123')
    pg.get_by_role('button', name='Abrir', exact=True).click()
    pg.wait_for_timeout(1500)
    check(ev("__tena.store.isOpen"), 'abriu com a senha certa')
    check(ev("__tena.store.value('SELECT count(*) FROM lancamentos')") == n_lanc, 'todos os lançamentos voltaram')
    check(ev(f"__tena.store.value(\"SELECT valor_previsto FROM lancamentos WHERE descricao='Luz' AND competencia='{prox}'\")") == 18000, 'a mudança da Luz continua lá')
    check(ev("!!__tena.store.crypto"), 'continua protegido por senha depois de abrir')

    # ---------- 10. telas finais ----------
    pg.locator('.sidebar').get_by_text('Extrato do mês', exact=True).click()
    pg.wait_for_timeout(500)
    pg.screenshot(path=f'{SHOTS}/14_extrato_novo.png', full_page=True)
    livre = ev(f"__tena.calc.livreParaGastar('{ym}')")
    print('     livre:', json.dumps(livre))
    serie = ev(f"__tena.calc.serieDiaria('{ym}')")
    minimo = min(p['saldo'] for p in serie if p['data'] >= hoje.isoformat())
    check(livre['livre'] == minimo, f"livre = menor saldo previsto do resto do mês ({livre['livre']} x {minimo})")
    ext = ev(f"__tena.calc.extratoDoMes('{ym}')")
    rf = ev(f"__tena.calc.resumoMes('{ym}')")
    check(ext[-1]['saldo'] == rf['fim'], 'o extrato termina no saldo previsto do fim do mês')
    check(rf['inicio'] + rf['entrou'] - rf['saiu'] + rf['vaiEntrar'] - rf['vaiSair'] + rf['ajustes'] == rf['fim'], 'a Situação do mês fecha a conta')
    pg.locator('.sidebar').get_by_text('Início', exact=True).click()
    pg.wait_for_timeout(400)
    pg.screenshot(path=f'{SHOTS}/15_inicio_novo.png', full_page=True)
    pg.locator('.sidebar').get_by_text('Ano', exact=True).click()
    pg.wait_for_timeout(400)
    pg.screenshot(path=f'{SHOTS}/16_ano_novo.png', full_page=True)

    print('\nConsole:', '\n'.join(logs) if logs else 'sem erros')
    b.close()

print('\nRESULTADO:', 'TUDO OK' if not erros else f'{len(erros)} falha(s)')
sys.exit(1 if erros else 0)
