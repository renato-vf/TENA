"""5.4: os PDFs que o próprio Trifena monta no celular (extrato do mês, relatório e extrato do ano).
Confere o arquivo (qpdf) e se os valores do app estão no texto (pdftotext), quando esses programas existem."""
import base64, os, re, shutil, subprocess, sys
from playwright.sync_api import sync_playwright
from base import APP, CHROME, SAIDA

falhas = []
def check(n, c, i=''):
    print(('OK   ' if c else 'FALHA') + ' ' + n + (f'  [{i}]' if i != '' else ''))
    if not c: falhas.append(n)

URL = APP
PASTA = f'{SAIDA}/pdf'
os.makedirs(PASTA, exist_ok=True)
QPDF, TEXTO = shutil.which('qpdf'), shutil.which('pdftotext')
limpo = lambda s: re.sub(r'\s+', ' ', s.replace('−', '-').replace('–', '-').replace('\u00a0', ' '))

with sync_playwright() as p:
    b = p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
    pg = b.new_page(viewport={'width': 402, 'height': 812}, locale='pt-BR'); erros = []
    pg.on('pageerror', lambda e: erros.append(str(e)))
    pg.goto(URL); pg.wait_for_timeout(800)

    def gerar(nome, expr):
        r = pg.evaluate(f"() => {{ const t = performance.now(); const d = {expr}; const ms = performance.now() - t; let s = ''; for (let i = 0; i < d.bytes.length; i += 8192) s += String.fromCharCode(...d.bytes.subarray(i, i + 8192)); return [d.nome, btoa(s), ms]; }}")
        dados = base64.b64decode(r[1]); caminho = f'{PASTA}/{nome}.pdf'; open(caminho, 'wb').write(dados)
        ok = dados[:5] == b'%PDF-' and dados.rstrip()[-5:] == b'%%EOF'
        if QPDF: ok = ok and subprocess.run([QPDF, '--check', caminho], capture_output=True).returncode == 0
        texto = limpo(subprocess.run([TEXTO, '-layout', caminho, '-'], capture_output=True, text=True).stdout) if TEXTO else None
        check(f'{nome}: arquivo válido, montado depressa', ok and r[2] < 1500, (r[0], len(dados), f'{r[2]:.0f} ms'))
        return r[0], texto

    # o que o extrato na tela mostra tem de estar no PDF
    VALORES = """(ym) => { const { calc } = __tena; const brl = (v) => (v < 0 ? '-' : '') + 'R$ ' + (Math.abs(v) / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2 });
      const r = calc.resumoMes(ym); return { fim: brl(r.fim), linhas: calc.extratoDoMes(ym).map((l) => ({ v: brl(l.valor), s: brl(l.saldo), sit: l.situacao })) }; }"""
    def extrato(nome, ym):
        arq, txt = gerar(nome, f"__tena.pdf.pdfExtrato('{ym}')")
        if txt is None: return arq
        v = pg.evaluate(VALORES, ym)
        faltam = [l for l in v['linhas'] if l['s'] not in txt or (l['sit'] != 'saldo-inicial' and l['v'] not in txt)]
        check(f'{nome}: todos os valores e saldos do mês estão no PDF', v['fim'] in txt and not faltam, faltam[:3] or f"{len(v['linhas'])} linhas")
        check(f'{nome}: nada cortado com reticências', '…' not in txt)
        return arq

    pg.evaluate("__tena.file.abrirExemplo()"); pg.wait_for_timeout(800)
    hoje = pg.evaluate("(() => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); })()")
    ano = int(hoje[:4])
    arq = extrato('extrato', hoje)
    check('o nome do arquivo diz o mês', re.fullmatch(r'Extrato [a-zç]+ \d{4}\.pdf', arq) is not None, arq)
    extrato('extrato futuro', f'{ano + 1}-03')
    arq, txt = gerar('relatorio', f"__tena.pdf.pdfRelatorio({ano}, 'ano', {{ comExtrato: true }})")
    check('relatório do ano, com o extrato junto', arq == f'Relatório {ano}.pdf' and (txt is None or (f'Como foi o seu {ano}' in txt and f'Extrato de {ano}' in txt)), arq)
    gerar('semestre', f"__tena.pdf.pdfRelatorio({ano + 1}, 's1', {{}})")
    gerar('extrato do ano', f"__tena.pdf.pdfRelatorio({ano}, 'ano', {{ soExtrato: true }})")

    # casos difíceis: nomes compridos, emojis, valores grandes, saldo negativo, margem, anotações
    pg.evaluate(r"""(hoje) => { const { ops, store, anos } = __tena;
      ops.setPreferencias({ nome: 'Finanças da casa 🎻 com um nome comprido demais para caber no rodapé de uma folha só', dono: 'Ana Beatriz Œrsted Ñuñez “Bia” (São João)', margem: '50000' });
      const sec = ops.secoes().filter((s) => !s.sistema); const sai = sec.find((s) => s.tipo === 'saida').id, ent = sec.find((s) => s.tipo === 'entrada').id;
      for (let i = 1; i <= 28; i++) ops.criarLancamento({ descricao: i % 4 ? `Gasto ${i} 🧾 \\ (teste)` : `Conserto do telhado da casa da praia com material, mão de obra e frete — orçamento nº ${i} (aprovado)`,
        secao_id: sai, categoria_id: null, conta_id: null, valor: i % 7 ? 9990 + i : 1234567, vencimento: `${hoje}-${String(i).padStart(2, '0')}`, repetir: 'nao' });
      ops.criarLancamento({ descricao: 'Venda do apartamento', secao_id: ent, categoria_id: null, conta_id: null, valor: 123456789, vencimento: `${hoje}-10`, repetir: 'nao' });
      ops.criarLancamento({ descricao: 'Compra do apartamento novo', secao_id: sai, categoria_id: null, conta_id: null, valor: 125456789, vencimento: `${hoje}-28`, repetir: 'nao' });
      anos.salvarNota(hoje, 'Mês da mudança. Muita coisa junta: cartório, frete, pintura.'); }""", hoje)
    extrato('dificil', hoje)
    _, txt = gerar('dificil relatorio', f"__tena.pdf.pdfRelatorio({ano}, 'ano', {{ comExtrato: true }})")
    check('com margem de segurança, a frase diz que é para manter a margem', TEXTO is None or 'para manter a margem de R$ 500,00' in limpo(subprocess.run([TEXTO, '-layout', f'{PASTA}/dificil.pdf', '-'], capture_output=True, text=True).stdout))

    # planilha recém-criada, sem nada lançado
    pg.evaluate("(hoje) => __tena.file.criarNovo({ nome: 'Vazia', dono: '', modelo: 'pessoal', inicio: hoje + '-01', contaNome: 'Conta', saldoInicial: 0, fonte: 'normal', modo: 'completo' })", hoje); pg.wait_for_timeout(700)
    _, txt = gerar('vazia', f"__tena.pdf.pdfExtrato('{hoje}')")
    check('planilha vazia: nada de "sem folga", "faltam R$ 0,00" ou "-R$ 0,00"', txt is None or not any(x in txt for x in ('Sem folga', 'faltam R$ 0,00', '-R$ 0,00')))
    _, txt = gerar('vazia relatorio', f"__tena.pdf.pdfRelatorio({ano}, 'ano', {{ comExtrato: true }})")
    check('relatório vazio: também sem "-R$ 0,00"', txt is None or '-R$ 0,00' not in txt)
    check('nenhum erro', not erros, erros)
    b.close()

print(f'\nFALHAS: {falhas if falhas else "nenhuma"}')
sys.exit(1 if falhas else 0)
