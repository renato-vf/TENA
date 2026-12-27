// Busca rápida (Ctrl+K ou a lupa no topo): acha lançamentos e compras pelo nome,
// leva a qualquer tela e dispara as ações mais usadas, tudo pelo teclado.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  BarChart3, BookHeart, CalendarDays, CircleHelp, CreditCard, Home, Landmark, LayoutList, Moon, Plus, Receipt, Repeat, Scale, Search, Settings,
  ShieldCheck, ShoppingBag, Sparkles, Sun, Target,
} from 'lucide-react';
import { store, useStore } from '../db/store';
import { lancView } from '../db/ops';
import type { LancamentoView } from '../db/types';
import { currentYm, fmtBRL, fmtDate, todayISO } from '../lib/format';
import { irPara, type Tela } from '../ui/navegar';
import { useCelular } from '../ui/celular';
import { useSaida } from '../ui/kit';
import { useVoltar } from '../ui/voltar';
import { LancamentoDialog } from './LancamentoDialog';
import { PossoComprarDialog } from './PossoComprar';
import { CompraDialog } from './Cartoes';
import { fazerCopiaAgora } from './Copias';

/** Abre a busca rápida de qualquer lugar. */
export function abrirBusca() {
  window.dispatchEvent(new CustomEvent('tena:busca'));
}

const sem = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

interface Item {
  id: string;
  icone: ReactNode;
  titulo: string;
  detalhe?: string;
  valor?: ReactNode;
  grupo: 'Ir para' | 'Ações' | 'Lançamentos' | 'Compras no cartão';
  fazer: () => void;
}

const TELAS: { tela: Tela; nome: string; icone: ReactNode; outros?: string }[] = [
  { tela: 'inicio', nome: 'Início', icone: <Home size={17} />, outros: 'painel resumo horizonte livre para gastar' },
  { tela: 'assistente', nome: 'Tena AI', icone: <Sparkles size={17} />, outros: 'conversa chat escrever assistente inteligencia' },
  { tela: 'mes', nome: 'Mês', icone: <CalendarDays size={17} />, outros: 'contas do mes lancamentos' },
  { tela: 'extrato', nome: 'Extrato do mês', icone: <Receipt size={17} />, outros: 'saldo dia a dia imprimir pdf' },
  { tela: 'cartoes', nome: 'Cartões', icone: <CreditCard size={17} />, outros: 'fatura cartao de credito' },
  { tela: 'financiamentos', nome: 'Financiamentos', icone: <Landmark size={17} />, outros: 'emprestimo parcelas carro casa' },
  { tela: 'metas', nome: 'Metas', icone: <Target size={17} />, outros: 'reserva de emergencia guardar' },
  { tela: 'memorias', nome: 'Memórias', icone: <BookHeart size={17} />, outros: 'relatorio anual encerrar ano' },
  { tela: 'ano', nome: 'Ano', icone: <BarChart3 size={17} />, outros: 'visao anual graficos' },
  { tela: 'lancamentos', nome: 'Lançamentos', icone: <LayoutList size={17} />, outros: 'todos filtros exportar csv' },
  { tela: 'fixas', nome: 'Fixas e parcelas', icone: <Repeat size={17} />, outros: 'contas fixas recorrentes' },
  { tela: 'config', nome: 'Configurações', icone: <Settings size={17} />, outros: 'tema senha categorias secoes contas aparencia' },
];

export function Busca({ onClose }: { onClose: () => void }) {
  useStore();
  const [q, setQ] = useState('');
  const [ativo, setAtivo] = useState(0);
  const [dialogo, setDialogo] = useState<ReactNode>(null);
  const lista = useRef<HTMLDivElement>(null);
  const caixa = useRef<HTMLDivElement>(null);
  const termo = sem(q.trim());
  const fundo = useRef<HTMLDivElement>(null);
  const celular = useCelular();
  useSaida(fundo);
  useVoltar(!dialogo, onClose, { tipo: 'janela', alvo: () => caixa.current });

  // Tudo o que dá para buscar (lido uma vez por abertura).
  const base = useMemo(() => {
    const lancs = lancView('1 = 1', [], `ABS(julianday(l.vencimento) - julianday('${todayISO()}')), l.vencimento DESC, l.id DESC`);
    const compras = store.all<{ id: number; descricao: string; data: string; valor: number; parcelas: number; cartao: string }>(
      'SELECT c.id, c.descricao, c.data, c.valor, c.parcelas, k.nome AS cartao FROM compras c JOIN cartoes k ON k.id = c.cartao_id ORDER BY c.data DESC, c.id DESC',
    );
    return { lancs, compras };
  }, []);

  const escuro = document.documentElement.dataset.theme === 'dark';
  const acoes: (Item & { chaves: string })[] = [
    { id: 'a-novo', grupo: 'Ações', icone: <Plus size={17} />, titulo: 'Novo lançamento', chaves: 'adicionar conta entrada saida gasto', fazer: () => setDialogo(<LancamentoDialog ym={currentYm()} onClose={onClose} />) },
    {
      id: 'a-cal', grupo: 'Ações', icone: <CalendarDays size={17} />, titulo: 'Ver o calendário do mês', chaves: 'calendario dias vencimentos agenda',
      fazer: () => { try { localStorage.setItem('tena:vista-mes', 'calendario'); } catch { /* sem armazenamento */ } onClose(); irPara('mes'); window.dispatchEvent(new CustomEvent('tena:vista-mes', { detail: 'calendario' })); },
    },
    { id: 'a-posso', grupo: 'Ações', icone: <Scale size={17} />, titulo: 'Posso comprar?', chaves: 'simular compra cabe', fazer: () => setDialogo(<PossoComprarDialog onClose={onClose} />) },
    ...(store.all('SELECT id FROM cartoes LIMIT 1').length
      ? [{ id: 'a-compra', grupo: 'Ações' as const, icone: <ShoppingBag size={17} />, titulo: 'Nova compra no cartão', chaves: 'lancar compra cartao parcelada', fazer: () => setDialogo(<CompraDialog onClose={onClose} />) }]
      : []),
    {
      id: 'a-tema', grupo: 'Ações', icone: escuro ? <Sun size={17} /> : <Moon size={17} />, titulo: escuro ? 'Usar o tema claro' : 'Usar o tema escuro', chaves: 'tema escuro claro noite aparencia',
      fazer: () => { store.mutate(() => store.setMeta('tema', escuro ? 'claro' : 'escuro'), { undoable: false }); onClose(); },
    },
    { id: 'a-copia', grupo: 'Ações', icone: <ShieldCheck size={17} />, titulo: 'Fazer cópia de segurança agora', chaves: 'backup copia seguranca', fazer: () => { onClose(); void fazerCopiaAgora(); } },
    { id: 'a-ajuda', grupo: 'Ações', icone: <CircleHelp size={17} />, titulo: 'Abrir o tutorial de primeiros passos', chaves: 'ajuda como usar tutorial', fazer: () => { onClose(); window.dispatchEvent(new CustomEvent('tena:tutorial', { detail: 'inicio' })); } },
  ];

  const itens: Item[] = [];
  const bate = (...textos: string[]) => !termo || termo.split(/\s+/).every((p) => textos.some((t) => sem(t).includes(p)));
  const telas: Item[] = TELAS.filter((t) => bate(t.nome, t.outros ?? '')).map((t) => ({ id: `t-${t.tela}`, grupo: 'Ir para', icone: t.icone, titulo: t.nome, fazer: () => { onClose(); irPara(t.tela); } }));
  const feitas = acoes.filter((a) => bate(a.titulo, a.chaves));
  // No celular as telas já estão no Menu: as ações vêm primeiro.
  itens.push(...(celular && !termo ? [...feitas, ...telas] : [...telas, ...feitas]));
  if (termo.length >= 2) {
    // Uma vez cada conta (a ocorrência mais perto de hoje), para as fixas não lotarem a lista.
    const vistos = new Set<string>();
    const ls = base.lancs
      .filter((l) => bate(l.descricao, l.categoria_nome ?? '', l.secao_nome, l.observacao ?? ''))
      .filter((l) => {
        const k = sem(l.descricao);
        if (vistos.has(k)) return false;
        vistos.add(k);
        return true;
      })
      .slice(0, 8);
    for (const l of ls) itens.push(itemDoLancamento(l));
    const cs = base.compras.filter((c) => bate(c.descricao, c.cartao)).slice(0, 5);
    for (const c of cs)
      itens.push({
        id: `c-${c.id}`, grupo: 'Compras no cartão', icone: <CreditCard size={17} />, titulo: c.descricao,
        detalhe: `${c.cartao} · ${fmtDate(c.data)}${c.parcelas > 1 ? ` · ${c.parcelas}x` : ''}`, valor: <span className="num">{fmtBRL(c.valor)}</span>,
        fazer: () => setDialogo(<CompraDialog id={c.id} onClose={onClose} />),
      });
  }
  function itemDoLancamento(l: LancamentoView): Item {
    const entrada = l.tipo === 'entrada';
    return {
      id: `l-${l.id}`, grupo: 'Lançamentos', icone: <span className="busca-bola" style={{ background: l.secao_cor }} />, titulo: l.descricao,
      detalhe: `${fmtDate(l.vencimento)} · ${l.secao_nome}${l.status === 'pago' ? (entrada ? ' · recebido' : ' · pago') : l.status === 'aberto' && l.vencimento < todayISO() ? ' · atrasado' : ''}`,
      valor: <span className={`num ${entrada ? 'pos' : ''}`}>{entrada ? '' : '−'}{fmtBRL(l.valor_previsto)}</span>,
      fazer: () => {
        if (l.cartao_id) {
          onClose();
          irPara('cartoes', { cartaoId: l.cartao_id, fatura: l.competencia });
        } else setDialogo(<LancamentoDialog id={l.id} onClose={onClose} />);
      },
    };
  }

  const n = itens.length;
  const sel = Math.min(ativo, Math.max(0, n - 1));
  useEffect(() => setAtivo(0), [termo]);
  useEffect(() => {
    lista.current?.querySelector('.busca-item.ativo')?.scrollIntoView({ block: 'nearest' });
  }, [sel]);

  useEffect(() => {
    // Esc fecha mesmo quando o campo não está em foco.
    const tecla = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !dialogo) onClose();
    };
    window.addEventListener('keydown', tecla);
    return () => window.removeEventListener('keydown', tecla);
  }, [dialogo, onClose]);

  if (dialogo) return <>{dialogo}</>;

  let grupoAnterior = '';
  return (
    <div className="overlay busca-fundo" ref={fundo} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="busca" role="dialog" aria-modal="true" aria-label="Busca rápida" ref={caixa}>
        <div className="busca-campo">
          <Search size={20} />
          <input
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={celular ? 'Conta, compra, tela ou ação' : 'Buscar contas, compras, telas e ações'}
            enterKeyHint="go"
            aria-label="Buscar"
            aria-controls="busca-lista"
            aria-activedescendant={n ? `busca-${itens[sel].id}` : undefined}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') { e.preventDefault(); setAtivo((sel + 1) % Math.max(1, n)); }
              else if (e.key === 'ArrowUp') { e.preventDefault(); setAtivo((sel - 1 + n) % Math.max(1, n)); }
              else if (e.key === 'Enter' && n) { e.preventDefault(); itens[sel].fazer(); }
              else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose(); }
            }}
          />
          {celular ? <button type="button" className="busca-fechar" onClick={onClose}>Fechar</button> : <kbd className="busca-esc">Esc</kbd>}
        </div>
        <div className="busca-lista" id="busca-lista" role="listbox" ref={lista}>
          {itens.map((it, i) => {
            const cab = it.grupo !== grupoAnterior ? it.grupo : null;
            grupoAnterior = it.grupo;
            return (
              <div key={it.id}>
                {cab && <div className="busca-grupo">{cab}</div>}
                <button
                  id={`busca-${it.id}`}
                  role="option"
                  aria-selected={i === sel}
                  className={`busca-item ${i === sel ? 'ativo' : ''}`}
                  onMouseMove={() => i !== sel && setAtivo(i)}
                  onClick={() => it.fazer()}
                >
                  <span className="busca-ic">{it.icone}</span>
                  <span className="busca-txt">
                    <span className="ellipsis">{it.titulo}</span>
                    {it.detalhe && <span className="busca-det ellipsis">{it.detalhe}</span>}
                  </span>
                  {it.valor}
                </button>
              </div>
            );
          })}
          {!n && <p className="busca-nada">Nada encontrado para “{q.trim()}”. Tente outra palavra, como o nome da conta ou da loja.</p>}
          {termo.length === 1 && <p className="busca-nada">Digite mais uma letra para buscar nos lançamentos.</p>}
        </div>
        <div className="busca-pe">
          <span><kbd>↑</kbd><kbd>↓</kbd> escolher</span>
          <span><kbd>Enter</kbd> abrir</span>
          <span className="busca-pe-dir">Ctrl+K abre de qualquer tela</span>
        </div>
      </div>
    </div>
  );
}
