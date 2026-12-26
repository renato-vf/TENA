import sys
from playwright.sync_api import sync_playwright
URL = '' + (__import__('pathlib').Path(__file__).resolve().parents[1] / 'dist' / 'index.html').as_uri() + ''
erros = []
def check(c, msg):
    print(('OK   ' if c else 'FALHA') + ' ' + msg)
    if not c: erros.append(msg)
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=__import__('os').environ.get('CHROME', '/usr/bin/google-chrome'), args=['--no-sandbox'])
    pg = b.new_page()
    pg.goto(URL); pg.wait_for_timeout(600)
    ev = pg.evaluate
    hoje = ev("(() => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0') + '-' + String(d.getDate()).padStart(2,'0'); })()")
    ym = hoje[:7]
    # 1) começo no meio do mês (hoje), com saldo de hoje
    ev(f"__tena.file.criarNovo({{nome:'Meio', dono:'', modelo:'pessoal', inicio:'{hoje}', contaNome:'Conta', saldoInicial: 250000, fonte:'normal', modo:'completo'}})")
    pg.wait_for_timeout(300)
    sec = ev("__tena.store.value(\"SELECT id FROM secoes WHERE nome='Gastos fixos'\")")
    ev(f"__tena.ops.criarLancamento({{descricao:'Luz', secao_id:{sec}, categoria_id:null, conta_id:null, valor:21050, vencimento:'{ym}-28', repetir:'mensal'}})")
    # conta já paga antes do início (não pode mexer no saldo)
    lid = ev(f"__tena.ops.criarLancamento({{descricao:'Aluguel', secao_id:{sec}, categoria_id:null, conta_id:null, valor:100000, vencimento:'{ym}-01', repetir:'nao'}})")
    ev(f"__tena.ops.marcarPago({lid}, true)")
    r = ev(f"__tena.calc.resumoMes('{ym}')")
    check(r['inicio'] + r['ajustes'] == 250000, f"saldo inicial mostrado = 2.500,00 ({r['inicio']} + {r['ajustes']})")
    check(r['inicioConta'] == hoje, f"data do saldo inicial = hoje ({r['inicioConta']})")
    check(ev("__tena.calc.saldoHoje()") == 250000, 'conta paga antes do início não muda o saldo de hoje')
    check(r['fim'] == 250000 - 21050, f"fim do mês = 2.500 − 210,50 ({r['fim']})")
    ext = ev(f"__tena.calc.extratoDoMes('{ym}')")
    check(ext[-1]['saldo'] == r['fim'], f"extrato termina no fim do mês ({ext[-1]['saldo']})")
    check(any(l['situacao'] == 'saldo-inicial' for l in ext), 'extrato mostra a linha de saldo inicial')
    check(r['inicio'] + r['entrou'] - r['saiu'] + r['vaiEntrar'] - r['vaiSair'] + r['ajustes'] == r['fim'], 'situação do mês fecha')
    # 2) começo no dia 1º do mês que vem
    prox = ev(f"__tena.ops.horizonte && (() => {{ const [y,m] = '{ym}'.split('-').map(Number); const t = y*12 + m; return Math.floor(t/12) + '-' + String(t%12+1).padStart(2,'0'); }})()")
    ev(f"__tena.file.criarNovo({{nome:'Prox', dono:'', modelo:'branco', inicio:'{prox}-01', contaNome:'Conta', saldoInicial: 100000, fonte:'normal', modo:'completo'}})")
    pg.wait_for_timeout(300)
    r0 = ev(f"__tena.calc.resumoMes('{ym}')")
    r1 = ev(f"__tena.calc.resumoMes('{prox}')")
    check(r0['fim'] == 0, f"mês antes do início termina em zero ({r0['fim']})")
    check(r1['inicio'] == 100000, f"mês de início começa com o saldo informado ({r1['inicio']})")
    # 3) livre exclui poupança
    ev(f"__tena.ops.salvarConta({{nome:'Poupança', tipo:'poupanca', saldo_inicial: 900000, data_inicial:'{hoje}', cor:'#0d9488'}})")
    lv = ev(f"__tena.calc.livreParaGastar('{prox}')")
    check(lv['livre'] == 100000, f"livre para gastar não conta a poupança ({lv['livre']})")
    check(lv['contasFora'] == ['Poupança'], 'avisa que a poupança fica de fora')
    # 4) parcelado com encerramento e edição de parcelas
    sec = ev("__tena.store.value(\"SELECT id FROM secoes WHERE tipo='saida' LIMIT 1\")")
    first = ev(f"__tena.ops.criarLancamento({{descricao:'TV', secao_id:{sec}, categoria_id:null, conta_id:null, valor:50000, vencimento:'{prox}-10', repetir:'parcelado', parcelas: 6}})")
    rec = ev("__tena.store.value(\"SELECT id FROM recorrencias WHERE descricao='TV'\")")
    ev(f"__tena.ops.editarRecorrencia({rec}, {{descricao:'TV', secao_id:{sec}, categoria_id:null, conta_id:null, valor:50000, dia:10, fim:null, parcelas:4, observacao:''}}, '{prox}')")
    n = ev(f"__tena.store.value(\"SELECT count(*) FROM lancamentos WHERE recorrencia_id={rec}\")")
    check(n == 4, f"reduzir para 4 parcelas remove as sobrando ({n})")
    ev(f"__tena.ops.editarRecorrencia({rec}, {{descricao:'TV', secao_id:{sec}, categoria_id:null, conta_id:null, valor:50000, dia:10, fim:null, parcelas:8, observacao:''}}, '{prox}')")
    n = ev(f"__tena.store.value(\"SELECT count(*) FROM lancamentos WHERE recorrencia_id={rec}\")")
    ult = ev(f"__tena.store.value(\"SELECT MAX(parcela) FROM lancamentos WHERE recorrencia_id={rec}\")")
    check(n == 8 and ult == 8, f"aumentar para 8 parcelas cria as que faltam ({n}, última {ult})")
    # 5) exportações sem erro
    ok = ev(f"(() => {{ try {{ const u = __tena.montarExcel({prox[:4]}); return u.length > 1000; }} catch (e) {{ return String(e); }} }})()")
    check(ok is True, f'exporta Excel ({ok})')
    b.close()
print('RESULTADO:', 'TUDO OK' if not erros else f'{len(erros)} falha(s)')
sys.exit(1 if erros else 0)
