"""Planilha numa pasta sincronizada (Google Drive): o arquivo muda no outro computador
enquanto está aberto aqui. O Tena tem de perceber, recarregar sozinho quando não há nada
por gravar e perguntar quando os dois lados mudaram — nunca gravar por cima calado."""
import re, sys
from playwright.sync_api import sync_playwright

falhas = []
def check(n, c, i=''):
    print(('OK   ' if c else 'FALHA') + ' ' + n + (f'  [{i}]' if i else ''))
    if not c: falhas.append(n)

URL = '' + (__import__('pathlib').Path(__file__).resolve().parents[1] / 'dist' / 'index.html').as_uri() + ''
# Disco falso: cada arquivo guarda os bytes e a hora da última gravação (como um disco de verdade).
FAKE = r"""
(() => {
  window.__fs = {};
  window.__copias = [];
  const escritor = (salvar) => { const parts = []; return {
    async write(d) { const buf = d instanceof Blob ? new Uint8Array(await d.arrayBuffer()) : new Uint8Array(d.buffer ? d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength) : d); parts.push(buf); },
    async close() { const n = parts.reduce((s, p) => s + p.length, 0); const out = new Uint8Array(n); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } salvar(out); } }; };
  window.__gravarDisco = (name, bytes, quando) => { window.__fs[name] = { bytes, mod: quando ?? Date.now() }; };
  const arq = (name) => ({ kind: 'file', name,
    async getFile() { const f = window.__fs[name] || { bytes: new Uint8Array(), mod: 0 }; return new File([f.bytes], name, { lastModified: f.mod }); },
    async createWritable() { return escritor((b) => { window.__gravarDisco(name, b); }); },
    async isSameEntry(o) { return o && o.name === name; },
    async queryPermission() { return 'granted'; }, async requestPermission() { return 'granted'; } });
  window.showSaveFilePicker = async (o) => { const n = (o && o.suggestedName) || 'x.tena'; if (n.includes('cópia daqui')) window.__copias.push(n); return arq(n); };
})();
"""
# O "outro computador": muda o nome da planilha no arquivo do disco (mesma senha, se houver).
OUTRO = r"""async ([nome, novoNome, quando]) => {
  const t = window.__tena; const SQL = t.store.SQL;
  let bytes = window.__fs[nome].bytes;
  let chave = null;
  if (t.cripto.isEncrypted(bytes)) { chave = t.store.crypto; bytes = await t.cripto.descriptografarComChave(bytes, chave.key, chave.salt); }
  const db = new SQL.Database(bytes);
  db.run("UPDATE meta SET valor = ? WHERE chave = 'nome'", [novoNome]);
  let out = db.export(); db.close();
  if (chave) out = await t.cripto.criptografar(out, chave.key, chave.salt);
  window.__gravarDisco(nome, out, quando);
}"""

with sync_playwright() as p:
    b = p.chromium.launch(executable_path=__import__('os').environ.get('CHROME', '/usr/bin/google-chrome'), args=['--no-sandbox'])
    ctx = b.new_context(viewport={'width': 1300, 'height': 900}, locale='pt-BR', reduced_motion='reduce')
    ctx.add_init_script(FAKE)
    pg = ctx.new_page()
    logs = []
    pg.on('pageerror', lambda e: logs.append(f'PAGEERROR: {e}'))
    pg.goto(URL); pg.wait_for_timeout(900)
    pg.evaluate("async () => { await window.__tena.file.abrirExemplo(); }"); pg.wait_for_timeout(900)
    pg.evaluate("async () => { await window.__tena.file.salvarComo(); }"); pg.wait_for_timeout(500)
    NOME = pg.evaluate("() => window.__tena.store.file.fileName")
    check('planilha gravada no "Drive"', NOME in pg.evaluate("() => Object.keys(window.__fs)"), NOME)
    pg.evaluate("() => window.dispatchEvent(new CustomEvent('tena:ir', { detail: 'mes' }))"); pg.wait_for_timeout(600)

    # 1) mudou no outro computador e aqui não há nada por gravar: recarrega sozinho
    pg.evaluate(OUTRO, [NOME, 'Feito no notebook do pai', None]); pg.wait_for_timeout(50)
    pg.evaluate("async () => { await window.__tena.file.conferirMudancas(); }"); pg.wait_for_timeout(700)
    check('recarrega sozinho a versão do outro computador', pg.evaluate("() => window.__tena.store.meta('nome')") == 'Feito no notebook do pai')
    check('avisa que atualizou', pg.locator('.toast', has_text='alterada em outro lugar').count() >= 1)
    check('continua na mesma aba (Mês)', pg.locator('.nav-item.active', has_text='Mês').count() == 1)
    check('sem pergunta quando não havia nada por gravar', pg.locator('.modal').count() == 0)

    # 2) gravações daqui não disparam aviso (o próprio salvamento não conta como mudança de fora)
    pg.evaluate("() => { const a = window.__tena; a.store.mutate(() => a.store.run(\"INSERT OR REPLACE INTO meta (chave, valor) VALUES ('obs', 'x')\")); }")
    pg.evaluate("async () => { await window.__tena.file.salvar(); }"); pg.wait_for_timeout(300)
    pg.evaluate("async () => { await window.__tena.file.conferirMudancas(); }"); pg.wait_for_timeout(300)
    check('salvar aqui e conferir: nada a avisar', pg.locator('.modal').count() == 0 and pg.locator('.toast', has_text='alterada em outro lugar').count() <= 1)

    def mudar_aqui(txt):
        pg.evaluate("t => { const a = window.__tena; a.store.mutate(() => a.store.run(\"INSERT OR REPLACE INTO meta (chave, valor) VALUES ('obs', ?)\", [t])); }", txt)

    # 3) os dois lados mudaram: pergunta; "Ficar com a versão nova"
    mudar_aqui('mudança daqui 1')
    pg.evaluate(OUTRO, [NOME, 'Versão do outro 2', None])
    pg.wait_for_timeout(2200)  # salvamento automático percebe
    check('os dois lados mudaram: pergunta antes de gravar', pg.locator('.modal', has_text='A planilha mudou em outro lugar').count() == 1)
    disco = pg.evaluate(f"() => {{ const db = new window.__tena.store.SQL.Database(window.__fs['{NOME}'].bytes); const v = db.exec(\"SELECT valor FROM meta WHERE chave='nome'\")[0].values[0][0]; db.close(); return v; }}")
    check('não gravou por cima enquanto pergunta', disco == 'Versão do outro 2', disco)
    pg.locator('.modal .escolha', has_text='Ficar com a versão nova').click(); pg.wait_for_timeout(600)
    check('ficou com a versão nova', pg.evaluate("() => window.__tena.store.meta('nome')") == 'Versão do outro 2')
    check('mudança daqui descartada', pg.evaluate("() => window.__tena.store.meta('obs')") != 'mudança daqui 1')

    # 4) "Guardar as duas": cópia com as mudanças daqui + abre a nova
    mudar_aqui('mudança daqui 2')
    pg.evaluate(OUTRO, [NOME, 'Versão do outro 3', None])
    pg.wait_for_timeout(2200)
    pg.locator('.modal .escolha', has_text='Guardar as duas').click(); pg.wait_for_timeout(800)
    copias = pg.evaluate("() => window.__copias")
    check('guardou uma cópia com as mudanças daqui', len(copias) == 1 and 'cópia daqui' in copias[0], copias)
    if copias:
        obs = pg.evaluate(f"() => {{ const db = new window.__tena.store.SQL.Database(window.__fs[{copias[0]!r}].bytes); const r = db.exec(\"SELECT valor FROM meta WHERE chave='obs'\"); db.close(); return r.length ? r[0].values[0][0] : null; }}")
        check('a cópia tem a mudança daqui', obs == 'mudança daqui 2', obs)
    check('e abriu a versão nova', pg.evaluate("() => window.__tena.store.meta('nome')") == 'Versão do outro 3')

    # 5) "Ficar com a daqui": grava por cima
    mudar_aqui('mudança daqui 3')
    pg.evaluate(OUTRO, [NOME, 'Versão do outro 4', None])
    pg.wait_for_timeout(2200)
    pg.locator('.modal .escolha', has_text='Ficar com a versão daqui').click(); pg.wait_for_timeout(700)
    disco = pg.evaluate(f"() => {{ const db = new window.__tena.store.SQL.Database(window.__fs['{NOME}'].bytes); const v = db.exec(\"SELECT valor FROM meta WHERE chave='obs'\")[0].values[0][0]; db.close(); return v; }}")
    check('gravou a daqui por cima', disco == 'mudança daqui 3', disco)

    # 6) Cancelar: não grava sozinho; Salvar pergunta de novo
    mudar_aqui('mudança daqui 4')
    pg.evaluate(OUTRO, [NOME, 'Versão do outro 5', None])
    pg.wait_for_timeout(2200)
    pg.locator('.modal').get_by_role('button', name='Cancelar').click(); pg.wait_for_timeout(300)
    mudar_aqui('mudança daqui 5'); pg.wait_for_timeout(2200)
    disco = pg.evaluate(f"() => {{ const db = new window.__tena.store.SQL.Database(window.__fs['{NOME}'].bytes); const v = db.exec(\"SELECT valor FROM meta WHERE chave='nome'\")[0].values[0][0]; db.close(); return v; }}")
    check('depois de cancelar, não grava sozinho por cima', disco == 'Versão do outro 5', disco)
    check('mostra que não está salvo', pg.locator('.save-state.erro').count() == 1)
    pg.evaluate("() => { window.__salvo = null; window.__tena.file.salvar().then(v => window.__salvo = v); }"); pg.wait_for_timeout(500)
    check('Salvar pergunta de novo', pg.locator('.modal', has_text='A planilha mudou em outro lugar').count() == 1)
    pg.locator('.modal .escolha', has_text='Ficar com a versão nova').click(); pg.wait_for_timeout(600)

    # 7) arquivo pela metade (o Drive ainda copiando): espera, não estraga nada
    pg.evaluate(f"() => window.__gravarDisco('{NOME}', new Uint8Array([1,2,3,4,5]))")
    mudar_aqui('mudança daqui 6'); pg.wait_for_timeout(2200)
    check('arquivo pela metade: não pergunta nem grava', pg.locator('.modal').count() == 0 and pg.evaluate(f"() => window.__fs['{NOME}'].bytes.length") == 5)
    pg.evaluate(OUTRO.replace("let bytes = window.__fs[nome].bytes;", "let bytes = window.__tena.store.exportBytes();"), [NOME, 'Versão do outro 6', None])
    pg.wait_for_timeout(4800)
    check('quando o arquivo fica inteiro, pergunta', pg.locator('.modal', has_text='A planilha mudou em outro lugar').count() == 1)
    pg.locator('.modal .escolha', has_text='Ficar com a versão nova').click(); pg.wait_for_timeout(600)

    # 8) planilha com senha: a versão nova abre sem pedir a senha de novo
    pg.evaluate("async () => { await window.__tena.file.definirSenha('1234'); await window.__tena.file.salvar(); }"); pg.wait_for_timeout(600)
    check('arquivo protegido no disco', pg.evaluate(f"() => window.__tena.cripto.isEncrypted(window.__fs['{NOME}'].bytes)"))
    pg.evaluate(OUTRO, [NOME, 'Versão protegida do outro', None])
    pg.evaluate("async () => { await window.__tena.file.conferirMudancas(); }"); pg.wait_for_timeout(900)
    check('protegida: recarrega sem pedir senha', pg.evaluate("() => window.__tena.store.meta('nome')") == 'Versão protegida do outro' and pg.locator('.modal').count() == 0)
    check('continua protegida depois de recarregar', pg.evaluate("() => !!window.__tena.store.crypto"))
    check('sem erros na página', not logs, logs[:3])
    b.close()

print('\n' + ('TUDO CERTO' if not falhas else f'{len(falhas)} FALHA(S): ' + '; '.join(falhas)))
sys.exit(1 if falhas else 0)
