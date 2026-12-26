"""5.0: abas das Configurações pelo teclado, versão na ajuda e telas rápidas com anos de dados."""
import sys
from playwright.sync_api import sync_playwright

falhas = []
def check(n, c, i=''):
    print(('OK   ' if c else 'FALHA') + ' ' + n + (f'  [{i}]' if i else ''))
    if not c: falhas.append(n)

URL = (__import__('pathlib').Path(__file__).resolve().parents[1] / 'dist' / 'index.html').as_uri()

def ir(pg, tela):
    pg.evaluate(f"() => window.dispatchEvent(new CustomEvent('tena:ir', {{ detail: '{tela}' }}))"); pg.wait_for_timeout(600)

def aba_ativa(pg):
    return pg.evaluate("""() => ({ sel: document.querySelector('[role=tab][aria-selected=true]')?.textContent.trim(),
      foco: document.activeElement?.getAttribute('role') === 'tab' ? document.activeElement.textContent.trim() : null,
      zeros: document.querySelectorAll('[role=tab][tabindex="0"]').length,
      painel: document.getElementById(document.getElementById('cfg-painel')?.getAttribute('aria-labelledby') || '')?.textContent.trim() })""")

with sync_playwright() as p:
    b = p.chromium.launch(executable_path=__import__('os').environ.get('CHROME', '/usr/bin/google-chrome'), args=['--no-sandbox'])
    pg = b.new_page(viewport={'width': 1440, 'height': 900}, locale='pt-BR', reduced_motion='reduce')
    erros = []
    pg.on('pageerror', lambda e: erros.append(str(e)))
    pg.goto(URL); pg.wait_for_timeout(800)
    pg.evaluate("async () => { await window.__tena.file.abrirExemplo(); }"); pg.wait_for_timeout(700)

    # Abas pelo teclado
    ir(pg, 'config')
    pg.get_by_role('tab', name='Geral').click(); pg.wait_for_timeout(250)
    pg.get_by_role('tab', name='Geral').focus()
    pg.keyboard.press('ArrowRight'); pg.wait_for_timeout(250)
    a = aba_ativa(pg)
    check('seta para a direita: vai para Aparência (selecionada e com foco)', a['sel'] == 'Aparência' and a['foco'] == 'Aparência', a)
    check('painel acompanha a aba escolhida', a['painel'] == 'Aparência', a)
    pg.keyboard.press('ArrowLeft'); pg.keyboard.press('ArrowLeft'); pg.wait_for_timeout(250)
    a = aba_ativa(pg)
    check('seta para a esquerda na primeira: dá a volta até a última', a['sel'] == 'Senha e arquivo' and a['foco'] == 'Senha e arquivo', a)
    pg.keyboard.press('Home'); pg.wait_for_timeout(250)
    a = aba_ativa(pg)
    check('Home: primeira aba', a['sel'] == 'Geral' and a['foco'] == 'Geral', a)
    pg.keyboard.press('End'); pg.wait_for_timeout(250)
    a = aba_ativa(pg)
    check('End: última aba', a['sel'] == 'Senha e arquivo' and a['foco'] == 'Senha e arquivo', a)
    check('só a aba escolhida entra na ordem do Tab', a['zeros'] == 1, a)
    pg.keyboard.press('Tab'); pg.wait_for_timeout(150)
    fora = pg.evaluate("() => document.activeElement?.getAttribute('role') !== 'tab' && !!document.getElementById('cfg-painel')?.contains(document.activeElement)")
    check('Tab sai das abas e entra no conteúdo', fora)

    # Versão na ajuda
    pg.get_by_role('button', name='Como usar').first.click(); pg.wait_for_timeout(500)
    check('ajuda mostra "Tena, versão 5.3"', pg.get_by_text('Tena, versão 5.3').count() == 1)
    pg.keyboard.press('Escape'); pg.wait_for_timeout(300)

    # Anos de dados: as telas mais pesadas continuam rápidas
    pg.evaluate("""() => { const s = window.__tena.store;
      const cols = s.all("PRAGMA table_info(lancamentos)").map(c => c.name).filter(c => c !== 'id');
      const sel = cols.map(c => c === 'vencimento' || c === 'data_pagamento' ? `CASE WHEN ${c} IS NULL THEN NULL ELSE date(${c}, '-' || ? || ' months') END` : c === 'competencia' ? "substr(date(vencimento, '-' || ? || ' months'), 1, 7)" : c);
      const n = sel.filter(x => x.includes('?')).length;
      s.mutate(() => { for (let k = 1; k <= 150; k++) s.run(`INSERT INTO lancamentos (${cols.join(',')}) SELECT ${sel.join(',')} FROM (SELECT * FROM lancamentos WHERE cartao_id IS NULL AND vencimento >= '2026-10-01' LIMIT 40)`, Array(n).fill(k)); }); }""")
    total = pg.evaluate("() => window.__tena.store.value('SELECT count(*) FROM lancamentos')")
    tempos = {}
    for tela in ['inicio', 'mes', 'extrato', 'ano', 'inicio']:
        tempos[tela] = pg.evaluate(f"async () => {{ const a = performance.now(); window.dispatchEvent(new CustomEvent('tena:ir', {{ detail: '{tela}' }})); await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))); return Math.round(performance.now() - a); }}")
        pg.wait_for_timeout(300)
    check(f'com {total} lançamentos, Início, Mês, Extrato e Ano abrem em menos de 0,6 s', total > 5000 and max(tempos.values()) < 600, tempos)

    check('nenhum erro na página', not erros, '; '.join(erros[:3]))
    b.close()

print(f'\n{len(falhas)} falha(s)')
sys.exit(1 if falhas else 0)
