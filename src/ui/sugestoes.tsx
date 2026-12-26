// Sugestões enquanto digita (como o Excel completa a coluna): ao escrever a descrição de um
// lançamento, aparecem os que você já lançou com nome parecido; escolher um preenche seção,
// categoria, conta e valor de uma vez.
import { useMemo, useRef, useState, type InputHTMLAttributes, type KeyboardEvent } from 'react';
import { History } from 'lucide-react';
import { store } from '../db/store';
import { fmtBRL } from '../lib/format';

export interface Sugestao {
  descricao: string;
  secao_id: number;
  secao_nome: string;
  categoria_id: number | null;
  categoria_nome: string | null;
  categoria_icone: string | null;
  conta_id: number | null;
  valor: number;
  n: number;
  ultimo: string;
}

let cache: { versao: number; lista: Sugestao[] } | null = null;

/** Lançamentos já feitos, um por descrição (o mais recente de cada), dos mais usados para os menos. */
export function historicoDeLancamentos(): Sugestao[] {
  if (cache && cache.versao === store.version) return cache.lista;
  const lista = store.all<Sugestao>(
    `SELECT l.descricao AS descricao, l.secao_id AS secao_id, s.nome AS secao_nome, l.categoria_id AS categoria_id,
            c.nome AS categoria_nome, c.icone AS categoria_icone, l.conta_id AS conta_id, l.valor_previsto AS valor,
            max(l.vencimento) AS ultimo, count(*) AS n
     FROM lancamentos l
     JOIN secoes s ON s.id = l.secao_id
     LEFT JOIN categorias c ON c.id = l.categoria_id
     WHERE l.status <> 'cancelado' AND s.sistema IS NULL AND s.ativa = 1 AND l.cartao_id IS NULL AND l.meta_id IS NULL AND trim(l.descricao) <> ''
     GROUP BY lower(trim(l.descricao))
     ORDER BY ultimo DESC
     LIMIT 800`,
  );
  cache = { versao: store.version, lista };
  return lista;
}

const sem = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

/** As melhores sugestões para o que já foi digitado (começo da descrição primeiro, depois começo de palavra). */
export function filtrarSugestoes(lista: Sugestao[], termo: string, max = 6): Sugestao[] {
  const t = sem(termo);
  if (t.length < 2) return [];
  const pontos = (s: Sugestao) => {
    const d = sem(s.descricao);
    if (d === t) return -1;
    if (d.startsWith(t)) return 0;
    if (d.split(/[\s\-/(]+/).some((p) => p.startsWith(t))) return 1;
    if (d.includes(t)) return 2;
    return 9;
  };
  return lista
    .map((s) => ({ s, p: pontos(s) }))
    .filter((x) => x.p >= 0 && x.p < 9)
    .sort((a, b) => a.p - b.p || b.s.n - a.s.n || (a.s.ultimo < b.s.ultimo ? 1 : -1))
    .slice(0, max)
    .map((x) => x.s);
}

function Destaque({ texto, termo }: { texto: string; termo: string }) {
  const i = sem(texto).indexOf(sem(termo));
  if (i < 0 || !termo.trim()) return <>{texto}</>;
  const f = i + termo.trim().length;
  return <>{texto.slice(0, i)}<mark>{texto.slice(i, f)}</mark>{texto.slice(f)}</>;
}

/** Campo de texto com a lista de sugestões embaixo (teclado: setas, Enter, Esc). */
export function CampoSugestoes(
  props: Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'value'> & {
    id: string;
    value: string;
    onChange: (v: string) => void;
    onEscolher: (s: Sugestao) => void;
    ativo?: boolean;
  },
) {
  const { value, onChange, onEscolher, ativo = true, onKeyDown, onBlur, ...resto } = props;
  const [aberto, setAberto] = useState(false);
  const [atual, setAtual] = useState(-1);
  const [escolhido, setEscolhido] = useState('');
  const listaId = `${props.id}-sugestoes`;
  const itens = useMemo(() => (ativo && value !== escolhido ? filtrarSugestoes(historicoDeLancamentos(), value) : []), [ativo, value, escolhido]);
  const visivel = aberto && itens.length > 0;
  const fechar = useRef<ReturnType<typeof setTimeout>>();

  const escolher = (s: Sugestao) => {
    setEscolhido(s.descricao);
    setAberto(false);
    setAtual(-1);
    onEscolher(s);
  };
  const teclas = (e: KeyboardEvent<HTMLInputElement>) => {
    if (visivel) {
      // Setas percorrem a lista; passar do fim volta para o campo (-1).
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setAtual((a) => (a + 1 >= itens.length ? -1 : a + 1));
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setAtual((a) => (a <= -1 ? itens.length - 1 : a - 1));
        return;
      }
      if (e.key === 'Enter' && atual >= 0) {
        e.preventDefault();
        escolher(itens[atual]);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setAberto(false);
        return;
      }
    }
    onKeyDown?.(e);
  };

  return (
    <div className="sug-campo">
      <input
        {...resto}
        value={value}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={visivel}
        aria-controls={listaId}
        aria-activedescendant={visivel && atual >= 0 ? `${listaId}-${atual}` : undefined}
        autoComplete="off"
        onChange={(e) => {
          onChange(e.target.value);
          setAberto(true);
          setAtual(-1);
        }}
        onFocus={() => setAberto(true)}
        onKeyDown={teclas}
        onBlur={(e) => {
          clearTimeout(fechar.current);
          fechar.current = setTimeout(() => setAberto(false), 120);
          onBlur?.(e);
        }}
      />
      {visivel && (
        <ul id={listaId} role="listbox" className="sugestoes" aria-label="Lançamentos parecidos que você já fez">
          <li className="sug-titulo" role="presentation"><History size={13} aria-hidden /> Já lançados</li>
          {itens.map((s, i) => (
            <li
              key={s.descricao}
              id={`${listaId}-${i}`}
              role="option"
              aria-selected={i === atual}
              className={i === atual ? 'on' : ''}
              onMouseDown={(e) => {
                e.preventDefault();
                escolher(s);
              }}
              onMouseEnter={() => setAtual(i)}
            >
              <span className="sug-nome"><Destaque texto={s.descricao} termo={value} /></span>
              <span className="sug-meta">
                {s.secao_nome}
                {s.categoria_nome ? ` · ${s.categoria_icone ?? ''} ${s.categoria_nome}` : ''}
              </span>
              <span className="sug-valor num">{fmtBRL(s.valor)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
