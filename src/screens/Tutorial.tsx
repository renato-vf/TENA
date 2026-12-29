// Tutorial de primeiros passos: em poucos minutos a planilha fica pronta para
// usar de verdade. Cada passo explica para que serve e já deixa preencher ali
// mesmo; qualquer passo pode ser pulado e retomado depois pelo Início.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  BarChart3, CalendarDays, CheckCircle2, CreditCard, Home, Landmark, LayoutList, LifeBuoy, Plus, Receipt, Repeat, Target, Trash2, Wallet,
  ArrowDownCircle, ArrowUpCircle, LayoutGrid, MoveRight, Sparkles,
} from 'lucide-react';
import { store, useStore } from '../db/store';
import { categoriaPorNome, contas, criarLancamento, salvarConta, secoes } from '../db/ops';
import { cartoes, criarCompra, faturaDaCompra, salvarCartao, vencimentoDaFatura } from '../db/cartoes';
import { criarFinanciamento, categoriaSugerida, TIPOS_FIN } from '../db/financiamentos';
import { criarMeta, custoMensalMedio, metas, saldoGuardadoEmContas } from '../db/metas';
import { livreParaGastar, resumoMes } from '../db/calc';
import { salvar } from '../db/file';
import type { TipoFinanciamento } from '../db/types';
import { Field, Modal, MoneyInput } from '../ui/kit';
import { MarcaT } from '../ui/marca';
import { toast } from '../ui/servicos';
import { ehCelular, useCelular } from '../ui/celular';
import { esquecerDaTela, useDaTela } from '../ui/voltar';
import { Vlr } from '../ui/privado';
import { MODO_APARELHO, NESTE } from '../db/aparelho';
import { addMonths, currentYm, dateInMonth, fmtBRL, fmtDate, monthShort, todayISO, ymOf } from '../lib/format';

export const PASSOS = [
  { id: 'inicio', titulo: 'Boas-vindas' },
  { id: 'contas', titulo: 'Suas contas' },
  { id: 'entradas', titulo: 'O que entra' },
  { id: 'fixas', titulo: 'Contas fixas' },
  { id: 'cartoes', titulo: 'Cartões' },
  { id: 'financiamentos', titulo: 'Financiamentos' },
  { id: 'reserva', titulo: 'Reserva' },
  { id: 'fim', titulo: 'Pronto!' },
] as const;

export type PassoId = (typeof PASSOS)[number]['id'];

// ---------- estado do tutorial (guardado no próprio arquivo) ----------

function tutorialFeitos(): Set<string> {
  return new Set(store.meta('tutorial_feitos', '').split(',').filter(Boolean));
}

function marcarFeito(id: string) {
  const feitos = tutorialFeitos();
  feitos.add(id);
  store.mutate(() => store.setMeta('tutorial_feitos', [...feitos].join(',')), { undoable: false });
}

function definirTutorial(estado: 'pendente' | 'andamento' | 'concluido' | 'dispensado') {
  store.mutate(() => store.setMeta('tutorial', estado), { undoable: false });
}

// ---------- ajudas ----------

/** Mês em que as contas fixas começam: o atual ou o de início da planilha, o que vier depois. */
function mesBase(): string {
  const ini = (store.meta('data_inicio') || '').slice(0, 7);
  return ini && ini > currentYm() ? ini : currentYm();
}

/** Cria uma conta que se repete todo mês; se o dia já passou neste mês, este mês entra como pago. */
function criarFixa(descricao: string, valor: number, dia: number, tipo: 'entrada' | 'saida', categorias: string[]) {
  const base = mesBase();
  const venc = dateInMonth(base, dia);
  const secao = tipo === 'entrada' ? secaoEntrada() : secaoFixa();
  if (!secao) return;
  criarLancamento({
    descricao, secao_id: secao, categoria_id: categoriaPorNome(categorias, tipo) ?? categoriaPorNome(tipo === 'entrada' ? ['Outras entradas', 'Renda extra'] : ['Outros gastos'], tipo),
    conta_id: null, valor, vencimento: venc, repetir: 'mensal', pago: venc < todayISO(),
  });
}

function secaoEntrada(): number | null {
  return secoes().find((s) => s.tipo === 'entrada' && !s.sistema)?.id ?? null;
}

function secaoFixa(): number | null {
  const saidas = secoes().filter((s) => s.tipo === 'saida' && !s.sistema);
  return (saidas.find((s) => /fix|casa/i.test(s.nome)) ?? saidas[0])?.id ?? null;
}

const CATEGORIAS_SUGERIDAS: Record<string, string[]> = {
  'Salário': ['Salário'], 'Aposentadoria': ['Aposentadoria', 'Salário'], 'Pensão': ['Outras entradas', 'Renda extra'], 'Cachês': ['Cachês', 'Renda extra'],
  'Aulas': ['Aulas', 'Renda extra'], 'Aluguel recebido': ['Outras entradas', 'Renda extra'], 'Pró-labore': ['Salário', 'Serviços e vendas'],
  'Aluguel': ['Moradia', 'Condomínio e aluguel'], 'Condomínio': ['Moradia', 'Condomínio e aluguel'], 'Luz': ['Luz', 'Contas da casa'],
  'Água': ['Água', 'Contas da casa'], 'Gás': ['Gás', 'Contas da casa'], 'Internet': ['Internet e telefone', 'Contas da casa'],
  'Celular': ['Internet e telefone', 'Contas da casa'], 'Plano de saúde': ['Saúde'], 'Escola ou faculdade': ['Escola e faculdade', 'Educação'],
  'Academia': ['Lazer', 'Saúde'], 'Transporte': ['Transporte', 'Carro'], 'DAS do MEI': ['Impostos (DAS, IR)', 'Impostos e taxas'],
  'Contador': ['Impostos (DAS, IR)', 'Impostos e taxas'], 'Mercado': ['Alimentação', 'Mercado'], 'Seguro do carro': ['Carro', 'Transporte'],
};

function sugestoesEntradas(): string[] {
  const m = store.meta('modelo');
  if (m === 'casa') return ['Aposentadoria', 'Salário', 'Pensão', 'Aluguel recebido'];
  if (m === 'autonomo') return ['Cachês', 'Aulas', 'Pró-labore', 'Salário'];
  return ['Salário', 'Aposentadoria', 'Aluguel recebido', 'Pensão'];
}

function sugestoesFixas(): string[] {
  const m = store.meta('modelo');
  if (m === 'casa') return ['Água', 'Luz', 'Gás', 'Internet', 'Celular', 'Condomínio', 'Plano de saúde', 'Mercado', 'Escola ou faculdade'];
  if (m === 'autonomo') return ['Aluguel', 'Condomínio', 'Luz', 'Água', 'Internet', 'Celular', 'DAS do MEI', 'Plano de saúde', 'Mercado'];
  return ['Aluguel', 'Condomínio', 'Luz', 'Água', 'Gás', 'Internet', 'Celular', 'Plano de saúde', 'Academia', 'Mercado'];
}

interface Linha {
  chave: number;
  descricao: string;
  valor: number | null;
  dia: number;
}

let proximaChave = 1;
const novaLinha = (descricao = '', dia = 10): Linha => ({ chave: proximaChave++, descricao, valor: null, dia });

function Explica({ icone, titulo, children }: { icone: ReactNode; titulo: string; children: ReactNode }) {
  return (
    <div className="tut-explica">
      <span className="tut-icone">{icone}</span>
      <div className="col" style={{ gap: '0.25rem' }}>
        <h3 style={{ margin: 0 }}>{titulo}</h3>
        <div className="tut-texto muted">{children}</div>
      </div>
    </div>
  );
}

/** Lista de linhas (descrição, valor, dia) com sugestões em um clique. */
function ListaFixas(props: { linhas: Linha[]; setLinhas: (l: Linha[]) => void; sugestoes: string[]; rotuloValor: string }) {
  const { linhas, setLinhas } = props;
  const celular = useCelular();
  const usadas = new Set(linhas.map((l) => l.descricao));
  const mudar = (chave: number, ch: Partial<Linha>) => setLinhas(linhas.map((l) => (l.chave === chave ? { ...l, ...ch } : l)));
  return (
    <div className="col" style={{ gap: '0.5rem' }}>
      <div className="row wrap tut-sugestoes" style={{ gap: '0.375rem' }}>
        {props.sugestoes.filter((s) => !usadas.has(s)).map((s) => (
          <button key={s} type="button" className="chip-add" onClick={() => setLinhas([...linhas.filter((l) => l.descricao || l.valor), novaLinha(s)])}>
            <Plus size={13} />{s}
          </button>
        ))}
      </div>
      <div className="tut-linhas">
        <div className="tut-linha cab small muted"><span>Descrição</span><span>{props.rotuloValor}</span><span>Dia</span><span /></div>
        {linhas.map((l) => (
          <div key={l.chave} className="tut-linha">
            <input className="input" value={l.descricao} placeholder="Descrição" aria-label="Descrição" onChange={(e) => mudar(l.chave, { descricao: e.target.value })} />
            <MoneyInput value={l.valor} onChange={(v) => mudar(l.chave, { valor: v })} ariaLabel={`Valor de ${l.descricao || 'item'}`} placeholder={celular ? 'R$ 0,00' : undefined} />
            <select className="input" value={l.dia} onChange={(e) => mudar(l.chave, { dia: Number(e.target.value) })} aria-label={`Dia de ${l.descricao || 'item'}`}>
              {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => <option key={d} value={d}>{celular ? `Dia ${d}` : d}</option>)}
            </select>
            <button type="button" className="icon-btn sm" aria-label={`Remover ${l.descricao || 'linha'}`} onClick={() => setLinhas(linhas.filter((x) => x.chave !== l.chave))}><Trash2 size={15} /></button>
          </div>
        ))}
      </div>
      <button type="button" className="btn ghost sm" style={{ alignSelf: 'flex-start' }} onClick={() => setLinhas([...linhas, novaLinha()])}><Plus size={15} />Outra linha</button>
    </div>
  );
}

// ---------- passos ----------

type Registrar = (fn: () => boolean) => void;

function PassoInicio() {
  const dono = store.meta('dono');
  return (
    <div className="col" style={{ gap: '1rem' }}>
      <div className="tut-hero">
        <span className="tut-hero-marca" aria-hidden="true"><MarcaT size={54} /></span>
        <div>
          <h2 style={{ margin: 0 }}>{dono ? `Vamos começar, ${dono.split(' ')[0]}!` : 'Vamos deixar sua planilha pronta'}</h2>
          <p className="muted" style={{ margin: '0.25rem 0 0' }}>Leva uns 5 minutos. Cada passo explica para que serve, e você preenche ali mesmo.</p>
        </div>
      </div>
      <div className="tut-ideias">
        <div><ArrowDownCircle size={20} className="pos" /><span className="col tut-ideia-txt" style={{ gap: '0.25rem' }}><b>Tudo o que entra e sai</b><span className="small muted">As contas que se repetem aparecem sozinhas em todos os meses.</span></span></div>
        <div><Wallet size={20} /><span className="col tut-ideia-txt" style={{ gap: '0.25rem' }}><b>Quanto dá para gastar</b><span className="small muted">O Trifena olha o mês inteiro e diz quanto sobra sem a conta ficar negativa.</span></span></div>
        <div><CreditCard size={20} /><span className="col tut-ideia-txt" style={{ gap: '0.25rem' }}><b>Cartões e parcelas</b><span className="small muted">Cada compra cai na fatura certa, e a fatura entra no mês do vencimento.</span></span></div>
      </div>
      <p className="small muted" style={{ margin: 0 }}>Pode pular qualquer passo. Dá para voltar depois pelo Início ou em <b>Como usar</b>.</p>
    </div>
  );
}

function PassoContas({ registrar }: { registrar: Registrar }) {
  const existentes = contas();
  const inicio = (store.meta('data_inicio') || todayISO()) > todayISO() ? store.meta('data_inicio') : todayISO();
  const [linhas, setLinhas] = useDaTela('tut-contas', () => existentes.map((c) => ({ id: c.id as number | undefined, nome: c.nome, tipo: c.tipo, saldo: c.saldo_inicial as number | null, data: c.data_inicial, cor: c.cor })));
  useEffect(() => registrar(() => {
    for (const l of linhas) {
      if (!l.nome.trim()) continue;
      const antes = existentes.find((c) => c.id === l.id);
      if (antes && antes.nome === l.nome && antes.tipo === l.tipo && antes.saldo_inicial === (l.saldo ?? 0)) continue;
      salvarConta({ id: l.id, nome: l.nome, tipo: l.tipo, saldo_inicial: l.saldo ?? 0, data_inicial: l.data, cor: l.cor });
    }
    esquecerDaTela('tut-contas');
    return true;
  }));
  return (
    <div className="col" style={{ gap: '1rem' }}>
      <Explica icone={<Landmark size={22} />} titulo="Onde está o seu dinheiro">
        Coloque cada conta de banco, a poupança e até o dinheiro da carteira, com o saldo de hoje. O saldo da poupança e dos investimentos
        não entra no "quanto posso gastar": ele fica guardado de lado.
      </Explica>
      <div className="tut-linhas contas">
        <div className="tut-linha cab small muted"><span>Conta</span><span>Tipo</span><span>Saldo</span><span /></div>
        {linhas.map((l, i) => (
          <div key={i} className="tut-linha">
            <input className="input" value={l.nome} placeholder="Ex.: Nubank, Poupança, Carteira" aria-label="Nome da conta"
              onChange={(e) => setLinhas(linhas.map((x, k) => (k === i ? { ...x, nome: e.target.value } : x)))} />
            <select className="input" value={l.tipo} aria-label="Tipo de conta" onChange={(e) => setLinhas(linhas.map((x, k) => (k === i ? { ...x, tipo: e.target.value } : x)))}>
              <option value="corrente">Conta corrente</option>
              <option value="poupanca">Poupança</option>
              <option value="carteira">Dinheiro na carteira</option>
              <option value="investimento">Investimento</option>
            </select>
            <div className="col" style={{ gap: 0 }}>
              <MoneyInput value={l.saldo} ariaLabel={`Saldo de ${l.nome || 'conta'}`} placeholder="Saldo" onChange={(v) => setLinhas(linhas.map((x, k) => (k === i ? { ...x, saldo: v } : x)))} />
              <span className="tiny muted">em {fmtDate(l.data)}</span>
            </div>
            <span />
          </div>
        ))}
      </div>
      <button type="button" className="btn ghost sm" style={{ alignSelf: 'flex-start' }}
        onClick={() => setLinhas([...linhas, { id: undefined, nome: '', tipo: 'poupanca', saldo: null, data: inicio, cor: '#0d9488' }])}>
        <Plus size={15} />Adicionar conta
      </button>
    </div>
  );
}

function PassoLinhas({ registrar, tipo }: { registrar: Registrar; tipo: 'entrada' | 'saida' }) {
  const entrada = tipo === 'entrada';
  const [linhas, setLinhas] = useDaTela<Linha[]>(`tut-${tipo}`, () => (entrada ? [novaLinha(sugestoesEntradas()[0], 5)] : []));
  useEffect(() => registrar(() => {
    const validas = linhas.filter((l) => l.descricao.trim() && l.valor && l.valor > 0);
    for (const l of validas) criarFixa(l.descricao.trim(), l.valor!, l.dia, tipo, CATEGORIAS_SUGERIDAS[l.descricao.trim()] ?? []);
    esquecerDaTela(`tut-${tipo}`);
    return true;
  }));
  const hoje = todayISO();
  return (
    <div className="col" style={{ gap: '1rem' }}>
      {entrada ? (
        <Explica icone={<ArrowDownCircle size={22} />} titulo="O dinheiro que entra todo mês">
          Salário, aposentadoria, aulas, pensão: o que entra com regularidade. O Trifena repete sozinho em todos os meses.
          Se a sua renda varia (cachês, freelas), lance aqui só o que é certo e os trabalhos avulsos depois, no mês em que forem combinados.
        </Explica>
      ) : (
        <Explica icone={<ArrowUpCircle size={22} />} titulo="As contas que chegam todo mês">
          {ehCelular() ? 'Toque' : 'Clique'} nas sugestões e preencha o valor e o dia do vencimento. Para contas que variam (luz, água), use a média: dá para ajustar cada mês
          depois. Streaming e compras no cartão ficam para o próximo passo.
        </Explica>
      )}
      <ListaFixas linhas={linhas} setLinhas={setLinhas} sugestoes={entrada ? sugestoesEntradas() : sugestoesFixas()} rotuloValor={entrada ? 'Valor (por mês)' : 'Valor (média)'} />
      <p className="tiny muted" style={{ margin: 0 }}>
        Se o dia já passou neste mês ({fmtDate(hoje)}), este mês entra como {entrada ? 'recebido' : 'pago'}. Se não for o caso, é só desmarcar na tela do Mês.
      </p>
    </div>
  );
}

function PassoCartoes({ registrar }: { registrar: Registrar }) {
  const ja = cartoes();
  const [nome, setNome] = useDaTela('tut-cc-nome', '');
  const [fech, setFech] = useDaTela('tut-cc-fech', 3);
  const [venc, setVenc] = useDaTela('tut-cc-venc', 10);
  const [limite, setLimite] = useDaTela<number | null>('tut-cc-lim', null);
  const [fatura, setFatura] = useDaTela<number | null>('tut-cc-fat', null);
  const hoje = todayISO();
  const proximaAPagar = (c: { fechamento: number; vencimento: number }) => {
    const atual = faturaDaCompra(c, hoje);
    const anterior = addMonths(atual, -1);
    return vencimentoDaFatura(c, anterior) >= hoje ? anterior : atual;
  };
  const adicionar = (): boolean => {
    if (!nome.trim()) return true;
    if (fech === venc) {
      toast('O dia do fechamento e o do vencimento precisam ser diferentes.', 'erro');
      return false;
    }
    const id = salvarCartao({ nome, cor: ['#7c3aed', '#ea580c', '#0891b2', '#be185d'][ja.length % 4], limite, fechamento: fech, vencimento: venc, conta_id: null });
    if (fatura && fatura > 0) {
      criarCompra({ cartao_id: id, descricao: 'Compras já feitas', categoria_id: null, data: hoje, valor: fatura, parcelas: 1, mensal: false, primeira_fatura: proximaAPagar({ fechamento: fech, vencimento: venc }) });
    }
    setNome('');
    setLimite(null);
    setFatura(null);
    return true;
  };
  useEffect(() => registrar(adicionar));
  const ym = proximaAPagar({ fechamento: fech, vencimento: venc });
  return (
    <div className="col" style={{ gap: '1rem' }}>
      <Explica icone={<CreditCard size={22} />} titulo="Seus cartões de crédito">
        Com o dia em que a fatura fecha e o dia em que vence, o Trifena sabe em qual fatura cai cada compra. As faturas entram sozinhas no mês do vencimento.
        Se não tem cartão, pode pular.
      </Explica>
      {ja.length > 0 && (
        <div className="row wrap" style={{ gap: '0.375rem' }}>
          {ja.map((c) => <span key={c.id} className="chip"><span className="bolinha" style={{ background: c.cor }} />{c.nome} · fecha {c.fechamento} · vence {c.vencimento}</span>)}
        </div>
      )}
      <div className="form-grid">
        <Field label="Nome do cartão" htmlFor="tu-cc-nome"><input id="tu-cc-nome" className="input" value={nome} placeholder="Ex.: Nubank, Itaú" onChange={(e) => setNome(e.target.value)} /></Field>
        <Field label="Limite (opcional)" htmlFor="tu-cc-lim"><MoneyInput id="tu-cc-lim" value={limite} onChange={setLimite} placeholder="Opcional" /></Field>
        <Field label="Dia em que a fatura fecha" htmlFor="tu-cc-fech">
          <select id="tu-cc-fech" className="input" value={fech} onChange={(e) => setFech(Number(e.target.value))}>{Array.from({ length: 31 }, (_, i) => <option key={i} value={i + 1}>Dia {i + 1}</option>)}</select>
        </Field>
        <Field label="Dia do vencimento" htmlFor="tu-cc-venc">
          <select id="tu-cc-venc" className="input" value={venc} onChange={(e) => setVenc(Number(e.target.value))}>{Array.from({ length: 31 }, (_, i) => <option key={i} value={i + 1}>Dia {i + 1}</option>)}</select>
        </Field>
        <Field label={`Quanto já tem na fatura que vence em ${fech !== venc ? fmtDate(vencimentoDaFatura({ fechamento: fech, vencimento: venc }, ym)) : '—'}`} htmlFor="tu-cc-fat"
          hint="Opcional. Entra como uma compra só; as próximas você lança uma a uma." className="full">
          <MoneyInput id="tu-cc-fat" value={fatura} onChange={setFatura} placeholder="Opcional" />
        </Field>
      </div>
      <button type="button" className="btn sm" style={{ alignSelf: 'flex-start' }} disabled={!nome.trim()} onClick={() => adicionar()}>
        <Plus size={15} />Salvar e adicionar outro cartão
      </button>
      <p className="tiny muted" style={{ margin: 0 }}>Compras parceladas que já estão correndo: depois, na aba <b>Cartões</b>, use <b>Nova compra</b> com a data original. As parcelas passadas ficam como pagas.</p>
    </div>
  );
}

function PassoFinanciamentos({ registrar }: { registrar: Registrar }) {
  const [nome, setNome] = useDaTela('tut-fi-nome', '');
  const [tipo, setTipo] = useDaTela<TipoFinanciamento>('tut-fi-tipo', 'veiculo');
  const [parcela, setParcela] = useDaTela<number | null>('tut-fi-parc', null);
  const [total, setTotal] = useDaTela('tut-fi-total', 48);
  const [pagas, setPagas] = useDaTela('tut-fi-pagas', 0);
  const [proxima, setProxima] = useDaTela('tut-fi-prox', dateInMonth(addMonths(currentYm(), 1), 10));
  const [real, setReal] = useDaTela<number | null>('tut-fi-real', null);
  const [criados, setCriados] = useDaTela<string[]>('tut-fi-criados', []);
  const adicionar = (): boolean => {
    if (!nome.trim() && !parcela) return true;
    if (!nome.trim() || !parcela || pagas >= total) {
      toast('Preencha o nome, a parcela e o total de parcelas (maior que as já pagas).', 'erro');
      return false;
    }
    criarFinanciamento({ nome, tipo, credor: '', saldo_real: real, valor_parcela: parcela, parcelas: total, pagas_antes: pagas, primeira: proxima, conta_id: null,
      categoria_id: categoriaSugerida(tipo), cor: '#0891b2', observacao: '' });
    setCriados([...criados, nome.trim()]);
    setNome('');
    setParcela(null);
    setPagas(0);
    setReal(null);
    return true;
  };
  useEffect(() => registrar(adicionar));
  return (
    <div className="col" style={{ gap: '1rem' }}>
      <Explica icone={<Landmark size={22} />} titulo="Financiamentos e empréstimos">
        Carro, casa, empréstimo, consignado. Informe a parcela e quantas faltam: as parcelas entram em cada mês até a última. Com o valor para
        quitar que aparece no app do banco, o Trifena mostra quanto você economiza adiantando parcelas. Se não tem, pode pular.
      </Explica>
      {criados.length > 0 && <div className="small pos">✓ Criado{criados.length > 1 ? 's' : ''}: {criados.join(', ')}</div>}
      <div className="form-grid">
        <Field label="Nome" htmlFor="tu-fi-nome"><input id="tu-fi-nome" className="input" value={nome} placeholder="Ex.: Carro" onChange={(e) => setNome(e.target.value)} /></Field>
        <Field label="Tipo" htmlFor="tu-fi-tipo">
          <select id="tu-fi-tipo" className="input" value={tipo} onChange={(e) => setTipo(e.target.value as TipoFinanciamento)}>
            {TIPOS_FIN.map((t) => <option key={t.id} value={t.id}>{t.icone} {t.nome}</option>)}
          </select>
        </Field>
        <Field label="Valor da parcela" htmlFor="tu-fi-parc"><MoneyInput id="tu-fi-parc" value={parcela} onChange={setParcela} /></Field>
        <Field label="Vencimento da próxima parcela" htmlFor="tu-fi-prox"><input id="tu-fi-prox" type="date" className="input" value={proxima} onChange={(e) => setProxima(e.target.value)} /></Field>
        <Field label="Total de parcelas do contrato" htmlFor="tu-fi-total"><input id="tu-fi-total" type="number" min={1} className="input" value={total} onChange={(e) => setTotal(Math.max(1, Number(e.target.value) || 1))} /></Field>
        <Field label="Parcelas já pagas" htmlFor="tu-fi-pagas"><input id="tu-fi-pagas" type="number" min={0} className="input" value={pagas} onChange={(e) => setPagas(Math.max(0, Number(e.target.value) || 0))} /></Field>
        <Field label="Quanto falta pagar hoje (valor real, opcional)" htmlFor="tu-fi-real" className="full" hint="O valor para quitar que o banco mostra.">
          <MoneyInput id="tu-fi-real" value={real} onChange={setReal} placeholder="Opcional" />
        </Field>
      </div>
      {parcela ? <p className="tiny muted" style={{ margin: 0 }}>{Math.max(0, total - pagas)} parcelas de <Vlr v={parcela} />, de {monthShort(ymOf(proxima))} a {monthShort(addMonths(ymOf(proxima), Math.max(0, total - pagas) - 1))}.</p> : null}
      <button type="button" className="btn sm" style={{ alignSelf: 'flex-start' }} disabled={!nome.trim() || !parcela} onClick={() => adicionar()}>
        <Plus size={15} />Salvar e adicionar outro
      </button>
    </div>
  );
}

function PassoReserva({ registrar }: { registrar: Registrar }) {
  const custo = custoMensalMedio();
  const jaTem = metas().some((m) => m.reserva);
  const [meses, setMeses] = useDaTela('tut-re-meses', store.meta('modelo') === 'autonomo' ? 12 : 6);
  const [inicial, setInicial] = useDaTela<number | null>('tut-re-ini', () => saldoGuardadoEmContas() || null);
  const alvo = custo * meses;
  const sugestao = Math.max(0, Math.ceil((alvo - (inicial ?? 0)) / 24 / 1000) * 1000);
  const [mensal, setMensal] = useState<number | null>(sugestao || null);
  useEffect(() => registrar(() => {
    if (jaTem || !custo) return true;
    criarMeta({ nome: 'Reserva de emergência', icone: '🛟', cor: '#0d9488', alvo, data_alvo: addMonths(currentYm(), 23), guardado_inicial: inicial ?? 0,
      mensal: mensal ?? 0, dia: 6, reserva: true });
    return true;
  }));
  return (
    <div className="col" style={{ gap: '1rem' }}>
      <Explica icone={<LifeBuoy size={22} />} titulo="Reserva de emergência">
        É o dinheiro que paga as contas se a renda parar ou vier um imprevisto. O recomendado é ter de 6 a 12 meses do seu custo de vida guardados
        (12 para quem tem renda que varia). O valor mensal entra no mês como "Guardar dinheiro", antes dos outros gastos.
      </Explica>
      {jaTem ? (
        <div className="alerta info small"><CheckCircle2 size={16} /><span>Você já tem uma reserva de emergência na aba Metas.</span></div>
      ) : !custo ? (
        <div className="alerta small"><LifeBuoy size={16} /><span>Lance as contas fixas (passo 4) para o Trifena calcular o seu custo de vida. Ou crie a reserva depois, na aba <b>Metas</b>.</span></div>
      ) : (
        <>
          <p style={{ margin: 0 }}>Pelo que você lançou, um mês custa cerca de <b><Vlr v={custo} /></b>.</p>
          <div className="row wrap" style={{ gap: '0.375rem' }}>
            {[3, 6, 12].map((m) => (
              <button key={m} type="button" className={`escolha mini ${meses === m ? 'on' : ''}`} onClick={() => setMeses(m)}>
                <b>{m} meses</b><span className="small muted"><Vlr v={custo * m} /></span>
              </button>
            ))}
          </div>
          <div className="form-grid">
            <Field label="Já tenho guardado" htmlFor="tu-re-ini"><MoneyInput id="tu-re-ini" value={inicial} onChange={setInicial} placeholder="R$ 0,00" /></Field>
            <Field label="Guardar por mês" htmlFor="tu-re-mensal" hint={`Sugestão para chegar em 2 anos: ${fmtBRL(sugestao)}.`}>
              <MoneyInput id="tu-re-mensal" value={mensal} onChange={setMensal} placeholder="Opcional" />
            </Field>
          </div>
        </>
      )}
    </div>
  );
}

const MAPA: { icone: ReactNode; nome: string; texto: string }[] = [
  { icone: <Home size={18} />, nome: 'Início', texto: 'Saldo, quanto pode gastar, o que vence, saúde financeira e "Posso comprar?".' },
  { icone: <CalendarDays size={18} />, nome: 'Mês', texto: 'O dia a dia: marque o que pagou e lance o que aparecer.' },
  { icone: <Receipt size={18} />, nome: 'Extrato do mês', texto: 'Saldo dia a dia, como no extrato do banco. Imprime em PDF.' },
  { icone: <CreditCard size={18} />, nome: 'Cartões', texto: 'Compras, parcelas, faturas e limite de cada cartão.' },
  { icone: <Landmark size={18} />, nome: 'Financiamentos', texto: 'Parcelas, quanto falta e quanto economiza adiantando.' },
  { icone: <Target size={18} />, nome: 'Metas', texto: 'Reserva de emergência e objetivos.' },
  { icone: <BarChart3 size={18} />, nome: 'Ano', texto: 'Os 12 meses lado a lado.' },
  { icone: <LayoutList size={18} />, nome: 'Lançamentos', texto: 'Tudo numa lista, com busca e filtros.' },
  { icone: <Repeat size={18} />, nome: 'Fixas e parcelas', texto: 'As contas que se repetem, para mudar de uma vez.' },
];

function PassoFim() {
  useStore();
  const ym = currentYm();
  const livre = livreParaGastar(ym);
  const r = resumoMes(ym);
  return (
    <div className="col" style={{ gap: '1rem' }}>
      <div className="tut-hero">
        <Sparkles size={34} className="pos" />
        <div>
          <h2 style={{ margin: 0 }}>Sua planilha está pronta</h2>
          <p className="muted" style={{ margin: '0.25rem 0 0' }}>Com o que você lançou, este é o seu mês:</p>
        </div>
      </div>
      <div className="grid grid-3 tut-resumo">
        <div className="kpi card"><span className="label">Previsto para o fim do mês</span><span className="value num">{fmtBRL(r.fim)}</span></div>
        <div className="kpi card destaque"><span className="label">Livre para gastar</span><span className="value num">{fmtBRL(Math.max(0, livre.livre))}</span>
          <span className="hint">{livre.livre > 0 ? <>≈ <Vlr v={livre.porDia} /> por dia</> : 'sem folga neste mês'}</span></div>
        <div className="kpi card"><span className="label">Contas lançadas</span><span className="value num dia">{Number(store.value("SELECT count(*) FROM lancamentos WHERE competencia = ? AND status <> 'cancelado'", [ym]))}</span><span className="hint">neste mês</span></div>
      </div>
      {ehCelular() && (
        <div className="tut-gestos">
          <div><span className="tut-mapa-ic"><LayoutGrid size={18} /></span><div><b>Menu</b><span className="small muted">O botão de baixo abre todas as telas e as ações da planilha. O <b>+</b> ao lado lança de qualquer lugar.</span></div></div>
          <div><span className="tut-mapa-ic"><MoveRight size={18} /></span><div><b>Voltar</b><span className="small muted">Arraste da borda esquerda para o meio, como nos outros apps.</span></div></div>
        </div>
      )}
      <div>
        <b>Onde fica cada coisa</b>
        <div className="tut-mapa">
          {MAPA.map((m) => <div key={m.nome}><span className="tut-mapa-ic">{m.icone}</span><div><b>{m.nome}</b><span className="small muted">{m.texto}</span></div></div>)}
        </div>
      </div>
      <div className="alerta info small">
        <CheckCircle2 size={16} />
        {MODO_APARELHO ? (
          <span>No dia a dia: quando pagar uma conta, toque no círculo ao lado dela. A planilha é salva sozinha, {NESTE}. De vez em quando, use <b>Menu › Enviar cópia</b> para guardar uma cópia fora daqui.</span>
        ) : (
          <span>No dia a dia: quando pagar uma conta, {ehCelular() ? 'toque' : 'clique'} no círculo ao lado dela. {ehCelular() ? <>Para salvar, use <b>Menu › Salvar</b>.</> : <>Salve com <b>Ctrl+S</b>; no Chrome e no Edge, depois disso o Trifena salva sozinho.</>}</span>
        )}
      </div>
    </div>
  );
}

// ---------- o tutorial ----------

export function Tutorial(props: { inicial?: PassoId; onClose: () => void }) {
  useStore();
  const [i, setI] = useState(() => Math.max(0, PASSOS.findIndex((p) => p.id === (props.inicial ?? 'inicio'))));
  const salvarPasso = useRef<(() => boolean) | null>(null);
  const registrar: Registrar = (fn) => {
    salvarPasso.current = fn;
  };
  const passo = PASSOS[i];
  useEffect(() => {
    if (store.meta('tutorial') !== 'concluido') definirTutorial('andamento');
  }, []);

  const celular = useCelular();
  const [volta, setVolta] = useState(false); // para que lado o passo desliza
  const ir = (n: number) => {
    const novo = Math.max(0, Math.min(PASSOS.length - 1, n));
    setVolta(novo < i);
    setI(novo);
  };
  const continuar = () => {
    const ok = salvarPasso.current ? salvarPasso.current() : true;
    if (!ok) return;
    if (passo.id !== 'inicio' && passo.id !== 'fim') marcarFeito(passo.id);
    ir(i + 1);
  };
  const concluir = async (salvarAgora: boolean) => {
    definirTutorial('concluido');
    props.onClose();
    if (salvarAgora && !store.file.handle && !store.file.isExample && !MODO_APARELHO) await salvar();
  };
  const sair = () => {
    toast('O tutorial fica no Início para você continuar quando quiser.');
    props.onClose();
  };

  return (
    <Modal
      titulo={celular
        ? <span className="tut-titulo"><span className="small muted">Primeiros passos, {i + 1} de {PASSOS.length}</span>{passo.titulo}</span>
        : <span className="row" style={{ gap: '0.5rem' }}>Primeiros passos <span className="tag">{i + 1} de {PASSOS.length}</span></span>}
      onClose={passo.id === 'fim' ? () => void concluir(false) : sair}
      largo
      className="alta"
      fecharNoFundo={false}
      passo={passo.id}
      rascunho={passo.id}
      voltarPasso={i > 0 ? () => ir(i - 1) : undefined}
      rodape={
        <>
          {i > 0 && passo.id !== 'fim' && <button className="btn sem-celular" onClick={() => ir(i - 1)}>Voltar</button>}
          <span className="spacer" />
          {passo.id === 'inicio' && <button className="btn ghost" onClick={sair}>Agora não</button>}
          {passo.id !== 'inicio' && passo.id !== 'fim' && <button className="btn ghost" onClick={() => ir(i + 1)}>{celular ? 'Pular' : 'Pular este passo'}</button>}
          {passo.id === 'inicio' && <button className="btn primary" onClick={() => ir(1)}>Começar</button>}
          {passo.id !== 'inicio' && passo.id !== 'fim' && <button className="btn primary" onClick={continuar}>Salvar e continuar</button>}
          {passo.id === 'fim' && <button className="btn primary" onClick={() => void concluir(true)}>{!store.file.handle && !store.file.isExample && !MODO_APARELHO ? 'Salvar a planilha e começar' : 'Começar a usar'}</button>}
        </>
      }
    >
      {celular ? (
        <div className="passos" aria-hidden="true">{PASSOS.map((p, k) => <span key={p.id} className={k <= i ? 'on' : ''} />)}</div>
      ) : <div className="tut-trilha" aria-label="Passos do tutorial">
        {PASSOS.map((p, k) => (
          <button key={p.id} type="button" className={`${k === i ? 'atual' : ''} ${tutorialFeitos().has(p.id) ? 'feito' : ''}`} onClick={() => ir(k)} title={p.titulo}>
            <span className="tut-bola">{tutorialFeitos().has(p.id) ? '✓' : k + 1}</span>
            <span className="tut-nome">{p.titulo}</span>
          </button>
        ))}
      </div>}
      <div className={`tut-corpo passo-corpo ${volta ? 'volta' : 'avanca'}`} key={passo.id}>
        {passo.id === 'inicio' && <PassoInicio />}
        {passo.id === 'contas' && <PassoContas registrar={registrar} />}
        {passo.id === 'entradas' && <PassoLinhas key="e" registrar={registrar} tipo="entrada" />}
        {passo.id === 'fixas' && <PassoLinhas key="s" registrar={registrar} tipo="saida" />}
        {passo.id === 'cartoes' && <PassoCartoes registrar={registrar} />}
        {passo.id === 'financiamentos' && <PassoFinanciamentos registrar={registrar} />}
        {passo.id === 'reserva' && <PassoReserva registrar={registrar} />}
        {passo.id === 'fim' && <PassoFim />}
      </div>
    </Modal>
  );
}

/** Cartão no Início com o progresso do tutorial (até concluir ou dispensar). */
export function CartaoPrimeirosPassos(props: { abrir: (p?: PassoId) => void }) {
  useStore();
  const estado = store.meta('tutorial', '');
  if (estado !== 'pendente' && estado !== 'andamento') return null;
  const feitos = tutorialFeitos();
  const itens = PASSOS.filter((p) => p.id !== 'inicio' && p.id !== 'fim');
  const proximo = itens.find((p) => !feitos.has(p.id));
  const n = itens.filter((p) => feitos.has(p.id)).length;
  return (
    <div className="card tut-cartao">
      <div className="card-head">
        <MarcaT size={22} />
        <h3 className="grow">Primeiros passos <span className="small muted">· {n} de {itens.length}</span></h3>
        <button className="btn ghost sm" onClick={() => definirTutorial('dispensado')}>Dispensar</button>
        <button className="btn primary sm" onClick={() => props.abrir(proximo?.id)}>{n ? 'Continuar' : 'Começar'}</button>
      </div>
      <div className="tut-checklist">
        {itens.map((p) => (
          <button key={p.id} className={feitos.has(p.id) ? 'feito' : ''} onClick={() => props.abrir(p.id)}>
            <span className="tut-bola">{feitos.has(p.id) ? '✓' : ''}</span>{p.titulo}
          </button>
        ))}
      </div>
    </div>
  );
}
