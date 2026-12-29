// Tena AI: a conversa. A pessoa escreve do jeito dela; o Tena entende, faz e mostra exatamente o que fez,
// com Desfazer e Editar ali mesmo. Quando falta alguma coisa (o valor, qual cartão), ele pergunta.
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { ArrowUp, Pencil, Sparkles, Undo2 } from 'lucide-react';
import { store, useStore } from '../db/store';
import { aplicarOpcao, executar, interpretar, responder, type Falta, type Feito, type Intencao, type Opcao } from '../db/assistente';
import { cartoes } from '../db/cartoes';
import { useCelular } from '../ui/celular';
import { comValores } from '../ui/privado';
import { LancamentoDialog } from './LancamentoDialog';
import { CompraDialog } from './Cartoes';

interface Mensagem {
  id: number;
  de: 'voce' | 'tena';
  texto: string;
  linhas?: { rotulo: string; valor: string; detalhe?: string }[];
  opcoes?: Opcao[];
  feito?: { desfazer: () => void; editar: Feito['editar']; desfeito?: boolean };
  erro?: boolean;
}

// A conversa fica guardada fora da tela: trocar de aba não apaga; abrir outra planilha, sim.
let conversa: Mensagem[] = [];
let pendente: Falta | null = null;
let sessao = -1;
let proximo = 1;
const ouvintes = new Set<() => void>();

function avisar() {
  ouvintes.forEach((f) => f());
}
function ouvir(f: () => void) {
  ouvintes.add(f);
  return () => {
    ouvintes.delete(f);
  };
}
function lerConversa() {
  return conversa;
}
function conferirSessao() {
  if (sessao !== store.sessao) {
    sessao = store.sessao;
    conversa = [];
    pendente = null;
  }
}

function dizer(m: Omit<Mensagem, 'id'>) {
  conversa = [...conversa, { ...m, id: proximo++ }];
  avisar();
}

function mudar(id: number, ch: Partial<Mensagem>) {
  conversa = conversa.map((m) => (m.id === id ? { ...m, ...ch } : m));
  avisar();
}

const NAO_ENTENDI =
  'Não consegui entender. Diga o que foi e o valor, como "mercado 230 no débito", ou pergunte algo como "quanto posso gastar?".';

function erroLegivel(e: unknown): string {
  const msg = String((e as Error)?.message ?? e);
  if (/ANO_FECHADO|encerrad/i.test(msg)) return 'Essa data é de um ano já encerrado, que não pode mais mudar. Tente com uma data deste ano.';
  return `Não deu certo: ${msg}`;
}

function atender(i: Intencao) {
  switch (i.acao) {
    case 'falta':
      pendente = i;
      dizer({ de: 'tena', texto: i.pergunta, opcoes: i.opcoes });
      return;
    case 'pergunta': {
      try {
        const r = responder(i);
        dizer({ de: 'tena', texto: r.texto, linhas: r.linhas });
      } catch (e) {
        dizer({ de: 'tena', texto: erroLegivel(e), erro: true });
      }
      return;
    }
    case 'nao-entendi':
      dizer({ de: 'tena', texto: NAO_ENTENDI });
      return;
    case 'aviso':
      dizer({ de: 'tena', texto: i.texto });
      return;
    default:
      try {
        const f = executar(i);
        dizer({ de: 'tena', texto: f.texto, linhas: f.linhas, feito: f.linhas.length ? { desfazer: f.desfazer, editar: f.editar } : undefined });
      } catch (e) {
        dizer({ de: 'tena', texto: erroLegivel(e), erro: true });
      }
  }
}

/** Uma mensagem da pessoa (escrita ou tocada num botão). */
function enviarAoTena(texto: string, opcao?: Opcao) {
  conferirSessao();
  const limpo = texto.trim();
  if (!limpo) return;
  dizer({ de: 'voce', texto: limpo });
  const antes = pendente;
  pendente = null;
  // Respostas com botões de quem perguntou antes: os botões antigos param de valer.
  if (antes) conversa = conversa.map((m) => (m.opcoes ? { ...m, opcoes: undefined } : m));
  atender(opcao && antes ? aplicarOpcao(antes, opcao) : interpretar(limpo, antes));
}

function exemplos(): string[] {
  const c = cartoes()[0];
  return [
    c ? `abasteci o carro, 150 no crédito do ${c.nome}` : 'abasteci o carro, 150 no débito',
    'mercado 230 no débito',
    'recebi 800 do cachê',
    'luz 230 vence dia 10',
    c ? 'paguei a fatura' : 'paguei a luz',
    'quanto posso gastar?',
  ];
}

export function AssistenteScreen() {
  useStore();
  const celular = useCelular();
  // No celular a caixa de texto é fixa na tela: mora fora da página, que anda com o dedo no gesto de voltar.
  const [fixos, setFixos] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => setFixos(celular ? document.getElementById('tena-fixos') : null), [celular]);
  conferirSessao();
  const lista = useSyncExternalStore(ouvir, lerConversa);
  const [texto, setTexto] = useState('');
  const [editar, setEditar] = useState<Feito['editar']>(null);
  const campo = useRef<HTMLTextAreaElement>(null);
  const fim = useRef<HTMLDivElement>(null);
  const entrada = useRef<HTMLFormElement>(null);

  // A mensagem mais nova fica logo acima da caixa de texto. A conta usa a área visível de verdade:
  // no iPhone, com o teclado aberto, a página não encolhe e o fim dela fica atrás do teclado.
  const mostrarFim = (suave: boolean) => {
    const ultima = fim.current;
    const caixa = entrada.current;
    if (!ultima || !caixa) return;
    const vv = window.visualViewport;
    const baseVisivel = vv ? vv.offsetTop + vv.height : window.innerHeight;
    const limite = Math.min(caixa.getBoundingClientRect().top, baseVisivel) - 12;
    const passa = ultima.getBoundingClientRect().bottom - limite;
    if (Math.abs(passa) > 1) window.scrollBy({ top: passa, behavior: suave && !matchMedia('(prefers-reduced-motion: reduce)').matches ? 'smooth' : 'auto' });
  };
  useEffect(() => {
    if (lista.length) mostrarFim(true);
  }, [lista.length]);
  useEffect(() => {
    const vv = window.visualViewport;
    let quadro = 0;
    const ajustar = () => {
      cancelAnimationFrame(quadro);
      quadro = requestAnimationFrame(() => {
        if (conversa.length) mostrarFim(false);
      });
    };
    vv?.addEventListener('resize', ajustar);
    window.addEventListener('resize', ajustar);
    return () => {
      cancelAnimationFrame(quadro);
      vv?.removeEventListener('resize', ajustar);
      window.removeEventListener('resize', ajustar);
    };
  }, []);

  // A caixa cresce com o texto (até 4 linhas).
  useLayoutEffect(() => {
    const el = campo.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 128)}px`;
  }, [texto]);

  const enviar = (t = texto, opcao?: Opcao) => {
    if (!t.trim()) return;
    enviarAoTena(t, opcao);
    if (!opcao) setTexto('');
  };

  const caixa = (
    <form
      ref={entrada}
      className="ia-entrada no-print"
      data-anda-junto=""
      onClick={(e) => e.target === e.currentTarget && campo.current?.focus()}
      onSubmit={(e) => {
        e.preventDefault();
        enviar();
        campo.current?.focus();
      }}
    >
      <textarea
        ref={campo}
        rows={1}
        value={texto}
        enterKeyHint="send"
        placeholder={celular ? 'O que aconteceu?' : 'Escreva o que aconteceu…'}
        aria-label="Mensagem para o Tena"
        onChange={(e) => setTexto(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            enviar();
          }
        }}
      />
      <button type="submit" className="ia-enviar" aria-label="Enviar" disabled={!texto.trim()}>
        <ArrowUp size={19} strokeWidth={2.4} />
      </button>
    </form>
  );

  return (
    <div className="content ia">
      <div className="page-head">
        <div className="grow">
          <h1>Tena AI</h1>
          <p className="sub">Conte o que aconteceu, do seu jeito. Eu lanço, dou baixa e respondo sobre o seu dinheiro.</p>
        </div>
      </div>

      {lista.length === 0 ? (
        <div className="ia-vazio">
          <span className="ia-selo" aria-hidden="true"><Sparkles size={22} /></span>
          <p>Escreva como falaria com alguém. Alguns exemplos:</p>
          <div className="ia-exemplos">
            {exemplos().map((e) => (
              <button key={e} className="chip-btn" onClick={() => enviar(e)}>{e}</button>
            ))}
          </div>
          <p className="ia-nota">Tudo acontece aqui no Trifena, sem internet. Nada da sua planilha sai do aparelho.</p>
        </div>
      ) : (
        <ol className="ia-conversa" role="log" aria-live="polite" aria-label="Conversa com o Tena">
          {lista.map((m) => (
            <li key={m.id} className={`ia-msg ${m.de} ${m.erro ? 'erro' : ''} ${m.feito?.desfeito ? 'desfeito' : ''}`}>
              {m.de === 'tena' && <span className="sr-only">Tena: </span>}
              <p>{comValores(m.texto)}</p>
              {m.linhas && m.linhas.length > 0 && (
                <dl className="ia-linhas">
                  {m.linhas.map((l, i) => (
                    <div key={i}>
                      <dt>{comValores(l.rotulo)}{l.detalhe && <span className="ia-detalhe"> · {l.detalhe}</span>}</dt>
                      <dd>{comValores(l.valor)}</dd>
                    </div>
                  ))}
                </dl>
              )}
              {m.opcoes && m.opcoes.length > 0 && (
                <div className="ia-opcoes">
                  {m.opcoes.map((o) => (
                    <button key={o.rotulo} className="chip-btn" onClick={() => enviar(o.rotulo, o)}>{comValores(o.rotulo)}</button>
                  ))}
                </div>
              )}
              {m.feito && (
                <div className="ia-acoes">
                  {m.feito.desfeito ? (
                    <span className="ia-desfeito">Desfeito.</span>
                  ) : (
                    <>
                      <button
                        className="btn sm ghost"
                        onClick={() => {
                          try {
                            m.feito!.desfazer();
                            mudar(m.id, { feito: { ...m.feito!, desfeito: true } });
                          } catch (e) {
                            dizer({ de: 'tena', texto: erroLegivel(e), erro: true });
                          }
                        }}
                      >
                        <Undo2 size={15} />Desfazer
                      </button>
                      {m.feito.editar && (
                        <button className="btn sm ghost" onClick={() => setEditar(m.feito!.editar)}>
                          <Pencil size={15} />Editar
                        </button>
                      )}
                    </>
                  )}
                </div>
              )}
            </li>
          ))}
        </ol>
      )}
      <div ref={fim} className="ia-fim" aria-hidden="true" />

      {fixos ? createPortal(caixa, fixos) : caixa}

      {editar?.tipo === 'lancamento' && <LancamentoDialog id={editar.id} onClose={() => setEditar(null)} />}
      {editar?.tipo === 'compra' && <CompraDialog id={editar.id} onClose={() => setEditar(null)} />}
    </div>
  );
}
