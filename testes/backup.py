from playwright.sync_api import sync_playwright
falhas = []
def check(nome, cond, info=''):
    print(('OK   ' if cond else 'FALHA') + ' ' + nome + (f'  [{info}]' if info else ''))
    if not cond: falhas.append(nome)
FAKE = r"""
(() => {
  window.__fs = {}; window.__dir = new Map();
  const escritor = (salvar) => { const parts = []; return {
    async write(d) { const buf = d instanceof Blob ? new Uint8Array(await d.arrayBuffer()) : new Uint8Array(d.buffer ? d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength) : d); parts.push(buf); },
    async close() { const n = parts.reduce((s, p) => s + p.length, 0); const out = new Uint8Array(n); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } salvar(out); } }; };
  const arq = (name) => ({ kind: 'file', name, async getFile() { return new File([window.__fs[name] || new Uint8Array()], name); },
    async createWritable() { return escritor((b) => { window.__fs[name] = b; }); }, async queryPermission() { return 'granted'; }, async requestPermission() { return 'granted'; } });
  const dir = { kind: 'directory', name: 'Backups do Tena',
    async getFileHandle(n) { return { kind: 'file', name: n, async createWritable() { return escritor((b) => window.__dir.set(n, b)); } }; },
    async removeEntry(n) { window.__dir.delete(n); },
    async *entries() { for (const k of [...window.__dir.keys()]) yield [k, { kind: 'file', name: k }]; },
    async queryPermission() { return 'granted'; }, async requestPermission() { return 'granted'; } };
  window.showSaveFilePicker = async (o) => arq((o && o.suggestedName) || 'x.tena');
  window.showDirectoryPicker = async () => dir;
})();
"""
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=__import__('os').environ.get('CHROME', '/usr/bin/google-chrome'), args=['--no-sandbox'])
    ctx = b.new_context(viewport={'width': 1300, 'height': 900}, locale='pt-BR')
    ctx.add_init_script(FAKE)
    pg = ctx.new_page()
    logs = []
    pg.on('pageerror', lambda e: logs.append(f'PAGEERROR: {e}'))
    pg.goto('' + (__import__('pathlib').Path(__file__).resolve().parents[1] / 'dist' / 'index.html').as_uri() + ''); pg.wait_for_timeout(900)
    r = pg.evaluate("""async () => {
      const t = window.__tena;
      await t.file.criarNovo({ nome: 'Backup Teste', dono: '', modelo: 'pessoal', inicio: '2026-12-01', contaNome: 'Conta', saldoInicial: 100000, fonte: 'normal', modo: 'completo' });
      const sec = t.store.value("SELECT id FROM secoes WHERE tipo='saida' ORDER BY ordem LIMIT 1");
      t.ops.criarLancamento({ descricao: 'Luz', secao_id: sec, categoria_id: null, conta_id: null, valor: 15000, vencimento: '2026-12-20', repetir: 'nao' });
      await t.file.salvarComo();
      await new Promise(r => setTimeout(r, 400));
      const v1 = (await t.backup.listarVersoes()).length;
      const r1 = await t.backup.escolherPasta();
      const nomes1 = [...window.__dir.keys()];
      // poda: 35 cópias antigas -> fica no máximo 30
      for (let i = 1; i <= 35; i++) window.__dir.set(`Backup Teste 2025-01-${String(i % 28 + 1).padStart(2,'0')} ${String(i % 24).padStart(2,'0')}h00.tena`, new Uint8Array(1));
      window.__dir.set('outra planilha 2025-01-01 10h00.tena', new Uint8Array(1));
      const r2 = await t.backup.copiarParaPasta(false);
      const nomes2 = [...window.__dir.keys()];
      // restaurar: muda a planilha e volta para a versão guardada
      t.ops.criarLancamento({ descricao: 'Errado', secao_id: sec, categoria_id: null, conta_id: null, valor: 999900, vencimento: '2026-12-21', repetir: 'nao' });
      const antes = t.store.value('SELECT count(*) FROM lancamentos');
      const versoes = await t.backup.listarVersoes();
      const ok = await t.backup.restaurarVersao(versoes[versoes.length - 1]);
      const depois = t.store.value('SELECT count(*) FROM lancamentos');
      const versoes2 = (await t.backup.listarVersoes()).length;
      return { v1, r1, nomes1, r2, n2: nomes2.filter(n => n.startsWith('Backup Teste ')).length, outra: nomes2.includes('outra planilha 2025-01-01 10h00.tena'), antes, ok, depois, versoes2, handle: !!t.store.file.handle, dirty: t.store.dirty };
    }""")
    check('versão guardada ao salvar', r['v1'] >= 1, r['v1'])
    check('escolher pasta grava a primeira cópia com data no nome', r['r1'] == 'ok' and len(r['nomes1']) == 1 and r['nomes1'][0].startswith('Backup Teste 20'), r['nomes1'])
    check('mantém só as 30 cópias mais recentes da planilha', r['r2'] == 'ok' and r['n2'] == 30 and r['outra'], (r['r2'], r['n2'], r['outra']))
    check('restaurar versão volta os dados e guarda o estado atual antes', r['ok'] and r['antes'] == 2 and r['depois'] == 1 and r['versoes2'] > r['v1'] and r['handle'] and r['dirty'], r)
    # lembrete no Início: planilha "antiga" sem cópia
    pg.evaluate("""async () => { const t = window.__tena; t.store.mutate(() => { t.store.setMeta('criado_em', '2026-11-01 10:00:00'); t.store.setMeta('autosave', '0'); }); await (new Promise(r => indexedDB.deleteDatabase('x').onsuccess = r)); }""")
    pg.evaluate("""async () => { const db = await new Promise(r => { const q = indexedDB.open('tena', 1); q.onsuccess = () => r(q.result); }); await new Promise(r => { const tx = db.transaction('kv', 'readwrite'); tx.objectStore('kv').delete('backup:Backup Teste'); tx.oncomplete = r; }); }""")
    pg.locator('.sidebar .nav-item', has_text='Mês').first.click(); pg.wait_for_timeout(200)
    pg.locator('.sidebar .nav-item', has_text='Início').first.click(); pg.wait_for_timeout(600)
    check('lembrete de cópia aparece no Início', pg.locator('text=não tem uma cópia de segurança').count() == 1)
    pg.screenshot(path=str(__import__('pathlib').Path(__file__).with_name('saida') / 'backup_inicio.png'))
    pg.get_by_role('button', name='Fazer cópia', exact=True).click(); pg.wait_for_timeout(600)
    check('fazer cópia pelo lembrete some com o aviso', pg.locator('text=não tem uma cópia de segurança').count() == 0)
    pg.locator('.sidebar .nav-item', has_text='Configurações').first.click(); pg.wait_for_timeout(300)
    pg.get_by_role('tab', name='Senha e arquivo').click(); pg.wait_for_timeout(500)
    pg.screenshot(path=str(__import__('pathlib').Path(__file__).with_name('saida') / 'backup_config.png'), full_page=True)
    check('painel de cópias mostra pasta e versões', pg.locator('text=Backups do Tena').count() >= 1 and pg.get_by_role('button', name='Restaurar').count() >= 2)
    print('\n'.join(logs) or 'sem erros no console')
    print('RESULTADO:', 'TUDO OK' if not falhas else f'{len(falhas)} FALHA(S): ' + ', '.join(falhas))
    b.close()
