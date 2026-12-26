import json, base64
from playwright.sync_api import sync_playwright
codigos = open(str(__import__('pathlib').Path(__file__).with_name('codigos.txt'))).read().split('\n')
falhas = []
def check(nome, cond, info=''):
    print(('OK   ' if cond else 'FALHA') + ' ' + nome + (f'  [{info}]' if info else ''))
    if not cond: falhas.append(nome)

with sync_playwright() as p:
    b = p.chromium.launch(executable_path=__import__('os').environ.get('CHROME', '/usr/bin/google-chrome'), args=['--no-sandbox'])
    # --- arquivo da versão 1 (Compasso), guardado ao lado deste teste ---
    v1 = base64.b64encode(__import__('pathlib').Path(__file__).with_name('antigo.compasso').read_bytes()).decode()

    pg = b.new_page(viewport={'width': 1400, 'height': 900})
    logs = []
    pg.on('console', lambda m: logs.append(f'{m.type}: {m.text}') if m.type in ('error',) else None)
    pg.on('pageerror', lambda e: logs.append(f'PAGEERROR: {e}'))
    pg.goto('' + (__import__('pathlib').Path(__file__).resolve().parents[1] / 'dist' / 'index.html').as_uri() + ''); pg.wait_for_timeout(900)

    r = pg.evaluate("""async (b64) => {
      const t = window.__tena;
      const bin = atob(b64); const bytes = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      await t.file.carregar(bytes, 'Antigo.compasso', null);
      const cols = t.store.all("PRAGMA table_info(lancamentos)").map(c => c.name);
      return { cols, luz: t.store.value("SELECT count(*) FROM lancamentos WHERE descricao='Luz'"), ver: t.store.value("SELECT valor FROM meta WHERE chave='schema_version'"),
               tabelas: t.store.all("SELECT name FROM sqlite_master WHERE type='table'").map(x => x.name) };
    }""", v1)
    check('arquivo .compasso antigo abre e migra', 'cartao_id' in r['cols'] and 'financiamento_id' in r['cols'] and r['luz'] > 10 and 'cartoes' in r['tabelas'], json.dumps(r)[:160])

    # --- planilha nova ---
    r = pg.evaluate("""async () => {
      const t = window.__tena;
      const hoje = t.ops.horizonte && new Date().toISOString().slice(0,10);
      await t.file.criarNovo({ nome: 'Teste', dono: 'Ana', modelo: 'pessoal', inicio: '2026-12-01', contaNome: 'Conta', saldoInicial: 500000, fonte: 'normal', modo: 'completo' });
      const c = t.cartoes;
      const id = c.salvarCartao({ nome: 'Roxo', cor: '#7c3aed', limite: 300000, fechamento: 3, vencimento: 10, conta_id: null });
      const card = c.getCartao(id);
      const f1 = c.faturaDaCompra(card, '2026-12-14');
      const f2 = c.faturaDaCompra(card, '2026-12-02');
      const f3 = c.faturaDaCompra({ fechamento: 26, vencimento: 5 }, '2026-12-27');
      const f4 = c.faturaDaCompra({ fechamento: 26, vencimento: 5 }, '2026-12-14');
      const cat = t.store.value("SELECT id FROM categorias WHERE nome='Alimentação'");
      c.criarCompra({ cartao_id: id, descricao: 'TV', categoria_id: null, data: '2026-12-14', valor: 120001, parcelas: 3, mensal: false });
      c.criarCompra({ cartao_id: id, descricao: 'Mercado', categoria_id: cat, data: '2026-12-14', valor: 30000, parcelas: 1, mensal: false });
      const itensJan = c.itensDaFatura(id, '2027-01').map(i => i.valor);
      const lancs = t.store.all("SELECT competencia, valor_previsto, status, vencimento FROM lancamentos WHERE cartao_id = ? ORDER BY competencia", [id]);
      const usado1 = c.limiteUsado(card);
      return { f1, f2, f3, f4, itensJan, lancs, usado1, id };
    }""")
    check('compra dia 14 (fecha dia 3, vence 10) cai em jan/27', r['f1'] == '2027-01', r['f1'])
    check('compra dia 02 cai em dez/26', r['f2'] == '2026-12', r['f2'])
    check('fecha 26/vence 5: compra dia 27 cai em fev/27', r['f3'] == '2027-02', r['f3'])
    check('fecha 26/vence 5: compra dia 14 cai em jan/27', r['f4'] == '2027-01', r['f4'])
    check('3x de 1200,01 divide centavos (400,01 + 400 + 400)', sorted(r['itensJan']) == [30000, 40001], r['itensJan'])
    check('faturas viram lançamentos jan/fev/mar', [l['competencia'] for l in r['lancs']] == ['2027-01', '2027-02', '2027-03'] and r['lancs'][0]['valor_previsto'] == 70001 and r['lancs'][0]['vencimento'] == '2027-01-10', r['lancs'])
    check('limite usado = TV inteira + mercado', r['usado1'] == 150001, r['usado1'])
    cid = r['id']

    r = pg.evaluate("""(id) => {
      const t = window.__tena; const c = t.cartoes;
      // compra antiga: 5 meses atrás em 10x -> faturas passadas pagas sozinhas
      c.criarCompra({ cartao_id: id, descricao: 'Sofá', categoria_id: null, data: '2026-07-20', valor: 200000, parcelas: 10, mensal: false });
      const passadas = t.store.all("SELECT competencia, status, valor_pago, valor_previsto FROM lancamentos WHERE cartao_id = ? AND competencia <= '2026-12' ORDER BY competencia", [id]);
      // outra compra antiga na mesma fatura passada: pago acompanha
      c.criarCompra({ cartao_id: id, descricao: 'Livro', categoria_id: null, data: '2026-09-01', valor: 5000, parcelas: 1, mensal: false });
      const set = t.store.get("SELECT valor_pago, valor_previsto FROM lancamentos WHERE cartao_id = ? AND competencia = '2026-09'", [id]);
      const andamento = c.parcelamentosEmAndamento(id).map(p => [p.compra.descricao, p.pagas, p.restante]);
      // assinatura
      const sid = c.criarCompra({ cartao_id: id, descricao: 'Streaming', categoria_id: null, data: '2026-12-14', valor: 3990, parcelas: 1, mensal: true });
      const nAss = t.store.value("SELECT count(*) FROM itens_fatura WHERE compra_id = ?", [sid]);
      c.encerrarAssinatura(sid, '2027-03');
      const nAss2 = t.store.value("SELECT count(*) FROM itens_fatura WHERE compra_id = ?", [sid]);
      // pagar fatura de janeiro
      const card = c.getCartao(id);
      const antes = c.limiteUsado(card);
      c.pagarFatura(id, '2027-01', true, undefined, '2026-12-14');
      const depois = c.limiteUsado(card);
      const fjan = c.fatura(id, '2027-01');
      // categorias: mercado aparece em alimentação de jan; a fatura não aparece como "Cartões"
      const cats = t.calc.gastosPorCategoria('2027-01').map(x => [x.nome, x.comprometido]);
      return { passadas, set, andamento, nAss, nAss2, antes, depois, status: fjan.status, cats };
    }""", cid)
    check('faturas passadas (antes de hoje) ficam pagas', all(l['status'] == 'pago' for l in r['passadas']) and len(r['passadas']) == 5, r['passadas'])
    check('compra antiga somada: pago acompanha total', r['set']['valor_pago'] == r['set']['valor_previsto'] == 25000, r['set'])
    check('parcelamentos em andamento', ['Sofá', 5, 100000] in r['andamento'] and ['TV', 0, 120001] in r['andamento'], r['andamento'])
    check('assinatura gera itens até o horizonte e encerra', r['nAss'] >= 24 and r['nAss2'] == 3, f"{r['nAss']} -> {r['nAss2']}")
    check('pagar fatura libera limite', r['antes'] - r['depois'] == 40001 + 30000 + 20000 + 3990 and r['status'] == 'paga', f"{r['antes']} {r['depois']}")
    check('categorias abrem a fatura nas compras', ['Alimentação', 30000] in r['cats'] and not any(n == 'Cartões' for n, _ in r['cats']), r['cats'])

    r = pg.evaluate("""() => {
      const t = window.__tena; const F = t.financiamentos;
      const taxa = F.taxaImplicita(1000000, 100000, 12);
      const id = F.criarFinanciamento({ nome: 'Fiat Uno', tipo: 'veiculo', credor: 'Banco', saldo_real: 1500000, valor_parcela: 100000, parcelas: 30,
        pagas_antes: 12, primeira: '2027-01-10', conta_id: null, categoria_id: null, cor: '#0891b2', observacao: '' });
      const n = t.store.value('SELECT count(*) FROM lancamentos WHERE financiamento_id = ?', [id]);
      const primeira = t.store.get('SELECT parcela, parcelas, vencimento FROM lancamentos WHERE financiamento_id = ? ORDER BY vencimento LIMIT 1', [id]);
      let res = F.resumoFinanciamento(F.getFinanciamento(id));
      const real = { saldo: res.saldoDevedor, origem: res.origemSaldo, economia: res.economiaQuitando, taxa: res.f.taxa_mensal };
      const sim = F.simularAntecipacao(res, 3);
      F.anteciparParcelas(id, 3, sim.valorComDesconto, '2026-12-14');
      res = F.resumoFinanciamento(F.getFinanciamento(id));
      const depois = { restantes: res.restantes, total: res.f.parcelas, ultima: res.ultima, pagamento: t.store.value("SELECT valor_pago FROM lancamentos WHERE financiamento_id = ? AND parcela IS NULL", [id]) };
      const q = F.simularAntecipacao(res, res.restantes);
      F.anteciparParcelas(id, res.restantes, q.valorComDesconto, '2026-12-14');
      const fim = F.getFinanciamento(id);
      const abertas = t.store.value("SELECT count(*) FROM lancamentos WHERE financiamento_id = ? AND status = 'aberto'", [id]);
      return { real, taxa, n, primeira, sim: [sim.valorCheio, sim.valorComDesconto, sim.economia, sim.novaUltima], taxaFin: res.taxa, depois, quitado: fim.quitado_em, abertas, taxaFinal: F.resumoFinanciamento(fim).taxa };
    }""")
    check('taxa implícita 10.000 em 12x 1.000 ≈ 2,92% a.m.', abs(r['taxa'] - 0.02923) < 0.0002, r['taxa'])
    check('financiamento cria só as 18 parcelas restantes, numeradas 13/30', r['n'] == 18 and r['primeira']['parcela'] == 13 and r['primeira']['parcelas'] == 30, r['primeira'])
    check('valor real informado vira o "para quitar hoje"', r['real']['saldo'] == 1500000 and r['real']['origem'] == 'real' and r['real']['economia'] == 300000 and r['real']['taxa'] > 0, r['real'])
    check('antecipar 3: valor com desconto < cheio', r['sim'][1] < r['sim'][0] == 300000 and r['sim'][2] > 0, r['sim'])
    check('depois de antecipar 3: 15 restantes, contrato segue em 30', r['depois']['restantes'] == 15 and r['depois']['total'] == 30, r['depois'])
    check('quitação zera as parcelas', r['quitado'] == '2026-12-14' and r['abertas'] == 0, r)
    check('taxa do contrato não muda com a antecipação', abs(r['taxaFin'] - r['taxaFinal']) < 1e-9 and r['taxaFin'] > 0, (r['taxaFin'], r['taxaFinal']))

    r = pg.evaluate("""() => {
      const t = window.__tena; const M = t.metas;
      const id = M.criarMeta({ nome: 'Viagem', icone: '✈️', cor: '#16a34a', alvo: 300000, data_alvo: '2027-12', guardado_inicial: 50000, mensal: 20000, dia: 28, reserva: false });
      const plano = t.store.all("SELECT competencia, valor_previsto FROM lancamentos WHERE meta_id = ? ORDER BY competencia", [id]);
      M.movimentarMeta(id, 10000, '2026-12-14', 'guardar');
      M.movimentarMeta(id, 3000, '2026-12-14', 'resgatar');
      const p = M.progressoMeta(M.getMeta(id));
      return { nPlano: plano.length, primeiro: plano[0], ultimo: plano[plano.length-1], guardado: p.guardado, mensal: p.mensal, sug: p.sugestaoMensal };
    }""")
    check('meta cria plano mensal até o prazo', r['nPlano'] == 13 and r['primeiro']['competencia'] == '2026-12' and r['ultimo']['competencia'] == '2027-12', r)
    check('guardar e resgatar mexem no progresso', r['guardado'] == 50000 + 10000 - 3000 and r['mensal'] == 20000, r)

    r = pg.evaluate("""(cid) => {
      const t = window.__tena; const A = t.analise;
      const antes = t.store.value('SELECT count(*) FROM lancamentos') + ':' + t.store.value('SELECT count(*) FROM compras');
      const v1 = t.store.version;
      const s1 = A.simularCompra({ valor: 100000, forma: 'cartao', cartaoId: cid, parcelas: 10, data: '2026-12-14' });
      const s2 = A.simularCompra({ valor: 9000000, forma: 'conta', parcelas: 1, data: '2026-12-14' });
      const depois = t.store.value('SELECT count(*) FROM lancamentos') + ':' + t.store.value('SELECT count(*) FROM compras');
      const saude = A.saudeFinanceira();
      return { antes, depois, mudouVersao: t.store.version !== v1, s1: [s1.veredito, s1.antes.minimo.saldo, s1.depois.minimo.saldo, s1.limite], s2: s2.veredito,
               saude: saude && [saude.nota, saude.indicadores.map(i => i.id + '=' + i.valor)] };
    }""", cid)
    check('simulação não grava nada', r['antes'] == r['depois'] and not r['mudouVersao'], f"{r['antes']} / {r['depois']}")
    check('simulação de compra no cartão reduz o mínimo e o limite', r['s1'][2] < r['s1'][1] and r['s1'][3]['disponivelDepois'] == r['s1'][3]['disponivelAntes'] - 90000 and r['s1'][1] - r['s1'][2] == 90000, r['s1'])
    check('compra enorme: não cabe', r['s2'] == 'nao-cabe', r['s2'])
    check('saúde financeira calcula indicadores', r['saude'] is not None and len(r['saude'][1]) >= 4, r['saude'])

    r = pg.evaluate("""(cods) => {
      const t = window.__tena;
      return cods.filter(Boolean).map(c => t.lerCodigo(c)).concat([t.lerCodigo('123'), t.lerCodigo(cods[0].slice(0, 5) + '9' + cods[0].slice(6))]);
    }""", codigos)
    b1, c1, p1, nada, errado = r
    check('boleto: valor, vencimento e banco', b1['tipo'] == 'boleto' and b1['valor'] == 15075 and b1['vencimento'] == '2027-01-15' and 'Itaú' in b1['detalhe'], b1)
    check('conta de consumo: valor, segmento e data', c1['tipo'] == 'consumo' and c1['valor'] == 23490 and c1['descricao'] == 'Luz e gás' and c1['vencimento'] == '2027-01-20', c1)
    check('Pix copia e cola: nome e valor', p1['tipo'] == 'pix' and p1['valor'] == 8990 and 'Maria Da Silva' in p1['descricao'], p1)
    check('código inválido não é reconhecido', nada is None, nada)
    check('dígito trocado gera aviso', errado and errado.get('aviso'), errado and errado.get('aviso'))

    r = pg.evaluate("""() => { const t = window.__tena; const r = t.gerarIcs(3, 'Teste', false); return { n: r.quantidade, ok: r.texto.startsWith('BEGIN:VCALENDAR') && r.texto.includes('BEGIN:VALARM') && r.texto.includes('Fatura Roxo'), amostra: r.texto.slice(0, 400) }; }""")
    check('agenda .ics com lembretes', r['n'] > 3 and r['ok'], r['n'])

    xb = pg.evaluate("""() => { const b = window.__tena.montarExcel(2027); let s=''; for (const x of b) s += String.fromCharCode(x); return btoa(s); }""")
    import io, zipfile
    xbytes = base64.b64decode(xb)
    with zipfile.ZipFile(io.BytesIO(xbytes)) as z:
        partes = z.namelist()
    check('Excel do ano é um .xlsx válido, com as planilhas dentro', 'xl/workbook.xml' in partes and any(x.startswith('xl/worksheets/') for x in partes), len(partes))
    saida = __import__('pathlib').Path(__file__).with_name('saida'); saida.mkdir(exist_ok=True)
    (saida / 'teste_2027.xlsx').write_bytes(xbytes)
    print('\n'.join(logs) or 'sem erros no console')
    print('RESULTADO:', 'TUDO OK' if not falhas else f'{len(falhas)} FALHA(S): ' + ', '.join(falhas))
    b.close()
