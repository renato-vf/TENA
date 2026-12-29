// Aba Cartões: cada cartão com a fatura do mês aberta em compras e parcelas,
// limite, próximas faturas, parcelamentos em andamento e assinaturas.
import { useEffect, useMemo, useState } from 'react';
import { CalendarX, ChevronLeft, ChevronRight, CreditCard, Lock, Pencil, Plus, Repeat, Scale, Trash2, Wallet } from 'lucide-react';
import { store, useStore } from '../db/store';
import { contas, mesFechado } from '../db/ops';
import {
  MAX_PARCELAS_CARTAO, assinaturas, cartoes, criarCompra, editarCompra, encerrarAssinatura, excluirCartao, excluirCompra, fatura, faturaAtual,
  faturaDaCompra, fechamentoDaFatura, getCompra, limiteUsado, pagarFatura, parcelamentosEmAndamento, proximasFaturas, salvarCartao,
  vencimentoDaFatura, type StatusFatura,
} from '../db/cartoes';
import type { Cartao, Categoria } from '../db/types';
import { ColorPicker, Field, Modal, Money, MoneyInput, Progress, Seg, Vazio } from '../ui/kit';
import { ehToque } from '../ui/teclado';
import { GraficoBarrasMes } from '../ui/charts';
import { confirmar, toast } from '../ui/servicos';
import { antesDoPagamento, avisarPagamento } from '../ui/pagamento';
import { addMonths, currentYm, dateInMonth, diffDays, fmtBRL, fmtDate, fmtDayMonth, monthLabel, monthShort, todayISO } from '../lib/format';
import { PossoComprarDialog } from './PossoComprar';
import { Info } from '../ui/pop';
import { useDaTela } from '../ui/voltar';
import { dicaDesfazer, useCelular } from '../ui/celular';
import { toastDesfazer } from '../ui/desfazer';
import { Vlr } from '../ui/privado';

const ROTULO_STATUS: Record<StatusFatura, { texto: string; cls: string }> = {
  paga: { texto: 'Paga', cls: 'pago' },
  aberta: { texto: 'Aberta (recebendo compras)', cls: '' },
  fechada: { texto: 'Fechada — aguardando pagamento', cls: 'hoje' },
  atrasada: { texto: 'Vencida', cls: 'atrasado' },
  futura: { texto: 'Próxima', cls: '' },
  vazia: { texto: 'Sem compras', cls: '' },
};

// ---------- cartão (cadastro) ----------

function CartaoDialog(props: { cartao?: Cartao; onClose: (id?: number) => void }) {
  const c = props.cartao;
  const listaContas = contas();
  const [nome, setNome] = useState(c?.nome ?? '');
  const [cor, setCor] = useState(c?.cor ?? '#7c3aed');
  const [limite, setLimite] = useState<number | null>(c?.limite ?? null);
  const [fechamento, setFechamento] = useState(c?.fechamento ?? 3);
  const [vencimento, setVencimento] = useState(c?.vencimento ?? 10);
  const [contaId, setContaId] = useState<number | null>(c?.conta_id ?? listaContas[0]?.id ?? null);
  const [erro, setErro] = useState('');
  const salvar = () => {
    if (!nome.trim()) return setErro('Dê um nome ao cartão (ex.: Nubank, Itaú Visa).');
    if (fechamento === vencimento) return setErro('O dia do fechamento e o do vencimento precisam ser diferentes.');
    const id = salvarCartao({ id: c?.id, nome, cor, limite, fechamento, vencimento, conta_id: contaId });
    toast(c ? 'Cartão atualizado.' : 'Cartão criado. Agora lance as compras.');
    props.onClose(id);
  };
  const dias = Array.from({ length: 31 }, (_, i) => i + 1);
  const exemplo = { fechamento, vencimento };
  const hoje = todayISO();
  return (
    <Modal
      titulo={c ? `Editar ${c.nome}` : 'Novo cartão de crédito'}
      onClose={() => props.onClose()}
      rodape={
        <>
          {c && (
            <button
              className="btn ghost"
              onClick={async () => {
                const ok = await confirmar({
                  titulo: `Excluir o cartão ${c.nome}?`,
                  mensagem: `As compras e as faturas em aberto saem da planilha. As faturas já pagas ficam como histórico. ${dicaDesfazer()}`,
                  confirmar: 'Excluir cartão',
                  perigo: true,
                });
                if (!ok) return;
                excluirCartao(c.id);
                toastDesfazer('Cartão excluído.');
                props.onClose();
              }}
            >
              <Trash2 size={16} />Excluir
            </button>
          )}
          <span className="spacer" />
          <button className="btn" onClick={() => props.onClose()}>Cancelar</button>
          <button className="btn primary" onClick={salvar}>{c ? 'Salvar' : 'Criar cartão'}</button>
        </>
      }
    >
      <div className="form-grid">
        <Field label="Nome do cartão" className="full" htmlFor="cc-nome">
          <input id="cc-nome" className="input" autoFocus value={nome} placeholder="Ex.: Nubank, Itaú Visa, Carrefour" onChange={(e) => { setNome(e.target.value); setErro(''); }} />
        </Field>
        <Field label="Dia em que a fatura fecha" htmlFor="cc-fech" hint="Compras a partir deste dia vão para a fatura seguinte.">
          <select id="cc-fech" className="input" value={fechamento} onChange={(e) => setFechamento(Number(e.target.value))}>
            {dias.map((d) => <option key={d} value={d}>Dia {d}</option>)}
          </select>
        </Field>
        <Field label="Dia do vencimento" htmlFor="cc-venc">
          <select id="cc-venc" className="input" value={vencimento} onChange={(e) => setVencimento(Number(e.target.value))}>
            {dias.map((d) => <option key={d} value={d}>Dia {d}</option>)}
          </select>
        </Field>
        <Field label="Limite" htmlFor="cc-lim" hint="Opcional. Mostra quanto ainda pode usar.">
          <MoneyInput id="cc-lim" value={limite} onChange={setLimite} placeholder="Opcional" />
        </Field>
        {listaContas.length > 1 ? (
          <Field label="A fatura sai de qual conta?" htmlFor="cc-conta">
            <select id="cc-conta" className="input" value={contaId ?? ''} onChange={(e) => setContaId(Number(e.target.value))}>
              {listaContas.map((x) => <option key={x.id} value={x.id}>{x.nome}</option>)}
            </select>
          </Field>
        ) : <div />}
        <div className="full col">
          <span className="field-label">Cor</span>
          <ColorPicker value={cor} onChange={setCor} />
        </div>
        {fechamento !== vencimento && (
          <div className="full alerta info small">
            <CreditCard size={16} />
            <span>
              Uma compra feita hoje ({fmtDayMonth(hoje)}) cai na fatura que vence em <b>{fmtDate(vencimentoDaFatura(exemplo, faturaDaCompra(exemplo, hoje)))}</b>.
              O melhor dia para comprar é o <b>dia {fechamento}</b>: a compra só é paga {(() => {
                const d = dateInMonth(currentYm(), fechamento);
                return diffDays(d, vencimentoDaFatura(exemplo, faturaDaCompra(exemplo, d)));
              })()} dias depois.
            </span>
          </div>
        )}
      </div>
      {erro && <div className="alerta erro small">{erro}</div>}
    </Modal>
  );
}

// ---------- compra ----------

type TipoCompra = 'avista' | 'parcelada' | 'assinatura';

export function CompraDialog(props: { id?: number; cartaoId?: number; inicial?: { descricao?: string; valor?: number | null; categoriaId?: number | null; data?: string }; onClose: () => void }) {
  useStore();
  const celular = useCelular();
  const existente = props.id ? getCompra(props.id) : undefined;
  const lista = cartoes();
  const categorias = store.all<Categoria>("SELECT * FROM categorias WHERE ativa = 1 AND tipo = 'saida' ORDER BY ordem, nome");
  const [cartaoId, setCartaoId] = useState<number>(existente?.cartao_id ?? props.cartaoId ?? lista[0]?.id ?? 0);
  const [descricao, setDescricao] = useState(existente?.descricao ?? props.inicial?.descricao ?? '');
  const [valor, setValor] = useState<number | null>(existente?.valor ?? props.inicial?.valor ?? null);
  const [tipo, setTipo] = useState<TipoCompra>(existente ? (existente.mensal ? 'assinatura' : existente.parcelas > 1 ? 'parcelada' : 'avista') : 'avista');
  const [parcelas, setParcelas] = useState(existente && existente.parcelas > 1 ? existente.parcelas : 3);
  const [data, setData] = useState(existente?.data ?? props.inicial?.data ?? todayISO());
  const [categoriaId, setCategoriaId] = useState<number | null>(existente?.categoria_id ?? props.inicial?.categoriaId ?? null);
  const [primeira, setPrimeira] = useState<string>(existente?.primeira_fatura ?? '');
  const [observacao, setObservacao] = useState(existente?.observacao ?? '');
  const [erro, setErro] = useState('');
  const cartao = lista.find((c) => c.id === cartaoId) ?? cartoes(true).find((c) => c.id === cartaoId);
  const calculada = cartao ? faturaDaCompra(cartao, data) : '';
  const primeiraEfetiva = primeira || calculada;
  const n = tipo === 'parcelada' ? parcelas : 1;

  if (!lista.length && !existente) {
    return (
      <Modal titulo="Nova compra no cartão" onClose={props.onClose} rodape={<button className="btn" onClick={props.onClose}>Fechar</button>}>
        <p>Cadastre um cartão primeiro na aba <b>Cartões</b>.</p>
      </Modal>
    );
  }

  const salvar = () => {
    if (!descricao.trim()) return setErro('Escreva o que foi comprado.');
    if (valor === null || valor <= 0) return setErro('Informe o valor.');
    if (!cartao) return setErro('Escolha o cartão.');
    const dados = {
      cartao_id: cartaoId, descricao, categoria_id: categoriaId, data, valor, parcelas: n, mensal: tipo === 'assinatura',
      primeira_fatura: primeira && primeira !== calculada ? primeira : null, fim: existente?.fim ?? null, observacao,
    };
    if (existente) editarCompra(existente.id, dados);
    else criarCompra(dados);
    toast(existente ? 'Compra atualizada.' : tipo === 'parcelada' ? `Compra em ${n}x lançada nas faturas.` : tipo === 'assinatura' ? 'Assinatura lançada em todas as faturas.' : 'Compra lançada na fatura.');
    props.onClose();
  };

  return (
    <Modal
      titulo={existente ? 'Editar compra' : 'Nova compra no cartão'}
      onClose={props.onClose}
      largo
      rodape={
        <>
          {existente && (
            <button
              className="btn ghost"
              onClick={async () => {
                const ok = await confirmar({ titulo: 'Excluir compra?', mensagem: `"${existente.descricao}" sai de todas as faturas. ${dicaDesfazer()}`, confirmar: 'Excluir', perigo: true });
                if (!ok) return;
                excluirCompra(existente.id);
                toastDesfazer('Compra excluída.');
                props.onClose();
              }}
            >
              <Trash2 size={16} />Excluir
            </button>
          )}
          <span className="spacer" />
          <button className="btn" onClick={props.onClose}>Cancelar</button>
          <button className="btn primary" onClick={salvar}>{existente ? 'Salvar' : 'Lançar compra'}</button>
        </>
      }
    >
      <div className="form-grid">
        <Field label="O que comprou" className="full" htmlFor="co-desc">
          <input id="co-desc" className="input" autoFocus={!existente} value={descricao} placeholder="Ex.: Geladeira, Mercado, Streaming"
            onChange={(e) => { setDescricao(e.target.value); setErro(''); }}
            onKeyDown={(e) => { if (e.key === 'Enter' && !ehToque()) { e.preventDefault(); salvar(); } }} />
        </Field>
        <div className="full col">
          <span className="field-label">Como foi a compra</span>
          <Seg<TipoCompra> value={tipo} onChange={setTipo} options={[
            { value: 'avista', label: 'À vista (1x)' },
            { value: 'parcelada', label: 'Parcelada' },
            { value: 'assinatura', label: celular ? 'Todo mês' : 'Todo mês (assinatura)' },
          ]} />
        </div>
        <Field label={tipo === 'assinatura' ? 'Valor por mês' : 'Valor total da compra'} htmlFor="co-valor"
          hint={tipo === 'parcelada' && valor ? `${n}x de ${fmtBRL(Math.floor(valor / n))}` : undefined}>
          <MoneyInput id="co-valor" value={valor} onChange={(v) => { setValor(v); setErro(''); }} onEnter={salvar} />
        </Field>
        {tipo === 'parcelada' ? (
          <Field label="Número de parcelas" htmlFor="co-parc">
            <select id="co-parc" className="input" value={parcelas} onChange={(e) => setParcelas(Number(e.target.value))}>
              {Array.from({ length: MAX_PARCELAS_CARTAO - 1 }, (_, i) => i + 2).map((k) => <option key={k} value={k}>{k}x</option>)}
            </select>
          </Field>
        ) : <div />}
        <Field label="Data da compra" htmlFor="co-data" hint={tipo === 'parcelada' ? 'Comprou há meses? Use a data original: as parcelas já passadas ficam como pagas.' : undefined}>
          <input id="co-data" type="date" className="input" value={data} onChange={(e) => { setData(e.target.value); setPrimeira(''); }} />
        </Field>
        <Field label="Cartão" htmlFor="co-cartao">
          <select id="co-cartao" className="input" value={cartaoId} onChange={(e) => { setCartaoId(Number(e.target.value)); setPrimeira(''); }}>
            {lista.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
          </select>
        </Field>
        <Field label="Categoria" htmlFor="co-cat" hint="A fatura é dividida pelas categorias nos gráficos.">
          <select id="co-cat" className="input" value={categoriaId ?? ''} onChange={(e) => setCategoriaId(e.target.value ? Number(e.target.value) : null)}>
            <option value="">Sem categoria</option>
            {categorias.map((c) => <option key={c.id} value={c.id}>{c.icone ? `${c.icone} ` : ''}{c.nome}</option>)}
          </select>
        </Field>
        <Field label={tipo === 'assinatura' ? 'Primeira cobrança na fatura de' : n > 1 ? '1ª parcela na fatura de' : 'Cai na fatura de'} htmlFor="co-prim"
          hint={primeira && primeira !== calculada ? `Pela data seria ${monthShort(calculada)}.` : cartao ? `Vence em ${fmtDate(vencimentoDaFatura(cartao, primeiraEfetiva))}.` : undefined}>
          <input id="co-prim" type="month" className="input" value={primeiraEfetiva} onChange={(e) => setPrimeira(e.target.value)} />
        </Field>
        {n > 1 && valor ? (
          <div className="full small muted">
            Parcelas de {monthShort(primeiraEfetiva)} a {monthShort(addMonths(primeiraEfetiva, n - 1))}. Elas aparecem sozinhas nas faturas, no mês, no extrato e no ano.
          </div>
        ) : null}
        <Field label="Observação" className="full" htmlFor="co-obs">
          <input id="co-obs" className="input" value={observacao} placeholder="Opcional" onChange={(e) => setObservacao(e.target.value)} />
        </Field>
      </div>
      {erro && <div className="alerta erro small">{erro}</div>}
    </Modal>
  );
}

// ---------- pagar fatura ----------

function PagarFaturaDialog(props: { cartao: Cartao; ym: string; total: number; onClose: () => void }) {
  const hoje = todayISO();
  const venc = vencimentoDaFatura(props.cartao, props.ym);
  const [valor, setValor] = useState<number | null>(props.total);
  const [data, setData] = useState(venc < hoje ? venc : hoje);
  return (
    <Modal
      titulo={`Pagar a fatura de ${monthShort(props.ym)} — ${props.cartao.nome}`}
      onClose={props.onClose}
      rodape={
        <>
          <span className="spacer" />
          <button className="btn" onClick={props.onClose}>Cancelar</button>
          <button className="btn primary" onClick={() => {
            if (valor === null || valor <= 0) return;
            const antes = antesDoPagamento();
            pagarFatura(props.cartao.id, props.ym, true, valor, data);
            avisarPagamento(antes, 'Fatura paga.');
            props.onClose();
          }}>Marcar como paga</button>
        </>
      }
    >
      <div className="form-grid">
        <Field label="Valor pago" htmlFor="pf-valor" hint={valor !== null && valor < props.total ? `Faltam ${fmtBRL(props.total - valor)}: o que não for pago entra com juros na próxima fatura.` : undefined}>
          <MoneyInput id="pf-valor" value={valor} onChange={setValor} autoFocus />
        </Field>
        <Field label="Data do pagamento" htmlFor="pf-data">
          <input id="pf-data" type="date" className="input" max={hoje} value={data} onChange={(e) => setData(e.target.value)} />
        </Field>
      </div>
    </Modal>
  );
}

// ---------- adicionar rápido ----------

function AdicionarCompra({ cartao }: { cartao: Cartao }) {
  const [desc, setDesc] = useState('');
  const [valor, setValor] = useState<number | null>(null);
  const [parc, setParc] = useState('1');
  const [data, setData] = useState(todayISO());
  const prim = faturaDaCompra(cartao, data);
  const adicionar = () => {
    if (!desc.trim() || !valor) return toast('Escreva a descrição e o valor.', 'erro');
    const mensal = parc === 'mensal';
    const n = mensal ? 1 : Number(parc);
    criarCompra({ cartao_id: cartao.id, descricao: desc, categoria_id: null, data, valor, parcelas: n, mensal });
    toastDesfazer(n > 1 ? `${desc}: ${n}x de ${fmtBRL(Math.floor(valor / n))}.` : `${desc} lançada.`);
    setDesc('');
    setValor(null);
    setParc('1');
    (document.getElementById(`add-compra-${cartao.id}`) as HTMLInputElement | null)?.focus();
  };
  return (
    <div className="add-row add-compra">
      <input id={`add-compra-${cartao.id}`} className="input" placeholder="Nova compra (ex.: Farmácia)" value={desc} onChange={(e) => setDesc(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); adicionar(); } }} aria-label="Descrição da compra" />
      <MoneyInput value={valor} onChange={setValor} placeholder="Valor total" onEnter={adicionar} ariaLabel="Valor da compra" />
      <select className="input" value={parc} onChange={(e) => setParc(e.target.value)} aria-label="Parcelas">
        <option value="1">À vista</option>
        {Array.from({ length: 23 }, (_, i) => i + 2).map((k) => <option key={k} value={k}>{k}x</option>)}
        <option value="mensal">Todo mês</option>
      </select>
      <input type="date" className="input" value={data} onChange={(e) => setData(e.target.value)} aria-label="Data da compra" />
      <button className="btn primary sm" onClick={adicionar}><Plus size={15} />Lançar</button>
      <span className="tiny muted add-compra-dica">Cai na fatura de {monthShort(prim)} (vence {fmtDayMonth(vencimentoDaFatura(cartao, prim))}).</span>
    </div>
  );
}

// ---------- visual do cartão ----------

function CartaoVisual({ c, ativo, onClick }: { c: Cartao; ativo: boolean; onClick: () => void }) {
  const celular = useCelular();
  const atual = faturaAtual(c);
  const f = fatura(c.id, atual);
  const usado = limiteUsado(c);
  return (
    <button className={`cc ${ativo ? 'on' : ''}`} style={{ ['--cc' as string]: c.cor }} onClick={onClick} aria-pressed={ativo}>
      <div className="cc-top">
        <span className="cc-nome ellipsis">{c.nome}</span>
        <CreditCard size={18} />
      </div>
      <div className="cc-valor num">{fmtBRL(f?.total ?? 0)}</div>
      <div className="cc-sub">{celular ? `${monthShort(atual)} · fecha dia ${c.fechamento}, vence dia ${c.vencimento}` : `fatura de ${monthShort(atual)} · fecha dia ${c.fechamento} · vence dia ${c.vencimento}`}</div>
      {c.limite ? (
        <div className="cc-limite">
          <div className="cc-barra"><span style={{ width: `${Math.min(100, (usado / c.limite) * 100)}%` }} /></div>
          <span className="num">{fmtBRL(c.limite - usado)} livres</span>
        </div>
      ) : null}
    </button>
  );
}

// ---------- tela ----------

function faturaInicial(c: Cartao): string {
  const atual = faturaAtual(c);
  const anterior = fatura(c.id, addMonths(atual, -1));
  if (anterior && (anterior.status === 'fechada' || anterior.status === 'atrasada')) return anterior.ym;
  return atual;
}

export function CartoesScreen() {
  useStore();
  const celular = useCelular();
  const lista = cartoes();
  const [sel, setSel] = useDaTela<number | null>('cartao', () => {
    const pedido = Number(sessionStorage.getItem('tena:cartao') || 0);
    return lista.some((c) => c.id === pedido) ? pedido : lista[0]?.id ?? null;
  });
  const cartao = lista.find((c) => c.id === sel) ?? lista[0];
  const [ym, setYm] = useDaTela<string>('fatura', () => {
    const pedido = sessionStorage.getItem('tena:fatura');
    return pedido || (cartao ? faturaInicial(cartao) : '');
  });
  useEffect(() => {
    sessionStorage.removeItem('tena:cartao');
    sessionStorage.removeItem('tena:fatura');
  }, []);
  const [novoCartao, setNovoCartao] = useState(false);
  const [editarCartao, setEditarCartao] = useState<Cartao | null>(null);
  const [compra, setCompra] = useState<{ id?: number } | null>(null);
  const [pagar, setPagar] = useState(false);
  const [simular, setSimular] = useState(false);

  const f = cartao && ym ? fatura(cartao.id, ym) : undefined;
  const andamento = useMemo(() => (cartao ? parcelamentosEmAndamento(cartao.id) : []), [cartao, store.version]); // eslint-disable-line react-hooks/exhaustive-deps
  const subs = cartao ? assinaturas(cartao.id).filter((s) => !s.fim || s.fim >= faturaAtual(cartao)) : [];
  const proximas = cartao ? proximasFaturas(12, cartao.id) : [];
  const usado = cartao ? limiteUsado(cartao) : 0;

  const escolher = (c: Cartao) => {
    setSel(c.id);
    setYm(faturaInicial(c));
  };

  return (
    <div className="content">
      <div className="page-head">
        <div>
          <h1>Cartões de crédito</h1>
          <div className="sub">Compras, parcelas e faturas. <Info titulo="Como funciona">Lance cada compra uma vez: as parcelas vão sozinhas para as faturas certas, e cada fatura entra no mês e no extrato como uma conta.</Info></div>
        </div>
        <span className="spacer" />
        <div className="row wrap" style={{ gap: '0.5rem' }}>
          {lista.length > 0 && <button className="btn" onClick={() => setSimular(true)}><Scale size={16} />Posso comprar?</button>}
          {!(celular && lista.length > 0) && <button className="btn" onClick={() => setNovoCartao(true)}><Plus size={16} />Novo cartão</button>}
          {lista.length > 0 && <button className="btn primary" onClick={() => setCompra({})}><CreditCard size={16} />Nova compra</button>}
        </div>
      </div>

      {!lista.length && (
        <div className="card">
          <Vazio
            icone={<CreditCard size={30} />}
            titulo="Nenhum cartão ainda"
            texto="Cadastre o cartão com o dia em que a fatura fecha e o dia em que vence. Depois é só lançar as compras: o Trifena divide as parcelas, monta cada fatura e coloca o valor no mês do vencimento."
            acao={<button className="btn primary" onClick={() => setNovoCartao(true)}><Plus size={16} />Cadastrar meu primeiro cartão</button>}
          />
        </div>
      )}

      {lista.length > 0 && (
        <div className="cc-lista">
          {lista.map((c) => <CartaoVisual key={c.id} c={c} ativo={c.id === cartao?.id} onClick={() => escolher(c)} />)}
          {celular && <button className="cc-novo" onClick={() => setNovoCartao(true)}><Plus size={22} />Novo cartão</button>}
        </div>
      )}

      {cartao && f && (
        <div className="cc-grid">
          <section className="card fatura">
            <div className="card-head">
              <button className="icon-btn" onClick={() => setYm(addMonths(ym, -1))} aria-label="Fatura anterior"><ChevronLeft size={18} /></button>
              <div className="grow col" style={{ gap: 0 }}>
                <h3>{celular ? monthLabel(ym) : `Fatura de ${monthLabel(ym).toLowerCase()}`}</h3>
                <span className="small muted">
                  {celular ? `fecha ${fmtDayMonth(fechamentoDaFatura(cartao, ym))} · vence ${fmtDayMonth(f.vencimento)}` : `fecha em ${fmtDate(fechamentoDaFatura(cartao, ym))} · vence em ${fmtDate(f.vencimento)}`}
                </span>
              </div>
              <button className="icon-btn" onClick={() => setYm(addMonths(ym, 1))} aria-label="Próxima fatura"><ChevronRight size={18} /></button>
              {!celular && <button className="icon-btn" onClick={() => setEditarCartao(cartao)} aria-label="Editar cartão" title="Editar cartão"><Pencil size={16} /></button>}
            </div>
            <div className="fatura-total">
              <div className="col" style={{ gap: '0.125rem' }}>
                <span className={`tag ${ROTULO_STATUS[f.status].cls}`}>{ROTULO_STATUS[f.status].texto}</span>
                <span className="fatura-valor num">{fmtBRL(f.total)}</span>
                {f.lanc?.status === 'pago' && (
                  <span className="small muted">
                    Paga em {fmtDate(f.lanc.data_pagamento)}: <Money v={f.lanc.valor_pago} />
                    {f.lanc.valor_pago !== f.total && <span className="warn-text"> (diferente do total)</span>}
                  </span>
                )}
              </div>
              <span className="spacer" />
              {celular && <button className="btn sm ghost fatura-editar" onClick={() => setEditarCartao(cartao)} aria-label="Editar cartão"><Pencil size={15} />Editar</button>}
              {mesFechado(ym) && <span className="tag"><Lock size={11} /> ano encerrado</span>}
              {f.total > 0 && f.status !== 'paga' && <button className="btn primary" onClick={() => setPagar(true)}><Wallet size={16} />Pagar fatura</button>}
              {f.status === 'paga' && !mesFechado(ym) && <button className="btn" onClick={() => pagarFatura(cartao.id, ym, false)}>Desmarcar pagamento</button>}
            </div>
            {f.itens.length ? (
              <table className="grade fatura-grade">
                <thead>
                  <tr>
                    <th className="w-dia">Data</th>
                    <th>Compra</th>
                    <th>Categoria</th>
                    <th className="right">Parcela</th>
                    <th className="w-valor right">Valor</th>
                  </tr>
                </thead>
                <tbody>
                  {f.itens.map((i) => (
                    <tr key={`${i.compra_id}-${i.competencia}`} className="clicavel" onClick={() => setCompra({ id: i.compra_id })} title="Editar a compra">
                      <td className="w-dia num dia">{fmtDayMonth(i.data)}</td>
                      <td>{i.descricao}</td>
                      <td>{i.categoria_nome ? <span className="chip chip-cat" title={i.categoria_nome}><span className="bolinha" style={{ background: i.categoria_cor ?? undefined }} /><span className="ellipsis">{i.categoria_icone} {i.categoria_nome}</span></span> : <span className="faint small">—</span>}</td>
                      <td className="right">{i.parcelas ? <span className="tag">{i.parcela}/{i.parcelas}</span> : i.mensal ? <span className="tag"><Repeat size={11} />mensal</span> : <span className="faint small">à vista</span>}</td>
                      <td className="w-valor valor num">{fmtBRL(i.valor)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <td colSpan={4} className="right bold">Total da fatura</td>
                    <td className="w-valor valor num bold">{fmtBRL(f.total)}</td>
                  </tr>
                </tfoot>
              </table>
            ) : (
              <p className="small muted" style={{ padding: '1rem 1rem' }}>Nenhuma compra nesta fatura.</p>
            )}
            <AdicionarCompra cartao={cartao} />
          </section>

          <div className="col" style={{ gap: '1rem' }}>
            {cartao.limite ? (
              <section className="card card-pad col" style={{ gap: '0.5rem' }}>
                <div className="row"><b>Limite</b><Info>Compras parceladas prendem o limite inteiro de uma vez; ele volta aos poucos, a cada fatura paga.</Info><span className="spacer" /><span className="small muted"><Vlr v={cartao.limite} /></span></div>
                <Progress valor={usado} total={cartao.limite} />
                <div className="row small">
                  <span className="grow">Usado <b className="num">{fmtBRL(usado)}</b></span>
                  <span>Disponível <b className={`num ${cartao.limite - usado < 0 ? 'neg' : 'pos'}`}>{fmtBRL(cartao.limite - usado)}</b></span>
                </div>
              </section>
            ) : null}
            <section className="card">
              <div className="card-head"><h3>Próximas faturas</h3><Info>Só o que já está lançado: parcelas e assinaturas. Novas compras somam a isso.</Info></div>
              <div style={{ padding: '0.375rem 0.5rem' }}>
                <GraficoBarrasMes itens={proximas.map((p) => ({ ym: p.ym, valor: p.valor, destaque: p.ym === ym }))} titulo="Próximas faturas" />
              </div>
            </section>
            <section className="card">
              <div className="card-head"><h3 className="grow">Parcelas em andamento</h3><span className="small muted">{andamento.length}</span></div>
              {andamento.length ? (
                <div className="lista-simples">
                  {andamento.map((p) => (
                    <button key={p.compra.id} className="item clicavel" onClick={() => setCompra({ id: p.compra.id })}>
                      <div className="grow col" style={{ gap: '0.25rem', textAlign: 'left' }}>
                        <div className="row"><b className="grow ellipsis">{p.compra.descricao}</b><span className="num small">{fmtBRL(p.valorParcela)}/mês</span></div>
                        <Progress valor={p.pagas} total={p.compra.parcelas} />
                        <span className="tiny muted">{p.pagas} de {p.compra.parcelas} pagas · faltam <b className="num">{fmtBRL(p.restante)}</b> · última em {monthShort(p.ultima)}</span>
                      </div>
                    </button>
                  ))}
                </div>
              ) : <p className="small muted" style={{ padding: '0.75rem 1rem' }}>Nenhuma compra parcelada em aberto.</p>}
            </section>
            <section className="card">
              <div className="card-head">
                <h3 className="grow">Assinaturas neste cartão</h3>
                {subs.length > 0 && (
                  <span className="assin-total num">
                    <b><Vlr v={subs.filter((x) => !x.fim).reduce((t, x) => t + x.valor, 0)} /></b>/mês
                  </span>
                )}
              </div>
              {subs.length ? (
                <>
                  <ul className="assinaturas">
                    {subs.map((s) => (
                      <li key={s.id} className={s.fim ? 'encerrada' : ''}>
                        <button className="assin-info" onClick={() => setCompra({ id: s.id })} title="Editar a assinatura">
                          <span className="assin-nome">{s.descricao}</span>
                          <span className="assin-meta">{s.fim ? `última cobrança em ${monthShort(s.fim)}` : <><Vlr v={s.valor * 12} /> por ano</>}</span>
                        </button>
                        <span className="assin-valor num">{fmtBRL(s.valor)}<small>/mês</small></span>
                        {!s.fim && (
                          <button className="btn sm ghost assin-cancelar" aria-label={`Cancelar a assinatura ${s.descricao}`} onClick={async () => {
                            const ultimo = faturaAtual(cartao);
                            const ok = await confirmar({ titulo: `Cancelar ${s.descricao}?`, mensagem: `A última cobrança fica na fatura de ${monthShort(ultimo)}. As seguintes deixam de aparecer.`, confirmar: 'Cancelar assinatura' });
                            if (ok) { encerrarAssinatura(s.id, ultimo); toastDesfazer('Assinatura cancelada.'); }
                          }}><CalendarX size={14} />Cancelar</button>
                        )}
                      </li>
                    ))}
                  </ul>
                  <p className="assin-ano">
                    Por ano, as assinaturas ativas somam <b className="num">{fmtBRL(subs.filter((x) => !x.fim).reduce((t, x) => t + x.valor, 0) * 12)}</b>.
                  </p>
                </>
              ) : <p className="small muted" style={{ padding: '0.75rem 1rem' }}>Streaming, apps e academia no cartão: lance como <b>Todo mês</b>.</p>}
            </section>
          </div>
        </div>
      )}

      {novoCartao && <CartaoDialog onClose={(id) => { setNovoCartao(false); if (id) { setSel(id); const c = cartoes().find((x) => x.id === id); if (c) setYm(faturaInicial(c)); } }} />}
      {editarCartao && <CartaoDialog cartao={editarCartao} onClose={() => setEditarCartao(null)} />}
      {compra && <CompraDialog id={compra.id} cartaoId={cartao?.id} onClose={() => setCompra(null)} />}
      {pagar && cartao && f && <PagarFaturaDialog cartao={cartao} ym={ym} total={f.total} onClose={() => setPagar(false)} />}
      {simular && <PossoComprarDialog cartaoId={cartao?.id} onClose={() => setSimular(false)} />}
    </div>
  );
}

