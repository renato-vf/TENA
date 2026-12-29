// Balões de detalhe: o essencial fica à vista e o resto aparece ao passar o mouse,
// ao tocar (celular) ou com o teclado (Tab). Esc ou um toque fora fecham.
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Info as IconeInfo } from 'lucide-react';

let abertoAgora: (() => void) | null = null; // só um balão aberto por vez

export function Pop(props: {
  /** O que fica à vista (o "gatilho"). */
  alvo: ReactNode;
  /** O que aparece no balão. */
  children: ReactNode;
  titulo?: string;
  /** Classe do elemento que envolve o gatilho (ex.: "kpi"). */
  className?: string;
  /** Balão com botões dentro: não fecha quando o mouse passa para ele. */
  interativo?: boolean;
  /** Elemento do gatilho (padrão: div). */
  como?: 'div' | 'span';
  /** Texto para leitores de tela (padrão: "Ver detalhes"). */
  rotulo?: string;
  largura?: number;
}) {
  const [aberto, setAberto] = useState(false);
  const alvo = useRef<HTMLElement>(null);
  const balao = useRef<HTMLDivElement>(null);
  const timer = useRef(0);
  const semReabrir = useRef(false); // o foco devolvido depois do Esc não reabre o balão
  const [pos, setPos] = useState<{ left: number; top: number; emCima: boolean } | null>(null);
  const id = useId();
  const largura = props.largura ?? 300;

  const abrir = () => {
    window.clearTimeout(timer.current);
    if (abertoAgora && abertoAgora !== fechar) abertoAgora();
    abertoAgora = fechar;
    setAberto(true);
  };
  const fechar = () => {
    window.clearTimeout(timer.current);
    if (abertoAgora === fechar) abertoAgora = null;
    setAberto(false);
  };
  const depois = (fn: () => void, ms: number) => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(fn, ms);
  };

  useLayoutEffect(() => {
    if (!aberto || !alvo.current) return;
    const r = alvo.current.getBoundingClientRect();
    const w = Math.min(largura, window.innerWidth - 24);
    const left = Math.max(12, Math.min(r.left + r.width / 2 - w / 2, window.innerWidth - w - 12));
    const emCima = window.innerHeight - r.bottom < 240 && r.top > 260;
    setPos({ left, top: emCima ? r.top - 10 : r.bottom + 10, emCima });
  }, [aberto, largura]);

  useEffect(() => {
    if (!aberto) return;
    const fora = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!alvo.current?.contains(t) && !balao.current?.contains(t)) fechar();
    };
    const tecla = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        fechar();
        semReabrir.current = true;
        alvo.current?.focus();
        semReabrir.current = false;
      }
    };
    const rolou = (e: Event) => {
      if (!balao.current?.contains(e.target as Node)) fechar();
    };
    document.addEventListener('pointerdown', fora, true);
    document.addEventListener('keydown', tecla, true);
    window.addEventListener('scroll', rolou, true);
    window.addEventListener('resize', fechar);
    return () => {
      document.removeEventListener('pointerdown', fora, true);
      document.removeEventListener('keydown', tecla, true);
      window.removeEventListener('scroll', rolou, true);
      window.removeEventListener('resize', fechar);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aberto]);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const Tag = props.como ?? 'div';
  return (
    <>
      <Tag
        ref={alvo as never}
        className={`pop-alvo ${props.className ?? ''} ${aberto ? 'pop-aberto' : ''}`}
        tabIndex={0}
        role="button"
        aria-expanded={aberto}
        aria-describedby={aberto ? id : undefined}
        aria-label={props.rotulo}
        onPointerEnter={(e: React.PointerEvent) => e.pointerType === 'mouse' && depois(abrir, 160)}
        onPointerLeave={(e: React.PointerEvent) => e.pointerType === 'mouse' && depois(fechar, props.interativo ? 220 : 90)}
        onClick={(e: React.MouseEvent) => {
          if ((e.target as HTMLElement).closest('button, a, input, select') && e.target !== e.currentTarget) return;
          if (aberto) fechar();
          else abrir();
        }}
        onFocus={(e: React.FocusEvent) => !semReabrir.current && e.target === e.currentTarget && e.currentTarget.matches(':focus-visible') && abrir()}
        onBlur={(e: React.FocusEvent) => {
          if (!balao.current?.contains(e.relatedTarget as Node)) depois(fechar, 120);
        }}
        onKeyDown={(e: React.KeyboardEvent) => {
          if ((e.key === 'Enter' || e.key === ' ') && e.target === e.currentTarget) {
            e.preventDefault();
            if (aberto) fechar();
            else abrir();
          }
        }}
      >
        {props.alvo}
      </Tag>
      {aberto &&
        pos &&
        createPortal(
          <div
            ref={balao}
            id={id}
            role={props.interativo ? 'dialog' : 'tooltip'}
            aria-label={props.titulo}
            className={`pop ${pos.emCima ? 'em-cima' : ''}`}
            style={{ left: pos.left, top: pos.top, width: Math.min(largura, window.innerWidth - 24) }}
            onPointerEnter={() => window.clearTimeout(timer.current)}
            onPointerLeave={(e) => e.pointerType === 'mouse' && depois(fechar, 160)}
            onBlur={(e) => {
              if (!balao.current?.contains(e.relatedTarget as Node) && !alvo.current?.contains(e.relatedTarget as Node)) depois(fechar, 120);
            }}
          >
            {props.titulo && <div className="pop-titulo">{props.titulo}</div>}
            {props.children}
          </div>,
          document.body,
        )}
    </>
  );
}

/** Ícone ⓘ discreto que explica algo sem ocupar a tela. */
export function Info(props: { children: ReactNode; titulo?: string; rotulo?: string; largura?: number }) {
  return (
    <Pop como="span" className="info-ic" alvo={<IconeInfo size={15} aria-hidden="true" />} titulo={props.titulo} rotulo={props.rotulo ?? `Saiba mais${props.titulo ? `: ${props.titulo}` : ''}`} largura={props.largura}>
      <div className="pop-texto">{props.children}</div>
    </Pop>
  );
}

/** Linhas "rótulo … valor" dentro de um balão. */
export function PopLinhas(props: { linhas: { r: ReactNode; v: ReactNode; forte?: boolean }[] }) {
  return (
    <div className="pop-linhas">
      {props.linhas.map((l, i) => (
        <div key={i} className={l.forte ? 'forte' : ''}>
          <span>{l.r}</span>
          <span className={typeof l.v === 'string' && !l.v.includes('R$') ? 'num dia' : 'num'}>{l.v}</span>
        </div>
      ))}
    </div>
  );
}
