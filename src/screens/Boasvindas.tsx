// Tela de quando nenhuma planilha está aberta: criar do zero, abrir um arquivo,
// ver o exemplo, arquivos recentes e recuperação de alterações não salvas.
import { useEffect, useState } from 'react';
import { FilePlus2, FolderOpen, History, LifeBuoy, Share, ShieldCheck, Smartphone, Sparkles, X } from 'lucide-react';
import {
  abrirArquivo, abrirDoAparelho, abrirExemplo, abrirRecente, criarNovo, descartarRecuperacao, esquecerRecente, lerRecuperacao, listarRecentes, recuperar,
  suportaArquivoDireto, type Recente, type Recuperacao,
} from '../db/file';
import { abertoComoApp, abertura, lerDoAparelho, MODO_APARELHO, NESTE, type NoAparelho } from '../db/aparelho';
import { MODELOS, type TemplateId } from '../db/schema';
import { EscolhaDaLetra, Field, Modal, MoneyInput, Seg, Switch } from '../ui/kit';
import { ehToque } from '../ui/teclado';
import { experimentarFonte } from '../ui/aparencia';
import { IconeTrifena, IconeTrifenaAnimado, PalavraTrifena } from '../ui/marca';
import { voltouDeRecarregar } from '../ui/navegar';
import { alertar } from '../ui/servicos';
import { addMonths, currentYm, fmtDate, fmtTime, monthLabel, todayISO } from '../lib/format';

function NovoArquivo({ onClose }: { onClose: () => void }) {
  const [passo, setPasso] = useState(0);
  const [nome, setNome] = useState('Minhas finanças');
  const [dono, setDono] = useState('');
  const [modelo, setModelo] = useState<TemplateId>('pessoal');
  const [quando, setQuando] = useState<'hoje' | 'mes'>('hoje');
  const [mes, setMes] = useState(addMonths(currentYm(), 1));
  const [contaNome, setContaNome] = useState('Conta principal');
  const [saldo, setSaldo] = useState<number | null>(0);
  const [fonte, setFonte] = useState(() => document.documentElement.dataset.fonte || 'normal'); // quem já usa a letra maior continua com ela
  const [modo, setModo] = useState('completo');
  const [tutorial, setTutorial] = useState(true);
  const [criando, setCriando] = useState(false);
  const total = 4;
  const [volta, setVolta] = useState(false); // para que lado o passo desliza
  const irPasso = (n: number) => {
    setVolta(n < passo);
    setPasso(n);
  };
  // A letra escolhida vale na hora, para ver como fica antes de criar.
  useEffect(() => {
    experimentarFonte(fonte);
  }, [fonte]);
  useEffect(() => () => experimentarFonte(null), []);

  const criar = async () => {
    setCriando(true);
    try {
      const criou = await criarNovo({
        nome, dono, modelo, inicio: quando === 'hoje' ? todayISO() : `${mes}-01`, contaNome, saldoInicial: saldo ?? 0, fonte, modo, tutorial,
      });
      if (!criou) setCriando(false);
    } catch (e) {
      setCriando(false);
      await alertar({ titulo: 'Não foi possível criar', mensagem: e instanceof Error ? e.message : String(e) });
    }
  };

  return (
    <Modal
      titulo="Nova planilha"
      onClose={onClose}
      largo
      className="alta"
      fecharNoFundo={false}
      passo={passo}
      voltarPasso={passo > 0 ? () => irPasso(passo - 1) : undefined}
      rodape={
        <>
          {passo > 0 && <button className="btn sem-celular" onClick={() => irPasso(passo - 1)}>Voltar</button>}
          <span className="spacer" />
          {passo < total - 1 ? (
            <button className="btn primary" onClick={() => irPasso(passo + 1)} disabled={passo === 0 && !nome.trim()}>Continuar</button>
          ) : (
            <button className="btn primary" onClick={criar} disabled={criando}>{criando ? 'Criando…' : 'Criar planilha'}</button>
          )}
        </>
      }
    >
      <div className="passos" role="img" aria-label={`Passo ${passo + 1} de ${total}`}>{Array.from({ length: total }, (_, i) => <span key={i} className={i <= passo ? 'on' : ''} />)}</div>
      <div className={`passo-corpo ${volta ? 'volta' : 'avanca'}`} key={passo}>
      {passo === 0 && (
        <>
          <h3>Como vai se chamar?</h3>
          <Field label="Nome da planilha" hint={MODO_APARELHO ? 'Ex.: Finanças da casa, Finanças 2027.' : 'Vira o nome do arquivo. Ex.: Finanças 2027, Finanças do pai.'} htmlFor="na-nome">
            <input id="na-nome" className="input" autoFocus={!ehToque()} enterKeyHint="next" value={nome} onChange={(e) => setNome(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (nome.trim()) irPasso(1); } }} />
          </Field>
          <Field label="Seu nome (opcional)" htmlFor="na-dono">
            <input id="na-dono" className="input" enterKeyHint="next" value={dono} onChange={(e) => setDono(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (nome.trim()) irPasso(1); } }} />
          </Field>
        </>
      )}
      {passo === 1 && (
        <>
          <h3>Escolha um modelo para começar</h3>
          <p className="small muted">O modelo só cria as seções e categorias iniciais. Depois dá para mudar tudo.</p>
          <div className="modelos">
            {MODELOS.map((m) => (
              <button key={m.id} className={`escolha ${modelo === m.id ? 'on' : ''}`} onClick={() => setModelo(m.id)}>
                <span className="bold">{m.titulo}</span>
                <span className="small muted">{m.descricao}</span>
                <span className="tiny faint">Seções: {m.secoes.map((s) => s.nome).join(', ')}</span>
              </button>
            ))}
          </div>
        </>
      )}
      {passo === 2 && (
        <>
          <h3>Seu ponto de partida</h3>
          <Field label="Começar">
            <Seg value={quando} onChange={setQuando} options={[{ value: 'hoje', label: `A partir de hoje (${fmtDate(todayISO())})` }, { value: 'mes', label: 'No dia 1º de um mês' }]} />
          </Field>
          {quando === 'mes' && (
            <Field label="Mês de início" htmlFor="na-mes">
              <input id="na-mes" type="month" className="input" style={{ maxWidth: '14rem' }} value={mes} onChange={(e) => setMes(e.target.value)} />
            </Field>
          )}
          <div className="form-grid">
            <Field label="Nome da conta principal" hint="Ex.: Nubank, Banco do Brasil, Carteira." htmlFor="na-conta">
              <input id="na-conta" className="input" value={contaNome} onChange={(e) => setContaNome(e.target.value)} />
            </Field>
            <Field
              label={quando === 'hoje' ? 'Saldo de hoje nessa conta' : `Saldo no dia 1º de ${monthLabel(mes).toLowerCase()}`}
              hint="Pode deixar zero e ajustar depois em Configurações › Contas."
              htmlFor="na-saldo"
            >
              <MoneyInput id="na-saldo" value={saldo} onChange={setSaldo} />
            </Field>
          </div>
          <p className="small muted">Outras contas (poupança, carteira, outro banco) podem ser adicionadas depois.</p>
        </>
      )}
      {passo === 3 && (
        <>
          <h3>Do jeito que fica melhor para você</h3>
          <Field label="Tamanho da letra">
            <EscolhaDaLetra value={fonte} onChange={setFonte} />
          </Field>
          <Field label="Modo" hint="O modo simples mostra só o essencial: Início, Mês, Extrato e Cartões. Bom para quem quer só controlar as contas a pagar.">
            <Seg value={modo} onChange={setModo} options={[{ value: 'completo', label: 'Completo' }, { value: 'simples', label: 'Simples' }]} />
          </Field>
          <label className="tut-opcao">
            <Switch on={tutorial} onChange={setTutorial} label="Fazer o tutorial de primeiros passos" />
            <span className="col" style={{ gap: '0.125rem' }}>
              <b>Fazer o tutorial de primeiros passos</b>
              <span className="small muted">Recomendado: em uns 5 minutos você cadastra contas, salário e cartões e já vê quanto pode gastar no mês. Dá para pular qualquer passo.</span>
            </span>
          </label>
          <div className="alerta info small">
            <ShieldCheck size={16} />
            <span>
              {MODO_APARELHO ? (
                <>A planilha fica guardada {NESTE}, dentro do Trifena, e é salva sozinha a cada mudança. Nada vai para a internet. Para ter uma cópia fora daqui, use <b>Menu › Enviar cópia</b>.</>
              ) : (
                <>A planilha fica num arquivo <b>{nome.trim() || 'Minhas finanças'}.tena</b> que você salva onde quiser: no computador, no pendrive ou numa pasta
                do Google Drive. O Trifena não envia nada para a internet.</>
              )}
            </span>
          </div>
        </>
      )}
      </div>
    </Modal>
  );
}

/**
 * No celular, o app começa por esta tela. A planilha guardada só abre direto quando ele carrega, e só se a pessoa
 * escolheu assim nas Configurações ou se ele recarregou no meio do uso (trocou de versão).
 */
let abrirDireto = MODO_APARELHO && (voltouDeRecarregar() || abertura() === 'planilha');

function quandoFoi(ms: number): string {
  const d = new Date(ms);
  const hoje = new Date();
  const ontem = new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate() - 1);
  if (d.toDateString() === hoje.toDateString()) return `hoje às ${fmtTime(d)}`;
  if (d.toDateString() === ontem.toDateString()) return `ontem às ${fmtTime(d)}`;
  return `em ${fmtDate(new Date(ms - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10))}`;
}

export function Boasvindas() {
  const [novo, setNovo] = useState(false);
  const [recentes, setRecentes] = useState<Recente[]>([]);
  const [recuperacao, setRecuperacao] = useState<Recuperacao | undefined>();
  const [erro, setErro] = useState('');
  /** A planilha guardada no aparelho (celular). */
  const [guardada, setGuardada] = useState<NoAparelho | undefined>();
  const [carregando, setCarregando] = useState(MODO_APARELHO);

  useEffect(() => {
    void listarRecentes().then(setRecentes);
    void lerRecuperacao().then(setRecuperacao);
    if (!MODO_APARELHO) return;
    let vivo = true;
    void lerDoAparelho().then(async (g) => {
      if (!vivo) return;
      setGuardada(g);
      const direto = abrirDireto;
      abrirDireto = false;
      if (g && direto && (await abrirDoAparelho().catch(() => false))) return; // a tela troca para a planilha
      if (vivo) setCarregando(false);
    });
    return () => {
      vivo = false;
    };
  }, []);

  if (carregando) {
    return (
      <div className="abertura" aria-busy="true"><IconeTrifena size={84} /></div>
    );
  }

  const tentar = async (fn: () => Promise<unknown>) => {
    setErro('');
    try {
      await fn();
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <div className={`welcome ${guardada ? 'de-volta' : ''}`}>
      <div className="welcome-card">
        <div className="welcome-hero">
          <IconeTrifenaAnimado size={84} />
          <h1 className="welcome-nome"><PalavraTrifena altura={62} /></h1>
          <p className="welcome-frase">Suas finanças, organizadas do seu jeito.</p>
          <p className="welcome-sub">Privado por natureza. Simples por escolha.</p>
        </div>

        {recuperacao && (
          <div className="alerta">
            <LifeBuoy size={18} />
            <div className="grow">
              <b>Há alterações não salvas de {recuperacao.nome}</b>
              <br />
              <span className="small muted">Guardadas em {fmtDate(new Date(recuperacao.quando).toISOString().slice(0, 10))} às {fmtTime(new Date(recuperacao.quando))}.</span>
            </div>
            <button className="btn primary sm" onClick={() => tentar(() => recuperar(recuperacao))}>Recuperar</button>
            <button className="btn ghost sm" onClick={async () => { await descartarRecuperacao(); setRecuperacao(undefined); }}>Descartar</button>
          </div>
        )}

        {MODO_APARELHO && !abertoComoApp() && (
          <div className="alerta info instalar">
            <Smartphone size={18} />
            <div className="grow">
              <b>Instale o Trifena antes de começar</b>
              <br />
              <span className="small">
                Toque em <Share size={14} aria-label="Compartilhar" style={{ verticalAlign: '-2px' }} /> <b>Compartilhar</b> (se não aparecer, toque antes em •••) e depois em <b>Adicionar à Tela de Início</b>. Ele passa a abrir como um app,
                sem internet. O que for criado aqui no navegador não vai junto para o app.
              </span>
            </div>
          </div>
        )}

        {guardada && (
          <button className="card guardada" onClick={() => tentar(abrirDoAparelho)}>
            <IconeTrifena size={44} />
            <span className="grow">
              <b className="ellipsis">{guardada.nome.replace(/\.(tena|compasso)$/i, '')}</b>
              <span className="small muted">Guardada {NESTE} · última mudança {quandoFoi(guardada.quando)}</span>
            </span>
            <span className="btn primary sm">Abrir</span>
          </button>
        )}

        <div className="acoes-grandes">
          <button className={`acao-grande ${guardada ? '' : 'principal'}`} onClick={() => setNovo(true)}>
            <span className="ic"><FilePlus2 size={22} /></span>
            <span className="bold">Criar nova planilha</span>
            <span className="small muted">Comece do zero, com um modelo pronto de seções e categorias.</span>
          </button>
          <button className="acao-grande" onClick={() => tentar(abrirArquivo)}>
            <span className="ic"><FolderOpen size={22} /></span>
            <span className="bold">{MODO_APARELHO ? 'Importar planilha' : 'Abrir planilha'}</span>
            <span className="small muted">
              {MODO_APARELHO
                ? 'Traga um arquivo .tena que veio do computador, pelo Google Drive, pelo WhatsApp ou pelo app Arquivos.'
                : 'Abra um arquivo .tena do computador, do pendrive ou do Google Drive.'}
            </span>
          </button>
          <button className="acao-grande" onClick={() => tentar(abrirExemplo)}>
            <span className="ic"><Sparkles size={22} /></span>
            <span className="bold">Ver um exemplo</span>
            <span className="small muted">Explore o app com dados fictícios antes de começar.</span>
          </button>
        </div>

        {erro && <div className="alerta erro"><X size={16} /><span>{erro}</span></div>}

        {recentes.length > 0 && (
          <div className="card">
            <div className="card-head"><History size={18} /><h3>Abertos recentemente</h3></div>
            <div className="lista-recentes">
              {recentes.map((r) => (
                <div key={`${r.nome}-${r.quando}`} className="row" style={{ gap: 0 }}>
                  <button className="grow" onClick={() => tentar(() => abrirRecente(r))}>
                    <FolderOpen size={18} className="muted" />
                    <span className="grow bold">{r.nome}</span>
                    <span className="small muted">{fmtDate(new Date(r.quando).toISOString().slice(0, 10))}</span>
                  </button>
                  <button
                    className="icon-btn sm"
                    style={{ width: 'auto', padding: '0 0.75rem', borderBottom: '1px solid var(--border)', borderRadius: 0, height: '100%' }}
                    title="Tirar da lista"
                    aria-label={`Tirar ${r.nome} da lista`}
                    onClick={async () => {
                      await esquecerRecente(r.nome, r.quando);
                      setRecentes(await listarRecentes());
                    }}
                  >
                    <X size={15} />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {MODO_APARELHO ? (
          <div className="small muted" style={{ lineHeight: 1.6 }}>
            <p>
              <b>Como funciona:</b> a planilha fica guardada dentro do app, {NESTE}, e é salva sozinha a cada mudança. Nada vai para a internet.
              Para levar ao computador ou ter uma cópia guardada, use <b>Enviar cópia</b>: ela vai pelo menu de compartilhar, para o Google Drive, o
              WhatsApp ou o app Arquivos.
            </p>
            <p style={{ marginTop: '0.5rem' }} className="warn-text">
              Apagar o ícone do Trifena apaga a planilha junto. Envie uma cópia de vez em quando: o Trifena lembra você.
            </p>
          </div>
        ) : (
        <div className="small muted" style={{ lineHeight: 1.6 }}>
          <p>
            <b>Como funciona:</b> cada planilha é um arquivo <b>.tena</b>, como uma planilha do Excel. Guarde no computador, no pendrive ou
            numa pasta do Google Drive e abra em qualquer computador com Chrome ou Edge. Dá para exportar tudo para o Excel (.xlsx) quando quiser.
          </p>
          {!suportaArquivoDireto && (
            <p style={{ marginTop: '0.5rem' }} className="warn-text">
              {ehToque()
                ? 'No celular, o Trifena abre a planilha para você consultar, mas não consegue gravar no mesmo arquivo: salvar baixa uma cópia nova. Para editar no dia a dia, use o Chrome ou o Edge no computador.'
                : 'Dica: neste navegador, salvar baixa uma cópia nova do arquivo. No Google Chrome ou no Microsoft Edge, o Trifena salva direto no mesmo arquivo, inclusive automaticamente.'}
            </p>
          )}
        </div>
        )}
      </div>
      <svg className="welcome-horizonte" viewBox="0 0 1440 260" preserveAspectRatio="none" aria-hidden="true">
        <defs>
          <linearGradient id="wh-fundo" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#04505b" />
            <stop offset="1" stopColor="#022730" />
          </linearGradient>
          <linearGradient id="wh-tras" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#0a8f86" stopOpacity="0.32" />
            <stop offset="1" stopColor="#0a8f86" stopOpacity="0" />
          </linearGradient>
        </defs>
        <path className="wh-tras" d="M0,150 C180,110 320,70 520,96 C700,120 820,40 1010,56 C1180,70 1300,120 1440,92 L1440,260 L0,260 Z" fill="url(#wh-tras)" />
        <path className="wh-frente" d="M0,196 C160,186 300,150 470,162 C640,174 760,206 930,170 C1090,136 1210,104 1440,132 L1440,260 L0,260 Z" fill="url(#wh-fundo)" />
        <path className="wh-crista" d="M0,196 C160,186 300,150 470,162 C640,174 760,206 930,170 C1090,136 1210,104 1440,132" fill="none" />
      </svg>
      {novo && <NovoArquivo onClose={() => setNovo(false)} />}
    </div>
  );
}
