// A tela principal: o mês como na planilha (Entradas, Gastos fixos, Gastos
// extras e Situação do mês), mas montado sozinho e sempre certo.
import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, CalendarDays, Check, Copy, List, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, CreditCard, Landmark, MoreHorizontal, Pencil, PiggyBank, Plus, Receipt, Repeat, RotateCcw, Lightbulb, Trash2 } from 'lucide-react';
import { store, useStore } from '../db/store';
import {
  criarLancamento, duplicarLancamento, editarLancamento, excluirLancamento, garantirMes, lancView, marcarPago, mesFechado, reativar, secoes,
  type Escopo,
} from '../db/ops';
import { livreParaGastar, paraQueFalta, resumoMes, semDados, type ResumoMes } from '../db/calc';
import type { LancamentoView, Secao } from '../db/types';
import { EditDay, EditMoney, EditText, Menu, Money, MoneyInput, MoneyVivo, Seg, Semaforo } from '../ui/kit';
import { CalendarioMes } from './Calendario';
import { escolher, toast } from '../ui/servicos';
import { antesDoPagamento, avisarPagamento } from '../ui/pagamento';
import { LancamentoDialog, type LancamentoDialogProps } from './LancamentoDialog';
import { garantirFaturas, itensDaFatura } from '../db/cartoes';
import { irPara } from '../ui/navegar';
import { CompraDialog } from './Cartoes';
import { nota, salvarNota } from '../db/anos';
import { Pop, PopLinhas } from '../ui/pop';
import { toqueNaLinha, useCelular, verboTocar } from '../ui/celular';
import { BookHeart, Lock, NotebookPen } from 'lucide-react';
import { addMonths, currentYm, dateInMonth, dayOf, daysInMonth, fmtBRL, fmtDate, fmtDayMonth, monthLabel, monthShort, plural, todayISO } from '../lib/format';
import { toastDesfazer } from '../ui/desfazer';
import { comValores, Vlr } from '../ui/privado';

export function MesNav(props: { ym: string; setYm: (ym: string) => void }) {
  const celular = useCelular();
  return (
    <div className="mes-nav">
      <button className="icon-btn" onClick={() => props.setYm(addMonths(props.ym, -1))} aria-label="Mês anterior" title="Mês anterior (Alt+←)">
        <ChevronLeft size={20} />
      </button>
      <div className="mes-titulo" aria-live="polite">
        <span key={props.ym} className="mes-titulo-txt">{monthLabel(props.ym)}</span>
        {/* No celular, tocar no nome do mês abre a roda de meses do aparelho; "limpar" volta para o mês atual. */}
        {celular && <input type="month" className="mes-escolher" value={props.ym} onChange={(e) => props.setYm(e.target.value || currentYm())} aria-label="Escolher o mês" />}
      </div>
      <button className="icon-btn" onClick={() => props.setYm(addMonths(props.ym, 1))} aria-label="Próximo mês" title="Próximo mês (Alt+→)">
        <ChevronRight size={20} />
      </button>
      {props.ym !== currentYm() ? (
        <button className="btn sm ghost mes-hoje" onClick={() => props.setYm(currentYm())}>
          {!celular && <CalendarDays size={15} />}
          {celular ? 'voltar para hoje' : 'Hoje'}
        </button>
      ) : celular && <span className="mes-hoje atual">este mês</span>}
    </div>
  );
}

function SituacaoMes({ r, ym }: { r: ResumoMes; ym: string }) {
  const livre = livreParaGastar(ym);
  const nada = semDados(livre);
  const atual = r.fase === 'atual';
  const celular = useCelular();
  const label = (t: string, curto?: string) => <span className="label">{celular && curto ? curto : t}<span className="kpi-mais" aria-hidden="true" /></span>;
  return (
    <div className="card situacao" aria-label="Situação do mês">
      <Pop className="kpi-celula" titulo={r.inicioConta ? 'Saldo inicial' : 'Saldo no início do mês'} rotulo="Saldo no início: detalhes"
        alvo={<>{label(r.inicioConta ? 'Saldo inicial' : 'Saldo no início do mês', 'Saldo no início')}<MoneyVivo v={r.inicio + r.ajustes} className="value" /></>}>
        <p className="pop-texto">
          {r.inicioConta ? `Saldo que você informou para ${fmtDayMonth(r.inicioConta)}.` : r.fase === 'futuro' ? 'Previsto: o que deve sobrar dos meses anteriores.' : 'O que havia nas suas contas no dia 1º.'}
        </p>
        {r.ajustes !== 0 && <p className="pop-nota">Inclui <Vlr v={r.ajustes} /> de ajustes de saldo.</p>}
      </Pop>
      <Pop className="kpi-celula" titulo="Entradas do mês" rotulo="Entradas: detalhes"
        alvo={<>{label('Entradas')}<MoneyVivo v={r.entrou + r.vaiEntrar} className="value pos" />
          {atual && r.atrasoAnterior.entradas > 0 && <span className="kpi-alerta warn-text">inclui <Vlr v={r.atrasoAnterior.entradas} /> atrasado</span>}</>}>
        <PopLinhas linhas={[
          { r: 'Já recebido', v: fmtBRL(r.entrou) },
          { r: r.fase === 'passado' ? 'Ficou sem receber' : 'Falta receber', v: fmtBRL(r.vaiEntrar) },
          { r: 'Total', v: fmtBRL(r.entrou + r.vaiEntrar), forte: true },
        ]} />
      </Pop>
      <Pop className="kpi-celula" titulo="Saídas do mês" rotulo="Saídas: detalhes"
        alvo={<>{label('Saídas')}<MoneyVivo v={-(r.saiu + r.vaiSair)} className="value" />
          {atual && r.atrasoAnterior.saidas > 0 && <span className="kpi-alerta neg">inclui <Vlr v={r.atrasoAnterior.saidas} /> em atraso</span>}</>}>
        <PopLinhas linhas={[
          { r: 'Já pago', v: fmtBRL(r.saiu) },
          { r: r.fase === 'passado' ? 'Ficou sem pagar' : 'Falta pagar', v: fmtBRL(r.vaiSair) },
          { r: 'Total', v: fmtBRL(r.saiu + r.vaiSair), forte: true },
        ]} />
      </Pop>
      <Pop className="kpi-celula" titulo={r.fase === 'passado' ? 'Saldo no fim do mês' : 'Previsto para o fim do mês'} rotulo="Fim do mês: detalhes"
        alvo={<>{label(r.fase === 'passado' ? 'Saldo no fim do mês' : 'Previsto para o fim do mês', r.fase === 'passado' ? 'Saldo no fim' : 'Previsto no fim')}<MoneyVivo v={r.fim} className="value" /></>}>
        {atual && r.saldoHoje !== null ? (
          <PopLinhas linhas={[
            { r: 'Saldo hoje', v: fmtBRL(r.saldoHoje) },
            { r: 'Ainda entra', v: `+ ${fmtBRL(r.vaiEntrar)}` },
            { r: 'Ainda sai', v: `− ${fmtBRL(r.vaiSair)}` },
            { r: 'Fim do mês', v: fmtBRL(r.fim), forte: true },
          ]} />
        ) : (
          <p className="pop-texto">{r.fase === 'passado' ? 'Saldo realizado no último dia do mês.' : 'Se tudo sair como está lançado.'}</p>
        )}
      </Pop>
      <div className="final">
        {livre.aplicavel ? (
          <Pop className="kpi-celula" titulo="Livre para gastar" rotulo="Livre para gastar: detalhes"
            alvo={<>{label('Livre para gastar')}<MoneyVivo v={Math.max(0, livre.livre)} className="value" />
              {!nada && <span className="kpi-alerta"><Semaforo livre={livre.livre} porDia={livre.porDia} /></span>}</>}>
            <p className="pop-texto">
              {livre.livre > 0
                ? <>Cerca de <b><Vlr v={livre.porDia} /> por dia</b> até o fim do mês, sem o saldo ficar negativo.</>
                : livre.minimo && livre.livre < 0 ? <>Faltam <b><Vlr v={-livre.livre} /></b> no dia {dayOf(livre.minimo.data)} {comValores(paraQueFalta(livre))}.</> : nada ? 'Lance as entradas e as contas do mês para ver quanto sobra.' : 'Sem folga neste mês.'}
            </p>
            {livre.minimo && !nada && <p className="pop-nota">O saldo mais baixo do mês é no dia {dayOf(livre.minimo.data)}.</p>}
          </Pop>
        ) : (
          <Pop className="kpi-celula" titulo="Resultado do mês" rotulo="Resultado do mês: detalhes"
            alvo={<>{label('Resultado do mês')}<Money v={r.fim - r.inicio - r.ajustes} className="value" colorir sinal />
              {r.emAbertoNoMes.qtd > 0 && <span className="kpi-alerta neg">{plural(r.emAbertoNoMes.qtd, 'conta ficou', 'contas ficaram')} sem pagar</span>}</>}>
            <p className="pop-texto">Quanto o saldo subiu (ou caiu) do começo ao fim do mês.</p>
          </Pop>
        )}
      </div>
    </div>
  );
}

/** No celular, "atrasado" e "vence hoje" aparecem na linha da data (a descrição fica com mais espaço). */
function situacaoNaData(l: LancamentoView) {
  const ponto = <span className="ponto" aria-hidden="true">·</span>;
  if (l.status === 'cancelado') return <span className="so-celular">{ponto}cancelado neste mês</span>;
  if (l.status !== 'aberto') return null;
  const hoje = todayISO();
  if (l.vencimento < hoje) return <span className="so-celular neg">{ponto}atrasado</span>;
  if (l.vencimento === hoje) return <span className="so-celular aviso-txt">{ponto}vence hoje</span>;
  return null;
}

/** Os sinais do lançamento (parcela, conta fixa…): ao lado da descrição no computador; na linha da data no celular. */
function tagsDoItem(l: LancamentoView) {
  const hoje = todayISO();
  const tags = [];
  if (l.financiamento_id) tags.push(<span key="fi" className="tag-ic" title="Parcela de financiamento" aria-label="Parcela de financiamento"><Landmark size={14} /></span>);
  if (l.meta_id) tags.push(<span key="me" className="tag-ic" title="Dinheiro guardado para uma meta" aria-label="Meta"><PiggyBank size={14} /></span>);
  if (l.parcelas) tags.push(<span key="p" className="tag" title={`Parcela ${l.parcela} de ${l.parcelas}`}>{l.parcela}/{l.parcelas}</span>);
  else if (l.recorrencia_id) tags.push(<span key="f" className="tag-ic" title="Conta fixa: se repete todo mês" aria-label="Conta fixa"><Repeat size={14} /></span>);
  if (l.status === 'aberto' && l.vencimento < hoje) tags.push(<span key="a" className="tag atrasado sem-celular">atrasado</span>);
  if (l.status === 'aberto' && l.vencimento === hoje) tags.push(<span key="h" className="tag hoje sem-celular">vence hoje</span>);
  if (l.status === 'cancelado') tags.push(<span key="c" className="tag sem-celular">cancelado neste mês</span>);
  return tags.length ? <span className="tags">{tags}</span> : null;
}

async function perguntarEscopo(l: LancamentoView): Promise<Escopo | null> {
  if (!l.recorrencia_id) return 'este';
  return escolher<Escopo>({
    titulo: 'Aplicar a mudança onde?',
    mensagem: l.parcelas ? `"${l.descricao}" é uma parcela.` : `"${l.descricao}" se repete todo mês.`,
    opcoes: [
      { valor: 'este', rotulo: `Só em ${monthShort(l.competencia)}`, descricao: 'Os outros meses continuam como estão.' },
      { valor: 'proximos', rotulo: 'Neste e nos próximos meses', descricao: 'Os meses que já foram pagos não mudam.' },
    ],
  });
}

export function PayBox({ l }: { l: LancamentoView }) {
  const pago = l.status === 'pago';
  const [pulso, setPulso] = useState(false);
  return (
    <button
      className={`paybox ${pago ? 'on' : ''} ${pulso && pago ? 'pulso' : ''}`}
      onAnimationEnd={(e) => { if (e.target === e.currentTarget) setPulso(false); }}
      aria-label={pago ? 'Desmarcar como pago' : l.tipo === 'entrada' ? 'Marcar como recebido' : 'Marcar como pago'}
      title={pago ? `${l.tipo === 'entrada' ? 'Recebido' : 'Pago'} em ${fmtDate(l.data_pagamento)}. ${verboTocar(true)} para desmarcar.` : l.tipo === 'entrada' ? 'Marcar como recebido' : 'Marcar como pago'}
      onClick={() => {
        setPulso(!pago);
        const antes = pago ? null : antesDoPagamento();
        marcarPago(l.id, !pago);
        if (antes) avisarPagamento(antes, `${l.descricao}: ${l.tipo === 'entrada' ? 'recebido' : 'pago'}.`);
      }}
    >
      {pago && <Check size={14} strokeWidth={3} />}
    </button>
  );
}

/** Valor pago, só quando é diferente do previsto (o check já mostra que foi pago). */
function ValorPago({ l }: { l: LancamentoView }) {
  if (l.status !== 'pago' || l.valor_pago === l.valor_previsto || l.valor_pago === null) return null;
  return (
    <span className="pago-dif num" title={`${l.tipo === 'entrada' ? 'Recebido' : 'Pago'} em ${fmtDate(l.data_pagamento)}`}>
      {l.tipo === 'entrada' ? 'recebido' : 'pago'} <Vlr v={l.valor_pago} />
    </span>
  );
}

function CaixaTravada({ l }: { l: LancamentoView }) {
  if (l.status === 'aberto') return <PayBox l={l} />;
  return <span className={`paybox ${l.status === 'pago' ? 'on' : ''} travada`} title={l.status === 'pago' ? `Pago em ${fmtDate(l.data_pagamento)}` : 'Cancelado'}>{l.status === 'pago' && <Check size={14} strokeWidth={3} />}</span>;
}

function LinhaSomenteLeitura({ l, simples, abrir }: { l: LancamentoView; simples: boolean; abrir: (p: Partial<LancamentoDialogProps>) => void }) {
  const celular = useCelular();
  const atrasado = l.status === 'aberto' && l.vencimento < todayISO();
  return (
    <tr className={`${l.status === 'pago' ? 'pago' : ''} ${atrasado ? 'atrasado' : ''}`} style={l.status === 'cancelado' ? { opacity: 0.5 } : undefined} onClick={toqueNaLinha(() => abrir({ id: l.id }))}>
      <td className="w-check"><CaixaTravada l={l} /></td>
      <td className="w-dia"><span className="num dia">{fmtDayMonth(l.vencimento)}</span>{situacaoNaData(l)}{celular && simples && tagsDoItem(l)}</td>
      <td><div className="row" style={{ gap: '0.375rem' }}><span className="grow desc-text">{l.descricao}</span>{!celular && tagsDoItem(l)}</div></td>
      {!simples && <td className="w-cat-cel" style={{ width: '11rem' }}>{l.categoria_nome ? <span className="cat-txt ellipsis">{l.categoria_icone} {l.categoria_nome}</span> : null}{celular && tagsDoItem(l)}</td>}
      <td className="w-valor"><span className="num">{fmtBRL(l.valor_previsto)}</span><ValorPago l={l} /></td>
      <td className="w-acoes"><button className="icon-btn sm" onClick={() => abrir({ id: l.id })} aria-label="Ver detalhes" title="Ver detalhes"><MoreHorizontal size={18} /></button></td>
    </tr>
  );
}

function LinhaItem({ l, simples, abrir }: { l: LancamentoView; simples: boolean; abrir: (p: Partial<LancamentoDialogProps>) => void }) {
  const hoje = todayISO();
  const atrasado = l.status === 'aberto' && l.vencimento < hoje;
  const cancelado = l.status === 'cancelado';
  const celular = useCelular();
  const editar = async (ch: Parameters<typeof editarLancamento>[1]) => {
    const escopo = await perguntarEscopo(l);
    if (escopo) editarLancamento(l.id, ch, escopo);
  };
  return (
    <tr className={`${l.status === 'pago' ? 'pago' : ''} ${atrasado ? 'atrasado' : ''}`} style={cancelado ? { opacity: 0.5 } : undefined} onClick={toqueNaLinha(() => abrir({ id: l.id }))}>
      <td className="w-check">{!cancelado && <PayBox l={l} />}</td>
      <td className="w-dia">
        {celular ? (
          <><span className="num dia">{fmtDayMonth(l.vencimento)}</span>{situacaoNaData(l)}</>
        ) : (
          <EditDay
            value={dayOf(l.vencimento)}
            max={daysInMonth(l.vencimento.slice(0, 7))}
            render={<><span className="num dia">{fmtDayMonth(l.vencimento)}</span>{situacaoNaData(l)}</>}
            onSave={(d) => editar({ vencimento: dateInMonth(l.vencimento.slice(0, 7), d) })}
          />
        )}
        {celular && simples && tagsDoItem(l)}
      </td>
      <td>
        <div className="row" style={{ gap: '0.375rem' }}>
          <div className="grow">
            {/* No celular, tocar em qualquer parte da linha abre a janela com tudo dela; o valor continua editável ali mesmo. */}
            {celular
              ? <button className="cell-edit" onClick={() => abrir({ id: l.id })} title="Editar"><span className="desc-text">{l.descricao}</span></button>
              : <EditText value={l.descricao} ariaLabel="Descrição" onSave={(v) => editar({ descricao: v })} render={<span className="desc-text">{l.descricao}</span>} />}
          </div>
          {!celular && tagsDoItem(l)}
        </div>
      </td>
      {!simples && (
        <td className="w-cat-cel" style={{ width: '11rem' }}>
          {celular ? <span className="cat-txt ellipsis">{l.categoria_nome ? `${l.categoria_icone} ${l.categoria_nome}` : 'sem categoria'}</span> : (
            <button className="cell-edit" onClick={() => abrir({ id: l.id })} title="Mudar categoria">
              {l.categoria_nome ? <span className="cat-txt ellipsis">{l.categoria_icone} {l.categoria_nome}</span> : <span className="cat-txt faint">sem categoria</span>}
            </button>
          )}
          {celular && tagsDoItem(l)}
        </td>
      )}
      <td className="w-valor">
        <EditMoney value={l.valor_previsto} ariaLabel="Valor previsto" onSave={(v) => editar({ valor_previsto: v })} />
        <ValorPago l={l} />
      </td>
      <td className="w-acoes">
        <Menu
          trigger={(abrirMenu) => (
            <button className="icon-btn sm" onClick={abrirMenu} aria-label="Mais ações">
              <MoreHorizontal size={18} />
            </button>
          )}
          itens={[
            { label: celular ? 'Editar…' : 'Editar detalhes…', icon: celular && <Pencil size={16} />, onClick: () => abrir({ id: l.id }) },
            { label: 'Duplicar', icon: celular && <Copy size={16} />, onClick: () => { duplicarLancamento(l.id); toastDesfazer('Cópia criada.'); } },
            ...(cancelado ? [{ label: 'Reativar neste mês', icon: celular && <RotateCcw size={16} />, onClick: () => reativar(l.id) }] : []),
            { separador: true },
            {
              label: 'Excluir…',
              icon: celular && <Trash2 size={16} />,
              perigo: true,
              onClick: async () => {
                if (!l.recorrencia_id) {
                  excluirLancamento(l.id, 'este');
                  toastDesfazer('Excluído.');
                  return;
                }
                const r = await escolher<'este' | 'proximos' | 'tudo'>({
                  titulo: `Excluir "${l.descricao}"`,
                  opcoes: [
                    { valor: 'este', rotulo: `Só ${monthShort(l.competencia)}`, descricao: 'Os outros meses continuam.' },
                    { valor: 'proximos', rotulo: `De ${monthShort(l.competencia)} em diante`, descricao: 'Encerra a repetição a partir deste mês.' },
                    { valor: 'tudo', rotulo: 'Todos os meses', descricao: 'Remove a repetição (os meses já pagos ficam).', perigo: true },
                  ],
                });
                if (r) {
                  excluirLancamento(l.id, r);
                  toastDesfazer('Excluído.');
                }
              },
            },
          ]}
        />
      </td>
    </tr>
  );
}

function AdicionarRapido({ secao, ym, onMais }: { secao: Secao; ym: string; onMais: () => void }) {
  const [aberto, setAberto] = useState(false);
  const [desc, setDesc] = useState('');
  const [valor, setValor] = useState<number | null>(null);
  const [dia, setDia] = useState(String(ym === currentYm() ? dayOf(todayISO()) : 10));
  const [fixo, setFixo] = useState(false);
  const [chave, setChave] = useState(0);
  const adicionar = () => {
    if (!desc.trim() || !valor) {
      toast('Preencha a descrição e o valor.', 'erro');
      return;
    }
    criarLancamento({
      descricao: desc, secao_id: secao.id, categoria_id: null, conta_id: null, valor: Math.abs(valor),
      vencimento: dateInMonth(ym, Number(dia) || 1), repetir: fixo ? 'mensal' : 'nao',
    });
    toast(fixo ? `${desc} vai aparecer em todos os meses.` : `${desc} adicionado.`);
    setDesc('');
    setValor(null);
    setFixo(false);
    setChave((c) => c + 1);
  };
  if (!aberto) {
    return (
      <button className="add-link" onClick={() => setAberto(true)}>
        <Plus size={16} /> Adicionar em {secao.nome}
      </button>
    );
  }
  return (
    <div className="add-row" key={chave}>
      <input
        className="input grow"
        style={{ minWidth: '12rem' }}
        autoFocus
        placeholder={secao.tipo === 'entrada' ? 'Descrição (ex.: Salário)' : 'Descrição (ex.: Luz)'}
        aria-label="Descrição"
        value={desc}
        onChange={(e) => setDesc(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') adicionar();
          if (e.key === 'Escape') setAberto(false);
        }}
      />
      <div style={{ width: '9rem' }}>
        <MoneyInput value={valor} onChange={setValor} onEnter={adicionar} ariaLabel="Valor" placeholder="Valor" />
      </div>
      <label className="row small muted">
        dia
        <input
          className="input num"
          style={{ width: '3.6rem' }}
          inputMode="numeric"
          aria-label="Dia do vencimento"
          value={dia}
          onChange={(e) => setDia(e.target.value.replace(/\D/g, '').slice(0, 2))}
          onKeyDown={(e) => e.key === 'Enter' && adicionar()}
        />
      </label>
      <label className="check small" title="Repetir todo mês">
        <input type="checkbox" checked={fixo} onChange={(e) => setFixo(e.target.checked)} />
        todo mês
      </label>
      <button className="btn primary sm" onClick={adicionar}>Adicionar</button>
      <button className="btn ghost sm" onClick={onMais}>Mais opções…</button>
      <button className="btn ghost sm" onClick={() => setAberto(false)}>Fechar</button>
    </div>
  );
}

/** A fatura do cartão no mês: o valor vem das compras; dá para abrir e ver cada uma. */
function LinhaFatura({ l, simples, ro }: { l: LancamentoView; simples: boolean; ro?: boolean }) {
  const [aberto, setAberto] = useState(false);
  const celular = useCelular();
  const hoje = todayISO();
  const atrasado = l.status === 'aberto' && l.vencimento < hoje;
  const itens = aberto ? itensDaFatura(l.cartao_id!, l.competencia) : [];
  const qtd = Number(store.value('SELECT count(*) FROM itens_fatura WHERE cartao_id = ? AND competencia = ?', [l.cartao_id, l.competencia]));
  const abrirCartao = () => irPara('cartoes', { cartaoId: l.cartao_id!, fatura: l.competencia });
  return (
    <>
      <tr className={`${l.status === 'pago' ? 'pago' : ''} ${atrasado ? 'atrasado' : ''} linha-fatura`} onClick={toqueNaLinha(() => setAberto((v) => !v))}>
        <td className="w-check">{ro ? <CaixaTravada l={l} /> : <PayBox l={l} />}</td>
        <td className="w-dia"><span className="num dia">{fmtDayMonth(l.vencimento)}</span>{situacaoNaData(l)}{celular && <><span className="ponto" aria-hidden="true">·</span>{plural(qtd, 'compra', 'compras')}</>}</td>
        <td>
          <div className="row" style={{ gap: '0.375rem' }}>
            <button className="cell-edit grow" style={{ textAlign: 'left' }} onClick={() => setAberto((v) => !v)} aria-expanded={aberto} title="Ver as compras desta fatura">
              {!celular && <CreditCard size={14} style={{ verticalAlign: '-2px', marginRight: 4 }} />}
              <span className="desc-text">{celular ? l.descricao.replace(/^Fatura /, '') : l.descricao}</span>
              <span className="tiny muted sem-celular"> · {plural(qtd, 'compra', 'compras')}</span>
              {aberto ? <ChevronUp size={14} style={{ verticalAlign: '-2px' }} /> : <ChevronDown size={14} style={{ verticalAlign: '-2px' }} />}
            </button>
            {tagsDoItem(l)}
          </div>
        </td>
        {!simples && <td style={{ width: '11rem' }} />}
        <td className="w-valor"><span className="num" title="Soma das compras da fatura">{fmtBRL(l.valor_previsto)}</span><ValorPago l={l} /></td>
        <td className="w-acoes">
          <Menu
            trigger={(abrirMenu) => <button className="icon-btn sm" onClick={abrirMenu} aria-label="Mais ações"><MoreHorizontal size={18} /></button>}
            itens={[
              { label: aberto ? 'Esconder as compras' : 'Ver as compras aqui', icon: celular && (aberto ? <ChevronUp size={16} /> : <ChevronDown size={16} />), onClick: () => setAberto((v) => !v) },
              { label: 'Abrir no cartão', icon: celular && <CreditCard size={16} />, onClick: abrirCartao },
            ]}
          />
        </td>
      </tr>
      {aberto && itens.map((i) => (
        <tr key={`${i.compra_id}-${i.competencia}`} className="sub-item">
          <td />
          <td className="w-dia num dia tiny muted">{fmtDayMonth(i.data)}</td>
          <td className="small">
            {i.descricao} {i.parcelas ? <span className="tag">{i.parcela}/{i.parcelas}</span> : i.mensal ? <span className="tag">mensal</span> : null}
          </td>
          {!simples && <td className="small">{i.categoria_nome ? <span className="cat-txt ellipsis">{i.categoria_icone} {i.categoria_nome}</span> : null}</td>}
          <td className="w-valor small num">{fmtBRL(i.valor)}</td>
          <td />
        </tr>
      ))}
    </>
  );
}

function SecaoCard({ secao, ym, simples, abrir, ro }: { secao: Secao; ym: string; simples: boolean; abrir: (p: Partial<LancamentoDialogProps>) => void; ro: boolean }) {
  const [verCancelados, setVerCancelados] = useState(false);
  const [compra, setCompra] = useState(false);
  const celular = useCelular();
  const itens = lancView('l.competencia = ? AND l.secao_id = ?', [ym, secao.id], 'l.vencimento, l.id');
  const visiveis = itens.filter((l) => verCancelados || l.status !== 'cancelado');
  const ativos = itens.filter((l) => l.status !== 'cancelado');
  const cancelados = itens.length - ativos.length;
  const previsto = ativos.reduce((s, l) => s + l.valor_previsto, 0);
  const pago = ativos.reduce((s, l) => s + (l.status === 'pago' ? l.valor_pago ?? 0 : 0), 0);
  const falta = ativos.filter((l) => l.status === 'aberto').reduce((s, l) => s + l.valor_previsto, 0);
  const ehEntrada = secao.tipo === 'entrada';
  if (secao.sistema && !itens.length) return null;
  return (
    <section className="card secao" style={{ ['--cor' as string]: secao.cor }} aria-label={secao.nome}>
      <div className="secao-head">
        <h3>{secao.nome}</h3>
        <span className="spacer" />
        {ativos.length > 0 && (
          <Pop
            como="span"
            className="secao-resumo"
            titulo={secao.nome}
            rotulo={`${secao.nome}: ver totais`}
            alvo={
              falta > 0 ? (
                <><span className="muted">{ehEntrada ? 'falta receber' : 'falta pagar'}</span> <b className={`num ${ehEntrada ? '' : 'neg'}`}>{fmtBRL(falta)}</b></>
              ) : (
                <span className="secao-ok"><Check size={15} strokeWidth={2.6} />{ehEntrada ? 'tudo recebido' : 'tudo pago'} <b className="num">{fmtBRL(pago)}</b></span>
              )
            }
          >
            <PopLinhas linhas={[
              { r: 'Previsto no mês', v: fmtBRL(previsto) },
              { r: ehEntrada ? 'Já recebido' : 'Já pago', v: fmtBRL(pago) },
              { r: ehEntrada ? 'Falta receber' : 'Falta pagar', v: fmtBRL(falta), forte: true },
            ]} />
          </Pop>
        )}
      </div>
      {visiveis.length ? (
        <table className={`grade mes-grade ${simples ? 'sem-cat' : ''}`}>
          <thead className="cab-oculto">
            <tr>
              <th className="w-check">{ehEntrada ? 'Recebido' : 'Pago'}</th>
              <th className="w-dia">Dia</th>
              <th>Descrição</th>
              {!simples && <th className="w-cat">Categoria</th>}
              <th className="w-valor right">Valor</th>
              <th className="w-acoes"><span className="sr-only">Ações</span></th>
            </tr>
          </thead>
          <tbody>
            {visiveis.map((l) => (l.cartao_id ? <LinhaFatura key={l.id} l={l} simples={simples} ro={ro} />
              : ro ? <LinhaSomenteLeitura key={l.id} l={l} simples={simples} abrir={abrir} /> : <LinhaItem key={l.id} l={l} simples={simples} abrir={abrir} />))}
          </tbody>
        </table>
      ) : (
        <p className="small muted" style={{ padding: '0.75rem 1rem' }}>Nada lançado em {secao.nome.toLowerCase()} neste mês.</p>
      )}
      {cancelados > 0 && (
        <button className="btn ghost sm" style={{ margin: '0.25rem 0.75rem' }} onClick={() => setVerCancelados((v) => !v)}>
          {verCancelados ? 'Esconder' : 'Mostrar'} {plural(cancelados, 'removido deste mês', 'removidos deste mês')}
        </button>
      )}
      {ro ? null : secao.sistema === 'cartoes' ? (
        <div className="row wrap secao-pe" style={{ padding: '0.5rem 0.75rem', gap: '0.5rem', borderTop: '1px dashed var(--border)' }}>
          <button className="btn ghost sm" onClick={() => setCompra(true)}><Plus size={15} />{celular ? 'Nova compra' : 'Nova compra no cartão'}</button>
          <button className="btn ghost sm" onClick={() => irPara('cartoes')}><CreditCard size={15} />{celular ? 'Ver as faturas' : 'Ver cartões e faturas'}</button>
        </div>
      ) : secao.sistema === 'financiamentos' ? (
        <div className="row wrap secao-pe" style={{ padding: '0.5rem 0.75rem', borderTop: '1px dashed var(--border)' }}>
          <button className="btn ghost sm" onClick={() => irPara('financiamentos')}><Landmark size={15} />Ver financiamentos</button>
        </div>
      ) : secao.sistema === 'metas' ? (
        <div className="row wrap secao-pe" style={{ padding: '0.5rem 0.75rem', borderTop: '1px dashed var(--border)' }}>
          <button className="btn ghost sm" onClick={() => irPara('metas')}><PiggyBank size={15} />Ver metas</button>
        </div>
      ) : (
        <AdicionarRapido secao={secao} ym={ym} onMais={() => abrir({ secaoId: secao.id, ym })} />
      )}
      {compra && <CompraDialog onClose={() => setCompra(false)} />}
    </section>
  );
}

function AtrasadasAnteriores({ ym }: { ym: string }) {
  const itens = lancView("l.status = 'aberto' AND l.competencia < ? AND l.vencimento < ?", [ym, todayISO()], 'l.vencimento');
  if (!itens.length) return null;
  return (
    <div className="card">
      <div className="card-head">
        <AlertTriangle size={18} className="neg" />
        <h3 className="grow">Em atraso de meses anteriores</h3>
        <span className="small muted">Marque o que já foi pago. O que estiver em aberto entra na previsão deste mês.</span>
      </div>
      <table className="grade atraso-grade">
        <tbody>
          {itens.map((l) => (
            <tr key={l.id} className="atrasado">
              <td className="w-check"><PayBox l={l} /></td>
              <td className="w-dia num dia">{fmtDayMonth(l.vencimento)}</td>
              <td>{l.descricao} <span className="tag">{monthShort(l.competencia)}</span></td>
              <td className="small muted">{l.secao_nome}</td>
              <td className="w-valor valor"><Money v={l.tipo === 'entrada' ? l.valor_previsto : -l.valor_previsto} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Anotações do mês: uma memória do que aconteceu (aparecem no relatório do ano). */
function NotaDoMes({ ym, fechado }: { ym: string; fechado: boolean }) {
  const salvo = nota(ym);
  const celular = useCelular();
  const [texto, setTexto] = useState(salvo);
  const [aberto, setAberto] = useState(!!salvo);
  useEffect(() => {
    setTexto(nota(ym));
    setAberto(!!nota(ym));
  }, [ym]);
  if (fechado && !salvo) return null;
  return (
    <div className="card nota-mes">
      <div className="card-head">
        <NotebookPen size={17} />
        <h3 className="grow">{celular ? 'Anotações do mês' : `Anotações de ${monthLabel(ym).toLowerCase()}`}</h3>
        {!aberto && !fechado && <button className="btn ghost sm" onClick={() => setAberto(true)}>Escrever</button>}
      </div>
      {fechado ? (
        <p style={{ padding: '0.75rem 1rem', margin: 0, whiteSpace: 'pre-wrap' }}>{salvo}</p>
      ) : aberto ? (
        <div style={{ padding: '0.75rem 1rem' }}>
          <textarea className="input" rows={3} value={texto} onChange={(e) => setTexto(e.target.value)} onBlur={() => salvarNota(ym, texto)}
            placeholder="O que marcou este mês? Ex.: mês do dentista, recebi o 13º, troquei de plano de celular. Aparece no relatório do ano." aria-label="Anotações do mês" />
          <span className="tiny muted">Salva sozinho quando você sai do campo.</span>
        </div>
      ) : (
        <p className="small muted" style={{ padding: '0.75rem 1rem', margin: 0 }}>Guarde aqui o que aconteceu de diferente no mês. Vira parte das memórias do ano.</p>
      )}
    </div>
  );
}

export function MesScreen(props: { ym: string; setYm: (ym: string) => void; irExtrato: () => void }) {
  useStore();
  const celular = useCelular();
  const { ym } = props;
  useEffect(() => {
    garantirMes(ym);
    garantirFaturas(ym);
  }, [ym]);
  const [dialogo, setDialogo] = useState<Partial<LancamentoDialogProps> | null>(null);
  const simples = store.meta('modo') === 'simples';
  const fechado = mesFechado(ym);
  const r = resumoMes(ym);
  const lista = secoes();
  const vazio = Number(store.value('SELECT count(*) FROM lancamentos')) === 0;
  // Lista ou calendário (fica lembrado neste navegador).
  const [vista, setVista] = useState<'lista' | 'calendario'>(() => {
    try {
      return localStorage.getItem('tena:vista-mes') === 'calendario' ? 'calendario' : 'lista';
    } catch {
      return 'lista';
    }
  });
  const trocarVista = (v: 'lista' | 'calendario') => {
    setVista(v);
    try {
      localStorage.setItem('tena:vista-mes', v);
    } catch {
      /* sem armazenamento: vale só nesta sessão */
    }
  };
  useEffect(() => {
    const ouvir = (e: Event) => trocarVista((e as CustomEvent<'lista' | 'calendario'>).detail);
    window.addEventListener('tena:vista-mes', ouvir);
    return () => window.removeEventListener('tena:vista-mes', ouvir);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // Ao trocar de mês, as contas deslizam na direção da troca.
  const anterior = useRef(ym);
  const direcao = ym > anterior.current ? 'avanca' : ym < anterior.current ? 'volta' : '';
  useEffect(() => {
    anterior.current = ym;
  }, [ym]);
  return (
    <div className="content">
      <div className={`page-head ${direcao}`}>
        <MesNav ym={ym} setYm={props.setYm} />
        <span className="spacer" />
        <Seg
          value={vista}
          onChange={trocarVista}
          options={[
            { value: 'lista', label: <><List size={15} /><span className="seg-txt">Lista</span></> },
            { value: 'calendario', label: <><CalendarDays size={15} /><span className="seg-txt">Calendário</span></> },
          ]}
        />
        <button className="btn" onClick={props.irExtrato}>
          <Receipt size={16} /> {celular ? 'Extrato' : 'Extrato do mês'}
        </button>
      </div>
      {fechado && (
        <div className="alerta info small">
          <Lock size={16} />
          <span className="grow">{ym.slice(0, 4)} está encerrado: este mês é só para consulta. Contas que ficaram em aberto ainda podem ser marcadas como pagas (com a data de hoje).</span>
          <button className="btn sm" onClick={() => irPara('memorias')}><BookHeart size={14} />Ver memórias</button>
        </div>
      )}
      {store.meta('data_inicio') && ym < store.meta('data_inicio').slice(0, 7) && (
        <div className="alerta info small">
          <CalendarDays size={16} />
          <span>Esta planilha começa em {monthLabel(store.meta('data_inicio').slice(0, 7)).toLowerCase()}. Antes disso não há saldo calculado.</span>
        </div>
      )}
      <SituacaoMes r={r} ym={ym} />
      {vazio && (
        <div className="alerta info">
          <Lightbulb size={18} />
          <div className="col" style={{ gap: '0.25rem' }}>
            <b>Comece pelas contas que se repetem.</b>
            <span className="small">
              Em cada seção, {verboTocar()} em <b>Adicionar</b>, escreva a descrição, o valor e o dia. Marque <b>todo mês</b> para contas fixas (aluguel,
              luz, salário): elas passam a aparecer sozinhas em todos os meses. Quando pagar, toque no círculo ao lado da conta.
            </span>
          </div>
        </div>
      )}
      <div key={`${ym}-${vista}`} className={`mes-corpo ${direcao}`}>
        {ym === currentYm() && <AtrasadasAnteriores ym={ym} />}
        {vista === 'calendario' ? (
          <CalendarioMes ym={ym} travado={fechado} abrir={(p) => setDialogo({ ym, ...p })} />
        ) : (
          lista.map((s) => <SecaoCard key={s.id} secao={s} ym={ym} simples={simples} abrir={(p) => setDialogo(p)} ro={fechado} />)
        )}
        <NotaDoMes ym={ym} fechado={fechado} />
      </div>
      {!lista.length && <div className="alerta">Nenhuma seção ativa. Crie uma em Configurações › Seções do mês.</div>}
      {dialogo && <LancamentoDialog {...dialogo} ym={dialogo.ym ?? ym} onClose={() => setDialogo(null)} />}
    </div>
  );
}
