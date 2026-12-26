// Peças de interface reutilizadas em todas as telas.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Check, Plus, X } from 'lucide-react';
import { fmtBRL, fmtNum, parseMoney } from '../lib/format';
import { enterAvanca, fecharTeclado, prepararCampo, prepararCampos, toqueFechaTeclado } from './teclado';
import { aplicarPaleta, NOMES_CORES, paletaDestaque } from './cores';

export function Modal(props: {
  titulo: ReactNode;
  onClose: () => void;
  children: ReactNode;
  rodape?: ReactNode;
  largo?: boolean;
  fecharNoFundo?: boolean;
}) {
  const { onClose } = props;
  const caixa = useRef<HTMLDivElement>(null);
  const toque = useRef<{ x: number; y: number } | null>(null);
  useEffect(() => {
    if (caixa.current && !caixa.current.contains(document.activeElement)) caixa.current.focus({ preventScroll: true });
  }, []);
  // Campos mudam de um passo para outro: refaz a dica da tecla Enter do celular a cada desenho.
  useEffect(() => prepararCampos(caixa.current));
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div
      className="overlay"
      onMouseDown={(e) => {
        if (e.target !== e.currentTarget) return;
        // Com o teclado do celular aberto, tocar fora só fecha o teclado.
        if (fecharTeclado(caixa.current)) return;
        if (props.fecharNoFundo !== false) onClose();
      }}
    >
      <div
        className={`modal ${props.largo ? 'largo' : ''}`}
        role="dialog"
        aria-modal="true"
        tabIndex={-1}
        ref={caixa}
        style={{ outline: 'none' }}
        onPointerDown={(e) => {
          toque.current = e.pointerType === 'mouse' ? null : { x: e.clientX, y: e.clientY };
        }}
        onPointerUp={(e) => {
          const ini = toque.current;
          toque.current = null;
          if (ini && Math.hypot(e.clientX - ini.x, e.clientY - ini.y) < 10) toqueFechaTeclado(caixa.current, e.target);
        }}
        onFocus={(e) => prepararCampo(caixa.current, e.target)}
        onKeyDown={(e) => enterAvanca(caixa.current, e)}
      >
        <div className="modal-head">
          <h2 className="grow">{props.titulo}</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Fechar" title="Fechar (Esc)">
            <X size={18} />
          </button>
        </div>
        <div className="modal-body">{props.children}</div>
        {props.rodape && <div className="modal-foot">{props.rodape}</div>}
      </div>
    </div>
  );
}

export function Field(props: { label: ReactNode; hint?: ReactNode; children: ReactNode; className?: string; htmlFor?: string }) {
  return (
    <div className={`field ${props.className ?? ''}`}>
      <label htmlFor={props.htmlFor}>{props.label}</label>
      {props.children}
      {props.hint && <span className="hint">{props.hint}</span>}
    </div>
  );
}

/** Campo de dinheiro: aceita "1.234,56", "1234.5", "80"… e mostra formatado. */
export function MoneyInput(props: {
  value: number | null;
  onChange: (cents: number | null) => void;
  id?: string;
  autoFocus?: boolean;
  placeholder?: string;
  className?: string;
  onEnter?: () => void;
  ariaLabel?: string;
}) {
  const [texto, setTexto] = useState(props.value === null ? '' : fmtNum(props.value));
  const [foco, setFoco] = useState(false);
  useEffect(() => {
    if (!foco) setTexto(props.value === null ? '' : fmtNum(props.value));
  }, [props.value, foco]);
  const invalido = texto.trim() !== '' && parseMoney(texto) === null;
  return (
    <input
      id={props.id}
      aria-label={props.ariaLabel}
      className={`input money ${invalido ? 'erro' : ''} ${props.className ?? ''}`}
      inputMode="decimal"
      autoFocus={props.autoFocus}
      placeholder={props.placeholder ?? '0,00'}
      value={texto}
      onFocus={(e) => {
        setFoco(true);
        e.currentTarget.select();
      }}
      onChange={(e) => {
        setTexto(e.target.value);
        props.onChange(parseMoney(e.target.value));
      }}
      onBlur={() => {
        setFoco(false);
        const v = parseMoney(texto);
        setTexto(v === null ? '' : fmtNum(v));
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && props.onEnter) {
          e.preventDefault();
          props.onEnter();
        }
      }}
    />
  );
}

export function Switch(props: { on: boolean; onChange: (v: boolean) => void; label?: string; id?: string }) {
  return (
    <button
      type="button"
      id={props.id}
      role="switch"
      aria-checked={props.on}
      aria-label={props.label}
      className={`switch ${props.on ? 'on' : ''}`}
      onClick={() => props.onChange(!props.on)}
    />
  );
}

export function Seg<T extends string>(props: { value: T; options: { value: T; label: ReactNode }[]; onChange: (v: T) => void }) {
  return (
    <div className="seg" role="radiogroup">
      {props.options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={props.value === o.value} className={props.value === o.value ? 'on' : ''} onClick={() => props.onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Money(props: { v: number | null | undefined; sinal?: boolean; colorir?: boolean; className?: string }) {
  const v = props.v ?? 0;
  const cls = props.colorir ? (v < 0 ? 'neg' : v > 0 ? 'pos' : '') : v < 0 ? 'neg' : '';
  const txt = props.sinal && v > 0 ? `+${fmtBRL(v)}` : fmtBRL(props.v ?? null);
  return <span className={`num ${cls} ${props.className ?? ''}`}>{txt}</span>;
}

/** Movimento reduzido no sistema: valores trocam na hora, sem deslizar. */
export function semMovimento(): boolean {
  return !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

/** Faz um número "deslizar" até o novo valor quando ele muda (ex.: ao marcar uma conta como paga). */
export function useValorAnimado(alvo: number, opcoes: { de?: number; duracao?: number } = {}): number {
  const inicial = opcoes.de ?? alvo;
  const [valor, setValor] = useState(inicial);
  const atual = useRef(inicial);
  useEffect(() => {
    if (semMovimento() || atual.current === alvo) {
      atual.current = alvo;
      setValor(alvo);
      return;
    }
    const de = atual.current;
    const t0 = performance.now();
    const dur = opcoes.duracao ?? 850;
    let raf = 0;
    const passo = (t: number) => {
      const k = Math.min(1, (t - t0) / dur);
      const e = 1 - Math.pow(1 - k, 4);
      const x = Math.round(de + (alvo - de) * e);
      atual.current = x;
      setValor(x);
      if (k < 1) raf = requestAnimationFrame(passo);
    };
    raf = requestAnimationFrame(passo);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [alvo]);
  return valor;
}

/** Como Money, mas desliza até o novo valor. */
export function MoneyVivo(props: { v: number; sinal?: boolean; colorir?: boolean; className?: string; de?: number }) {
  const x = useValorAnimado(props.v, { de: props.de });
  return <Money v={x} sinal={props.sinal} colorir={props.colorir} className={props.className} />;
}

export function Chip(props: { cor?: string | null; children: ReactNode; title?: string }) {
  return (
    <span className="chip" title={props.title}>
      {props.cor && <span className="bolinha" style={{ background: props.cor }} />}
      <span className="ellipsis">{props.children}</span>
    </span>
  );
}

export function Progress(props: { valor: number; total: number }) {
  const pct = props.total > 0 ? Math.min(100, Math.max(0, (props.valor / props.total) * 100)) : 0;
  return (
    <div className={`progress ${props.valor > props.total && props.total > 0 ? 'estourou' : ''}`}>
      <span style={{ width: `${pct}%` }} />
    </div>
  );
}

export function Semaforo(props: { livre: number; porDia: number }) {
  if (props.livre <= 0) return <span className="semaforo vermelho"><span className="dot" />Sem folga</span>;
  if (props.porDia < 3000) return <span className="semaforo amarelo"><span className="dot" />Apertado</span>;
  return <span className="semaforo verde"><span className="dot" />Tranquilo</span>;
}

export const CORES = ['#02505b', '#2563eb', '#16a34a', '#ea580c', '#7c3aed', '#dc2626', '#0891b2', '#ca8a04', '#be185d', '#0d9488', '#4f46e5', '#65a30d', '#475569'];

/** Cor livre (seletor do sistema): mostra a prévia enquanto arrasta e só grava ao confirmar. */
function CorLivre(props: { atual: string; onChange: (c: string) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  const personalizada = !!props.atual && !CORES.includes(props.atual);
  const salvar = useRef(props.onChange);
  salvar.current = props.onChange;
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const previa = () => aplicarPaleta(paletaDestaque(el.value, document.documentElement.dataset.theme === 'dark'));
    const confirmar = () => salvar.current(el.value.toLowerCase());
    el.addEventListener('input', previa);
    el.addEventListener('change', confirmar);
    return () => {
      el.removeEventListener('input', previa);
      el.removeEventListener('change', confirmar);
    };
  }, []);
  return (
    <label className={`cor cor-livre ${personalizada ? 'on' : ''}`} title={personalizada ? `Cor personalizada (${props.atual})` : 'Outra cor…'} style={personalizada ? { background: props.atual } : undefined}>
      <input ref={ref} type="color" defaultValue={/^#[0-9a-f]{6}$/i.test(props.atual) ? props.atual : '#02505b'} aria-label="Escolher outra cor" />
      {personalizada ? <Check size={15} strokeWidth={3} aria-hidden /> : <Plus size={15} strokeWidth={2.6} aria-hidden />}
    </label>
  );
}

export function ColorPicker(props: { value: string; onChange: (c: string) => void; rotulo?: string; livre?: boolean }) {
  const atual = (props.value || '').toLowerCase();
  return (
    <div className="cores" role="radiogroup" aria-label={props.rotulo ?? 'Cor'}>
      {CORES.map((c) => (
        <button
          key={c}
          type="button"
          role="radio"
          aria-checked={atual === c}
          className={`cor ${atual === c ? 'on' : ''}`}
          style={{ background: c }}
          onClick={() => props.onChange(c)}
          aria-label={NOMES_CORES[c] ?? c}
          title={NOMES_CORES[c] ?? c}
        >
          {atual === c && <Check size={15} strokeWidth={3} aria-hidden />}
        </button>
      ))}
      {props.livre && <CorLivre atual={atual} onChange={props.onChange} />}
    </div>
  );
}

export interface MenuItem {
  label?: ReactNode;
  icon?: ReactNode;
  onClick?: () => void;
  perigo?: boolean;
  disabled?: boolean;
  separador?: boolean;
  titulo?: string;
}

export function Menu(props: { trigger: (abrir: () => void, aberto: boolean) => ReactNode; itens: MenuItem[]; alinhar?: 'left' | 'right' }) {
  const [aberto, setAberto] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const [acima, setAcima] = useState(false);
  useEffect(() => {
    if (!aberto) return;
    const fora = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setAberto(false);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setAberto(false);
    };
    document.addEventListener('mousedown', fora);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', fora);
      document.removeEventListener('keydown', esc);
    };
  }, [aberto]);
  useLayoutEffect(() => {
    if (!aberto || !ref.current) return;
    const r = ref.current.getBoundingClientRect();
    setAcima(window.innerHeight - r.bottom < 260 && r.top > 300);
  }, [aberto]);
  return (
    <div className="menu-wrap" ref={ref}>
      {props.trigger(() => setAberto((a) => !a), aberto)}
      {aberto && (
        <div
          className="menu"
          role="menu"
          style={{ [props.alinhar === 'left' ? 'left' : 'right']: 0, ...(acima ? { bottom: 'calc(100% + 4px)' } : { top: 'calc(100% + 4px)' }) }}
        >
          {props.itens.map((it, i) =>
            it.separador ? (
              <div key={i} className="sep" />
            ) : it.titulo ? (
              <div key={i} className="menu-title">{it.titulo}</div>
            ) : (
              <button
                key={i}
                role="menuitem"
                className={it.perigo ? 'perigo' : ''}
                disabled={it.disabled}
                onClick={() => {
                  setAberto(false);
                  it.onClick?.();
                }}
              >
                {it.icon}
                {it.label}
              </button>
            ),
          )}
        </div>
      )}
    </div>
  );
}

/** Texto editável no lugar, como uma célula do Excel: clique, digite, Enter. */
export function EditText(props: { value: string; onSave: (v: string) => void; className?: string; render?: ReactNode; ariaLabel?: string }) {
  const [editando, setEditando] = useState(false);
  const [v, setV] = useState(props.value);
  if (editando) {
    return (
      <input
        className="cell-input"
        autoFocus
        aria-label={props.ariaLabel}
        value={v}
        onChange={(e) => setV(e.target.value)}
        onFocus={(e) => e.currentTarget.select()}
        onBlur={() => {
          setEditando(false);
          if (v.trim() && v !== props.value) props.onSave(v.trim());
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            (e.target as HTMLInputElement).blur();
          }
          if (e.key === 'Escape') {
            setV(props.value);
            setEditando(false);
          }
        }}
      />
    );
  }
  return (
    <button
      type="button"
      className={`cell-edit ${props.className ?? ''}`}
      title="Clique para editar"
      onClick={() => {
        setV(props.value);
        setEditando(true);
      }}
    >
      {props.render ?? props.value}
    </button>
  );
}

export function EditMoney(props: { value: number; onSave: (v: number) => void; className?: string; render?: ReactNode; ariaLabel?: string }) {
  const [editando, setEditando] = useState(false);
  const [v, setV] = useState(fmtNum(props.value));
  if (editando) {
    const salvar = () => {
      setEditando(false);
      const n = parseMoney(v);
      if (n !== null && n !== props.value) props.onSave(Math.abs(n));
    };
    return (
      <input
        className="cell-input num"
        style={{ textAlign: 'right' }}
        autoFocus
        aria-label={props.ariaLabel}
        inputMode="decimal"
        value={v}
        onChange={(e) => setV(e.target.value)}
        onFocus={(e) => e.currentTarget.select()}
        onBlur={salvar}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            (e.target as HTMLInputElement).blur();
          }
          if (e.key === 'Escape') {
            setV(fmtNum(props.value));
            setEditando(false);
          }
        }}
      />
    );
  }
  return (
    <button
      type="button"
      className={`cell-edit num ${props.className ?? ''}`}
      style={{ textAlign: 'right' }}
      title="Clique para editar"
      onClick={() => {
        setV(fmtNum(props.value));
        setEditando(true);
      }}
    >
      {props.render ?? fmtBRL(props.value)}
    </button>
  );
}

export function EditDay(props: { value: number; max: number; onSave: (d: number) => void; render?: ReactNode }) {
  const [editando, setEditando] = useState(false);
  const [v, setV] = useState(String(props.value));
  if (editando) {
    const salvar = () => {
      setEditando(false);
      const n = Math.round(Number(v));
      if (Number.isFinite(n) && n >= 1 && n <= 31 && n !== props.value) props.onSave(Math.min(n, props.max));
    };
    return (
      <input
        className="cell-input num"
        autoFocus
        aria-label="Dia do vencimento"
        inputMode="numeric"
        value={v}
        onChange={(e) => setV(e.target.value.replace(/\D/g, '').slice(0, 2))}
        onFocus={(e) => e.currentTarget.select()}
        onBlur={salvar}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            (e.target as HTMLInputElement).blur();
          }
          if (e.key === 'Escape') setEditando(false);
        }}
      />
    );
  }
  return (
    <button type="button" className="cell-edit num" title="Clique para mudar o dia" onClick={() => { setV(String(props.value)); setEditando(true); }}>
      {props.render ?? props.value}
    </button>
  );
}

export function Vazio(props: { icone?: ReactNode; titulo: ReactNode; texto?: ReactNode; acao?: ReactNode }) {
  return (
    <div className="vazio">
      {props.icone}
      <h3>{props.titulo}</h3>
      {props.texto && <p className="small">{props.texto}</p>}
      {props.acao}
    </div>
  );
}

export { IconeTena as Logo } from './marca';

// ---------- Ajustes (Configurações) ----------

/** Grupo de ajustes, como nos Ajustes do celular: título, explicação curta e as linhas num cartão. */
export function Grupo(props: { titulo?: ReactNode; descricao?: ReactNode; icone?: ReactNode; acao?: ReactNode; children: ReactNode; className?: string; semCartao?: boolean }) {
  return (
    <section className={`grupo ${props.className ?? ''}`}>
      {(props.titulo || props.acao) && (
        <header className="grupo-cab">
          <div className="grupo-tit">
            {props.titulo && <h3>{props.icone}{props.titulo}</h3>}
            {props.descricao && <p>{props.descricao}</p>}
          </div>
          {props.acao && <div className="grupo-acao">{props.acao}</div>}
        </header>
      )}
      {props.semCartao ? props.children : <div className="grupo-corpo">{props.children}</div>}
    </section>
  );
}

/** Linha de ajuste: o que é (e uma explicação) à esquerda; o controle à direita. No celular, um embaixo do outro. */
export function Linha(props: { rotulo: ReactNode; dica?: ReactNode; htmlFor?: string; children?: ReactNode; empilhar?: boolean; className?: string }) {
  return (
    <div className={`linha-aj ${props.empilhar ? 'empilha' : ''} ${props.className ?? ''}`}>
      <div className="linha-aj-txt">
        {props.htmlFor ? <label className="linha-aj-rot" htmlFor={props.htmlFor}>{props.rotulo}</label> : <span className="linha-aj-rot">{props.rotulo}</span>}
        {props.dica && <span className="linha-aj-dica">{props.dica}</span>}
      </div>
      {props.children !== undefined && <div className="linha-aj-ctl">{props.children}</div>}
    </div>
  );
}

/** Mostra "✓ Salvo" por um instante depois de uma mudança. */
export function useSalvo(): [boolean, () => void] {
  const [salvo, setSalvo] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => () => clearTimeout(timer.current), []);
  return [
    salvo,
    () => {
      setSalvo(true);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setSalvo(false), 1800);
    },
  ];
}

export function SeloSalvo({ visivel }: { visivel: boolean }) {
  return (
    <span className={`selo-salvo ${visivel ? 'on' : ''}`} aria-live="polite">
      {visivel && <><Check size={14} strokeWidth={3} aria-hidden />Salvo</>}
    </span>
  );
}

/** Campo de texto que salva sozinho ao sair dele (ou com Enter), sem botão "Salvar". */
export function CampoTexto(props: { id: string; valor: string; onSalvar: (v: string) => void; placeholder?: string; padrao?: string; largura?: string }) {
  const [v, setV] = useState(props.valor);
  const [salvo, marcar] = useSalvo();
  useEffect(() => setV(props.valor), [props.valor]);
  const salvar = () => {
    const limpo = v.trim() || props.padrao || '';
    if (limpo !== v) setV(limpo);
    if (limpo === props.valor) return;
    props.onSalvar(limpo);
    marcar();
  };
  return (
    <div className="campo-salva" style={props.largura ? { width: props.largura } : undefined}>
      <input
        id={props.id}
        className="input"
        value={v}
        placeholder={props.placeholder}
        onChange={(e) => setV(e.target.value)}
        onBlur={salvar}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            (e.target as HTMLInputElement).blur();
          }
        }}
      />
      <SeloSalvo visivel={salvo} />
    </div>
  );
}
