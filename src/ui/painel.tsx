// Celular: em vez de uma barra cheia de atalhos, um botão só. "Menu" abre um pop-up com todas as
// telas e as ações da planilha; ao lado, o "+" lança de qualquer lugar.
import { useEffect, useRef, type ReactNode } from 'react';
import { LayoutGrid, Plus, X } from 'lucide-react';
import { useSaida } from './kit';
import { IconeTrifena } from './marca';
import { useVoltar } from './voltar';

export interface TelaDoPainel {
  id: string;
  rotulo: string;
  icone: ReactNode;
}

export interface AcaoDoPainel {
  rotulo: string;
  icone: ReactNode;
  fn: () => void;
}

/** Os dois botões que flutuam embaixo. Na conversa com o Tena, o Menu fica só com o ícone, ao lado da caixa de texto. */
export function Doca(props: { aberto: boolean; compacta: boolean; onMenu: () => void; onNovo: () => void }) {
  return (
    <div className={`doca no-print ${props.compacta ? 'compacta' : ''} ${props.aberto ? 'aberta' : ''}`}>
      <button className="doca-menu" onClick={props.onMenu} aria-haspopup="dialog" aria-expanded={props.aberto} aria-label={props.aberto ? 'Fechar o menu' : 'Menu'}>
        {props.aberto ? <X size={21} strokeWidth={2.3} aria-hidden /> : <LayoutGrid size={20} strokeWidth={2.2} aria-hidden />}
        <span>{props.aberto ? 'Fechar' : 'Menu'}</span>
      </button>
      {!props.compacta && (
        <button className="doca-novo" onClick={props.onNovo} aria-label="Novo lançamento">
          <Plus size={26} strokeWidth={2.3} aria-hidden />
        </button>
      )}
    </div>
  );
}

export function Painel(props: {
  nome: string;
  situacao: ReactNode;
  telas: TelaDoPainel[];
  atual: string;
  onTela: (id: string) => void;
  acoes: AcaoDoPainel[];
  onClose: () => void;
}) {
  const fundo = useRef<HTMLDivElement>(null);
  const caixa = useRef<HTMLDivElement>(null);
  const { onClose } = props;
  useSaida(fundo);
  useVoltar(true, onClose, { tipo: 'janela', alvo: () => caixa.current, fechar: onClose });
  useEffect(() => caixa.current?.focus({ preventScroll: true }), []);
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', tecla);
    return () => window.removeEventListener('keydown', tecla);
  }, [onClose]);
  return (
    <div className="painel-fundo no-print" ref={fundo} onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="painel" role="dialog" aria-modal="true" aria-label="Menu do Trifena" tabIndex={-1} ref={caixa}>
        <div className="painel-topo">
          <span className="painel-marca" aria-hidden="true"><IconeTrifena size={36} /></span>
          <div className="grow">
            <b className="ellipsis">{props.nome}</b>
            {props.situacao}
          </div>
        </div>
        <nav className="painel-telas" aria-label="Telas">
          {props.telas.map((t) => (
            <button key={t.id} className={t.id === props.atual ? 'aqui' : ''} aria-current={t.id === props.atual ? 'page' : undefined} onClick={() => props.onTela(t.id)}>
              {t.icone}
              <span>{t.rotulo}</span>
            </button>
          ))}
        </nav>
        <div className="painel-acoes" role="group" aria-label="Planilha">
          {props.acoes.map((a) => (
            <button key={a.rotulo} onClick={() => { onClose(); a.fn(); }}>
              {a.icone}
              <span>{a.rotulo}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
