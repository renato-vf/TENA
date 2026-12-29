// Configurações: tudo o que dá para personalizar na planilha.
// Organizadas como os Ajustes do celular: grupos com título e linhas (o que é à esquerda, o controle à direita).
// Tudo salva sozinho, na hora (sem botões "Salvar" espalhados).
import { useEffect, useState, type ReactNode } from 'react';
import {
  ArrowDown, ArrowDownLeft, ArrowUp, ArrowUpRight, ChevronRight, Gauge, Landmark, Lock, Palette, Pencil, Plus, Rows3, Scale, Settings2, ShieldCheck, Tags, Trash2, Unlock,
} from 'lucide-react';
import { store, useStore } from '../db/store';
import {
  ajustarSaldo, arquivarConta, contas, excluirCategoria, excluirConta, excluirSecao, moverSecao, salvarCategoria, salvarConta,
  salvarSecao, secoes, setPreferencias, usoDaConta, usoDaSecao,
} from '../db/ops';
import { gastosPorCategoria, livreParaGastar, saldoHoje } from '../db/calc';
import { definirSenha, planilhaAnterior, restaurarAnterior, salvarComo, suportaArquivoDireto } from '../db/file';
import { abertura, definirAbertura, MODO_APARELHO, NESTE, type NoAparelho } from '../db/aparelho';
import { cryptoDisponivel } from '../db/crypto';
import type { Categoria, Conta, Secao, Tipo } from '../db/types';
import { CopiasSeguranca } from './Copias';
import { CampoTexto, ColorPicker, CORES, EscolhaDaLetra, Field, Grupo, Linha, Modal, Money, MoneyInput, SeloSalvo, Seg, Switch, useSalvo } from '../ui/kit';
import { NOMES_CORES } from '../ui/cores';
import { useCelular } from '../ui/celular';
import { antesDeEntrar, useDaTela, useVoltar } from '../ui/voltar';
import { VERSAO } from '../lib/versao';
import { confirmar, escolher, pedirEnvio, pedirSenha, toast } from '../ui/servicos';
import { comValores, Vlr } from '../ui/privado';
import { currentYm, fmtBRL, fmtDate, fmtTime, plural, todayISO } from '../lib/format';

type Aba = 'geral' | 'aparencia' | 'secoes' | 'categorias' | 'contas' | 'gastar' | 'seguranca';
let ultimaAba: Aba = 'geral';

const ABAS: { id: Aba; rotulo: string; icone: ReactNode }[] = [
  { id: 'geral', rotulo: 'Geral', icone: <Settings2 size={16} /> },
  { id: 'aparencia', rotulo: 'Aparência', icone: <Palette size={16} /> },
  { id: 'secoes', rotulo: 'Seções do mês', icone: <Rows3 size={16} /> },
  { id: 'categorias', rotulo: 'Categorias', icone: <Tags size={16} /> },
  { id: 'contas', rotulo: 'Contas bancárias', icone: <Landmark size={16} /> },
  { id: 'gastar', rotulo: 'Quanto posso gastar', icone: <Gauge size={16} /> },
  { id: 'seguranca', rotulo: 'Senha e arquivo', icone: <ShieldCheck size={16} /> },
];

/** Celular: a lista das partes, como nos Ajustes do iPhone; cada uma abre na própria tela. */
function ListaDeAjustes({ abrir }: { abrir: (a: Aba) => void }) {
  const conta = (sql: string) => Number(store.value(sql)) || 0;
  const letra = { normal: 'normal', grande: 'grande', enorme: 'muito grande' }[store.meta('fonte')] ?? 'normal';
  const tema = { sistema: 'Automático', claro: 'Claro', escuro: 'Escuro' }[store.meta('tema')] ?? 'Automático';
  const margem = Number(store.meta('margem')) || 0;
  const agora: Record<Aba, string> = {
    geral: store.meta('nome'),
    aparencia: `${tema}, letra ${letra}`,
    secoes: plural(secoes().length, 'seção', 'seções'),
    categorias: plural(conta('SELECT count(*) FROM categorias'), 'categoria', 'categorias'),
    contas: plural(contas().length, 'conta', 'contas'),
    gastar: margem ? `Margem de ${fmtBRL(margem)}` : 'Sem margem',
    seguranca: store.crypto ? 'Com senha' : 'Sem senha',
  };
  const grupos: Aba[][] = [['geral', 'aparencia'], ['secoes', 'categorias', 'contas', 'gastar'], ['seguranca']];
  return (
    <div className="ajustes cfg-lista">
      {grupos.map((g) => (
        <div className="grupo-corpo" key={g[0]}>
          {g.map((id) => {
            const a = ABAS.find((x) => x.id === id)!;
            return (
              <button key={id} className="cfg-item" onClick={() => abrir(id)}>
                <span className="cfg-item-ic">{a.icone}</span>
                <span className="cfg-item-txt">
                  <b>{a.rotulo}</b>
                  <span className="ellipsis">{comValores(agora[id])}</span>
                </span>
                <ChevronRight size={18} aria-hidden />
              </button>
            );
          })}
        </div>
      ))}
      <p className="cfg-versao">Trifena, versão {VERSAO}</p>
    </div>
  );
}

export function ConfigScreen() {
  useStore();
  const celular = useCelular();
  const [escolhida, setEscolhida] = useDaTela<Aba | null>('cfg-aba', celular ? null : ultimaAba);
  const aba = escolhida ?? (celular ? null : ultimaAba);
  const setAba = (a: Aba) => {
    ultimaAba = a;
    setEscolhida(a);
  };
  useVoltar(celular && aba !== null, () => setEscolhida(null));
  const painel = aba && (
    <div className="ajustes" role={celular ? undefined : 'tabpanel'} id="cfg-painel" aria-labelledby={celular ? undefined : `cfg-aba-${aba}`} key={aba}>
      {aba === 'geral' && <Geral />}
      {aba === 'aparencia' && <Aparencia />}
      {aba === 'secoes' && <Secoes />}
      {aba === 'categorias' && <Categorias />}
      {aba === 'contas' && <Contas />}
      {aba === 'gastar' && <Gastar />}
      {aba === 'seguranca' && <Seguranca />}
    </div>
  );
  if (celular) {
    return (
      <div className="content config" key={aba ?? 'lista'}>
        <div className="page-head">
          <div>
            <h1>{aba ? ABAS.find((a) => a.id === aba)!.rotulo : 'Configurações'}</h1>
            {!aba && <p className="sub">Tudo salva sozinho, na hora em que você muda.</p>}
          </div>
        </div>
        {painel || <ListaDeAjustes abrir={(a) => { antesDeEntrar(); setAba(a); }} />}
      </div>
    );
  }
  return (
    <div className="content config">
      <div className="page-head">
        <div>
          <h1>Configurações</h1>
          <p className="sub">Ficam salvas dentro desta planilha, na hora em que você muda.</p>
        </div>
      </div>
      <div
        className="cfg-abas tabs"
        role="tablist"
        aria-label="Partes das configurações"
        onKeyDown={(e) => {
          // Teclado como em abas de verdade: setas andam entre as abas; Home e End vão às pontas.
          const i = ABAS.findIndex((a) => a.id === aba);
          const destino = e.key === 'ArrowRight' ? (i + 1) % ABAS.length : e.key === 'ArrowLeft' ? (i - 1 + ABAS.length) % ABAS.length : e.key === 'Home' ? 0 : e.key === 'End' ? ABAS.length - 1 : -1;
          if (destino < 0) return;
          e.preventDefault();
          setAba(ABAS[destino].id);
          const bt = document.getElementById(`cfg-aba-${ABAS[destino].id}`);
          bt?.focus();
          bt?.scrollIntoView?.({ inline: 'nearest', block: 'nearest', behavior: 'smooth' });
        }}
      >
        {ABAS.map((a) => (
          <button
            key={a.id}
            id={`cfg-aba-${a.id}`}
            role="tab"
            aria-selected={aba === a.id}
            aria-controls="cfg-painel"
            tabIndex={aba === a.id ? 0 : -1}
            className={aba === a.id ? 'on' : ''}
            onClick={(e) => {
              setAba(a.id);
              e.currentTarget.scrollIntoView?.({ inline: 'nearest', block: 'nearest', behavior: 'smooth' });
            }}
          >
            {a.icone}
            {a.rotulo}
          </button>
        ))}
      </div>
      {painel}
    </div>
  );
}

function Geral() {
  const lancamentos = Number(store.value("SELECT count(*) FROM lancamentos WHERE status <> 'cancelado'"));
  const criada = store.meta('criado_em');
  const [comeco, setComeco] = useState(abertura);
  return (
    <>
      <Grupo titulo="Planilha">
        <Linha rotulo="Nome da planilha" dica="Aparece no alto da tela e no extrato." htmlFor="cg-nome">
          <CampoTexto id="cg-nome" valor={store.meta('nome')} padrao="Minhas finanças" onSalvar={(v) => setPreferencias({ nome: v })} largura="min(20rem, 100%)" />
        </Linha>
        <Linha rotulo="Seu nome" dica="Usado na saudação do Início e no extrato." htmlFor="cg-dono">
          <CampoTexto id="cg-dono" valor={store.meta('dono')} placeholder="Opcional" onSalvar={(v) => setPreferencias({ dono: v })} largura="min(20rem, 100%)" />
        </Linha>
      </Grupo>
      <Grupo titulo="Abertura">
        {MODO_APARELHO && (
          <Linha rotulo="Ao abrir o Trifena" dica={`Pela tela inicial, você escolhe o que abrir. Vale só ${NESTE}.`}>
            <Seg value={comeco} onChange={(v) => { definirAbertura(v); setComeco(v); }} options={[{ value: 'inicial', label: 'Tela inicial' }, { value: 'planilha', label: 'Última planilha' }]} />
          </Linha>
        )}
        <Linha rotulo="Ao abrir a planilha" dica="A primeira tela que aparece.">
          <Seg value={store.meta('tela_inicial')} onChange={(v) => setPreferencias({ tela_inicial: v })} options={[{ value: 'inicio', label: 'Início' }, { value: 'mes', label: 'Mês' }, { value: 'extrato', label: 'Extrato' }, { value: 'cartoes', label: 'Cartões' }]} />
        </Linha>
      </Grupo>
      <Grupo titulo="Sobre esta planilha">
        <div className="cfg-numeros">
          <div><span>Criada em</span><b>{criada ? fmtDate(criada.slice(0, 10)) : '—'}</b></div>
          <div><span>Começa em</span><b>{fmtDate(store.meta('data_inicio')) || '—'}</b></div>
          <div><span>Lançamentos guardados</span><b className="num dia">{lancamentos.toLocaleString('pt-BR')}</b></div>
          <div><span>Arquivo</span><b className="ellipsis" title={store.file.fileName}>{store.file.fileName}</b></div>
        </div>
      </Grupo>
    </>
  );
}

function Aparencia() {
  const celular = useCelular();
  const pref = (k: string) => store.meta(k);
  const set = (k: string, v: string) => setPreferencias({ [k]: v });
  const destaque = (pref('destaque') || CORES[0]).toLowerCase();
  return (
    <>
      <Grupo titulo="Visual">
        <Linha rotulo="Tema" dica="Automático acompanha o modo claro ou escuro do aparelho.">
          <Seg value={pref('tema')} onChange={(v) => set('tema', v)} options={[{ value: 'sistema', label: 'Automático' }, { value: 'claro', label: 'Claro' }, { value: 'escuro', label: 'Escuro' }]} />
        </Linha>
        <Linha rotulo="Cor de destaque" dica={<><b>{NOMES_CORES[destaque] ?? `Cor personalizada (${destaque})`}</b>. Muda os botões, {celular ? 'o menu, o painel do Início e os gráficos' : 'a barra do lado, o painel do Início, os gráficos e o fundo'}.</>} empilhar>
          <ColorPicker rotulo="Cor de destaque" livre value={destaque} onChange={(c) => setPreferencias({ destaque: c, destaque_escolhido: '1' })} />
        </Linha>
        <Linha rotulo="Tamanho da letra" dica="Letra maior ajuda quem enxerga com dificuldade.">
          <EscolhaDaLetra value={pref('fonte')} onChange={(v) => set('fonte', v)} />
        </Linha>
      </Grupo>
      <Grupo titulo="Jeito de usar">
        <Linha rotulo="Modo de uso" dica="O simples mostra só Início, Mês, Extrato e Configurações, sem categorias na tela do mês.">
          <Seg value={pref('modo')} onChange={(v) => set('modo', v)} options={[{ value: 'completo', label: 'Completo' }, { value: 'simples', label: 'Simples' }]} />
        </Linha>
      </Grupo>
    </>
  );
}

/** No celular, remover fica dentro da janela de edição (tocar na linha abre), e as listas ficam sem uma fileira de ícones. */
function BotaoRemover({ fn }: { fn?: () => void }) {
  if (!fn) return null;
  return <button className="btn ghost" onClick={fn}><Trash2 size={16} />Remover</button>;
}

function SecaoDialog({ secao, onClose, onRemover }: { secao: Partial<Secao>; onClose: () => void; onRemover?: () => void }) {
  const [nome, setNome] = useState(secao.nome ?? '');
  const [tipo, setTipo] = useState<Tipo>(secao.tipo ?? 'saida');
  const [cor, setCor] = useState(secao.cor ?? CORES[0]);
  const usada = secao.id ? usoDaSecao(secao.id) > 0 : false;
  return (
    <Modal
      titulo={secao.id ? 'Editar seção' : 'Nova seção'}
      onClose={onClose}
      rodape={<><BotaoRemover fn={onRemover} /><button className="btn" onClick={onClose}>Cancelar</button><button className="btn primary" onClick={() => { if (!nome.trim()) return; salvarSecao({ id: secao.id, nome, tipo, cor }); onClose(); }}>Salvar</button></>}
    >
      <Field label="Nome" htmlFor="sd-nome"><input id="sd-nome" className="input" autoFocus value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Ex.: Cartões, Casa, Carro, Investimentos" /></Field>
      <Field label="Tipo" hint={usada ? 'Esta seção já tem lançamentos; mudar o tipo inverte o sinal deles.' : undefined}>
        <Seg value={tipo} onChange={setTipo} options={[{ value: 'entrada', label: 'Dinheiro que entra' }, { value: 'saida', label: 'Dinheiro que sai' }]} />
      </Field>
      <Field label="Cor"><ColorPicker value={cor} onChange={setCor} /></Field>
    </Modal>
  );
}

const SECAO_SISTEMA: Record<string, string> = {
  cartoes: 'recebe as faturas dos cartões',
  financiamentos: 'recebe as parcelas dos financiamentos',
  metas: 'recebe o que você guarda nas metas',
};

function Secoes() {
  const celular = useCelular();
  const [editar, setEditar] = useState<Partial<Secao> | null>(null);
  const lista = secoes();
  const qtd = new Map(
    store.all<{ id: number; n: number }>("SELECT secao_id AS id, count(*) AS n FROM lancamentos WHERE status <> 'cancelado' GROUP BY secao_id").map((r) => [r.id, r.n]),
  );
  const remover = async (s: Secao) => {
    const uso = usoDaSecao(s.id);
    if (!uso) {
      if (await confirmar({ titulo: `Remover "${s.nome}"?`, mensagem: 'A seção está vazia.', confirmar: 'Remover', perigo: true })) excluirSecao(s.id, null);
      return;
    }
    const destinos = lista.filter((x) => x.id !== s.id && x.tipo === s.tipo);
    if (!destinos.length) {
      toast(`Crie outra seção de ${s.tipo === 'entrada' ? 'entrada' : 'saída'} para receber os lançamentos antes de remover esta.`, 'erro');
      return;
    }
    const destino = await escolher<number>({
      titulo: `Remover "${s.nome}"`,
      mensagem: `Ela tem ${plural(uso, 'lançamento', 'lançamentos')}. Para qual seção eles vão?`,
      opcoes: destinos.map((d) => ({ valor: d.id, rotulo: d.nome })),
    });
    if (destino) excluirSecao(s.id, destino);
  };
  return (
    <>
      <Grupo
        titulo={celular ? undefined : 'Seções do mês'}
        descricao="São os blocos da tela do mês, como as tabelas de uma planilha. A ordem daqui é a ordem na tela."
        acao={<button className="btn sm" onClick={() => setEditar({})}><Plus size={15} /> Nova seção</button>}
      >
        <ul className="lista-aj">
          {lista.map((s, i) => {
            const n = qtd.get(s.id) ?? 0;
            return (
              <li key={s.id}>
                <span className="lista-aj-cor" style={{ background: s.cor }} aria-hidden />
                <button className="lista-aj-info" onClick={() => setEditar(s)} title="Editar a seção">
                  <span className="lista-aj-nome">{s.nome}</span>
                  <span className="lista-aj-meta">
                    {s.tipo === 'entrada' ? <ArrowDownLeft size={14} className="pos" aria-hidden /> : <ArrowUpRight size={14} className="neg" aria-hidden />}
                    {celular ? (s.tipo === 'entrada' ? 'Entra' : 'Sai') : s.tipo === 'entrada' ? 'Dinheiro que entra' : 'Dinheiro que sai'}
                    {' · '}
                    {s.sistema ? (celular ? 'automática' : `automática: ${SECAO_SISTEMA[s.sistema] ?? 'usada pelo Trifena'}`) : n ? plural(n, 'lançamento', 'lançamentos') : 'vazia'}
                  </span>
                </button>
                <div className="lista-aj-acoes">
                  <button className="icon-btn sm" disabled={i === 0} onClick={() => moverSecao(s.id, -1)} aria-label={`Subir ${s.nome}`} title="Subir"><ArrowUp size={celular ? 19 : 15} /></button>
                  <button className="icon-btn sm" disabled={i === lista.length - 1} onClick={() => moverSecao(s.id, 1)} aria-label={`Descer ${s.nome}`} title="Descer"><ArrowDown size={celular ? 19 : 15} /></button>
                  {!celular && <button className="icon-btn sm" onClick={() => setEditar(s)} aria-label={`Editar ${s.nome}`} title="Editar"><Pencil size={15} /></button>}
                  {!celular && (s.sistema ? (
                    <span className="icon-btn sm fantasma" aria-hidden />
                  ) : (
                    <button className="icon-btn sm perigo" onClick={() => remover(s)} aria-label={`Remover ${s.nome}`} title="Remover"><Trash2 size={15} /></button>
                  ))}
                </div>
              </li>
            );
          })}
        </ul>
      </Grupo>
      {editar && (
        <SecaoDialog
          secao={editar}
          onClose={() => setEditar(null)}
          onRemover={celular && editar.id && !editar.sistema ? () => { setEditar(null); void remover(editar as Secao); } : undefined}
        />
      )}
    </>
  );
}

function CategoriaDialog({ cat, onClose, onRemover }: { cat: Partial<Categoria>; onClose: () => void; onRemover?: () => void }) {
  const [nome, setNome] = useState(cat.nome ?? '');
  const [tipo, setTipo] = useState<Tipo>(cat.tipo ?? 'saida');
  const [cor, setCor] = useState(cat.cor ?? CORES[0]);
  const [icone, setIcone] = useState(cat.icone ?? '');
  const [limite, setLimite] = useState<number | null>(cat.limite_mensal ?? null);
  return (
    <Modal
      titulo={cat.id ? 'Editar categoria' : 'Nova categoria'}
      onClose={onClose}
      rodape={<><BotaoRemover fn={onRemover} /><button className="btn" onClick={onClose}>Cancelar</button><button className="btn primary" onClick={() => { if (!nome.trim()) return; salvarCategoria({ id: cat.id, nome, tipo, cor, icone: icone.trim().slice(0, 4), limite_mensal: tipo === 'saida' && limite ? limite : null }); onClose(); }}>Salvar</button></>}
    >
      <div className="form-grid">
        <Field label="Nome" htmlFor="cd-nome"><input id="cd-nome" className="input" autoFocus value={nome} onChange={(e) => setNome(e.target.value)} /></Field>
        <Field label="Ícone (emoji, opcional)" htmlFor="cd-ic"><input id="cd-ic" className="input" value={icone} onChange={(e) => setIcone(e.target.value)} placeholder="🛒" /></Field>
        <Field label="Tipo" className="full"><Seg value={tipo} onChange={setTipo} options={[{ value: 'entrada', label: 'Entrada' }, { value: 'saida', label: 'Saída' }]} /></Field>
        {tipo === 'saida' && (
          <Field label="Limite por mês (opcional)" hint="O app avisa quando o gasto passar do limite." className="full" htmlFor="cd-lim">
            <MoneyInput id="cd-lim" value={limite} onChange={setLimite} placeholder="sem limite" />
          </Field>
        )}
        <Field label="Cor" className="full"><ColorPicker value={cor} onChange={setCor} /></Field>
      </div>
    </Modal>
  );
}

function Categorias() {
  const celular = useCelular();
  const [editar, setEditar] = useState<Partial<Categoria> | null>(null);
  const lista = store.all<Categoria>('SELECT * FROM categorias ORDER BY tipo, ordem, nome');
  const gastos = new Map(gastosPorCategoria(currentYm()).map((g) => [g.id, g]));
  const qtd = new Map(
    store.all<{ id: number; n: number }>("SELECT categoria_id AS id, count(*) AS n FROM lancamentos WHERE status <> 'cancelado' AND categoria_id IS NOT NULL GROUP BY categoria_id").map((r) => [r.id, r.n]),
  );
  const remover = async (c: Categoria) => {
    if (await confirmar({ titulo: `Remover "${c.nome}"?`, mensagem: 'Os lançamentos com essa categoria ficam sem categoria.', confirmar: 'Remover', perigo: true })) excluirCategoria(c.id);
  };
  const grupo = (tipo: Tipo, titulo: string, descricao: string) => (
    <Grupo titulo={titulo} descricao={descricao} acao={<button className="btn sm" onClick={() => setEditar({ tipo })}><Plus size={15} /> Nova</button>}>
      <ul className="lista-aj">
        {lista.filter((c) => c.tipo === tipo).map((c) => {
          const g = gastos.get(c.id);
          const gasto = g?.comprometido ?? 0;
          const limite = c.limite_mensal ?? 0;
          const pct = limite ? Math.min(100, Math.round((gasto / limite) * 100)) : null;
          const meta =
            tipo === 'entrada'
              ? qtd.get(c.id) ? plural(qtd.get(c.id)!, 'lançamento', 'lançamentos') : 'sem lançamentos'
              : limite
                ? comValores(`${fmtBRL(gasto)} de ${fmtBRL(limite)} neste mês`)
                : gasto
                  ? comValores(`${fmtBRL(gasto)} neste mês · sem limite`)
                  : 'nada neste mês · sem limite';
          return (
            <li key={c.id}>
              <span className="lista-aj-cor" style={{ background: c.cor }} aria-hidden />
              <button className="lista-aj-info" onClick={() => setEditar(c)} title="Editar a categoria">
                <span className="lista-aj-nome">{c.icone} {c.nome}</span>
                <span className={`lista-aj-meta ${limite && gasto > limite ? 'neg' : ''}`}>{meta}</span>
                {pct !== null && (
                  <span className="lista-aj-barra" aria-hidden>
                    <span className={gasto > limite ? 'passou' : pct >= 85 ? 'perto' : ''} style={{ width: `${pct}%` }} />
                  </span>
                )}
              </button>
              {celular ? <ChevronRight size={18} className="lista-aj-seta" aria-hidden /> : (
                <div className="lista-aj-acoes">
                  <button className="icon-btn sm" onClick={() => setEditar(c)} aria-label={`Editar ${c.nome}`} title="Editar"><Pencil size={15} /></button>
                  <button className="icon-btn sm perigo" onClick={() => void remover(c)} aria-label={`Remover ${c.nome}`} title="Remover"><Trash2 size={15} /></button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </Grupo>
  );
  return (
    <>
      <p className="cfg-intro">Categorias dizem para que é o dinheiro. Elas alimentam os gráficos e os limites de gasto. Usar é opcional.</p>
      <div className="cfg-colunas">
        {grupo('saida', 'Saídas', 'Para onde vai o dinheiro. Dê um limite por mês às que quiser controlar.')}
        {grupo('entrada', 'Entradas', 'De onde vem o dinheiro.')}
      </div>
      {editar && (
        <CategoriaDialog
          cat={editar}
          onClose={() => setEditar(null)}
          onRemover={celular && editar.id ? () => { setEditar(null); void remover(editar as Categoria); } : undefined}
        />
      )}
    </>
  );
}

function ContaDialog({ conta, onClose, onRemover }: { conta: Partial<Conta>; onClose: () => void; onRemover?: () => void }) {
  const [nome, setNome] = useState(conta.nome ?? '');
  const [tipo, setTipo] = useState(conta.tipo ?? 'corrente');
  const [saldo, setSaldo] = useState<number | null>(conta.saldo_inicial ?? 0);
  const [data, setData] = useState(conta.data_inicial ?? todayISO());
  const [cor, setCor] = useState(conta.cor ?? CORES[0]);
  return (
    <Modal
      titulo={conta.id ? 'Editar conta' : 'Nova conta'}
      onClose={onClose}
      rodape={<><BotaoRemover fn={onRemover} /><button className="btn" onClick={onClose}>Cancelar</button><button className="btn primary" onClick={() => { if (!nome.trim()) return; salvarConta({ id: conta.id, nome, tipo, saldo_inicial: saldo ?? 0, data_inicial: data, cor }); onClose(); }}>Salvar</button></>}
    >
      <div className="form-grid">
        <Field label="Nome" htmlFor="ct-nome"><input id="ct-nome" className="input" autoFocus value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Ex.: Nubank, Carteira" /></Field>
        <Field label="Tipo" htmlFor="ct-tipo">
          <select id="ct-tipo" className="input" value={tipo} onChange={(e) => setTipo(e.target.value)}>
            <option value="corrente">Conta corrente</option>
            <option value="poupanca">Poupança</option>
            <option value="carteira">Dinheiro na carteira</option>
            <option value="investimento">Investimento</option>
            <option value="outro">Outro</option>
          </select>
        </Field>
        <Field label="Saldo inicial" htmlFor="ct-saldo"><MoneyInput id="ct-saldo" value={saldo} onChange={setSaldo} /></Field>
        <Field label="Na data" hint="O saldo que a conta tinha nesse dia." htmlFor="ct-data"><input id="ct-data" type="date" className="input" value={data} onChange={(e) => setData(e.target.value)} /></Field>
        <Field label="Cor" className="full"><ColorPicker value={cor} onChange={setCor} /></Field>
      </div>
    </Modal>
  );
}

export function ConferirSaldo({ conta, onClose }: { conta: Conta; onClose: () => void }) {
  const calculado = saldoHoje(conta.id);
  const [real, setReal] = useState<number | null>(null);
  const dif = real === null ? 0 : real - calculado;
  return (
    <Modal
      titulo={`Conferir saldo — ${conta.nome}`}
      onClose={onClose}
      rodape={
        <>
          <button className="btn" onClick={onClose}>Fechar</button>
          <button className="btn primary" disabled={real === null || dif === 0} onClick={() => { ajustarSaldo(conta.id, dif); toast('Ajuste lançado. O saldo agora bate com o banco.'); onClose(); }}>
            Lançar ajuste de <Vlr v={Math.abs(dif)} />
          </button>
        </>
      }
    >
      <p>Pelo Trifena, esta conta tem hoje <b><Money v={calculado} /></b>.</p>
      <Field label="Quanto o app do banco mostra agora?" htmlFor="cs-real"><MoneyInput id="cs-real" autoFocus value={real} onChange={setReal} /></Field>
      {real !== null && (
        dif === 0 ? <div className="alerta info small">Tudo certo: os saldos batem.</div> : (
          <div className="alerta small">
            <Scale size={16} />
            <span>
              Diferença de <b><Vlr v={dif} /></b>. Pode ser algo que não foi lançado ou marcado como pago. Revise o mês, ou lance um ajuste para igualar.
            </span>
          </div>
        )
      )}
    </Modal>
  );
}

const TIPO_CONTA: Record<string, string> = {
  corrente: 'Conta corrente',
  poupanca: 'Poupança',
  carteira: 'Dinheiro na carteira',
  investimento: 'Investimento',
  outro: 'Outra conta',
};

function Contas() {
  const celular = useCelular();
  const [editar, setEditar] = useState<Partial<Conta> | null>(null);
  const [conferir, setConferir] = useState<Conta | null>(null);
  const lista = contas(true);
  const remover = async (c: Conta) => {
    const uso = usoDaConta(c.id);
    if (!uso) {
      if (await confirmar({ titulo: `Remover "${c.nome}"?`, mensagem: 'A conta não tem lançamentos.', confirmar: 'Remover', perigo: true })) excluirConta(c.id, null);
      return;
    }
    const outras = lista.filter((x) => x.id !== c.id && x.ativa);
    const r = await escolher<string>({
      titulo: `Remover "${c.nome}"`,
      mensagem: `Ela tem ${plural(uso, 'lançamento', 'lançamentos')}.`,
      opcoes: [
        { valor: 'arquivar', rotulo: c.ativa ? 'Arquivar' : 'Reativar', descricao: c.ativa ? 'Some das telas e do saldo, mas o histórico fica guardado.' : 'Volta a contar no saldo.' },
        ...outras.map((o) => ({ valor: String(o.id), rotulo: `Mover lançamentos para ${o.nome} e apagar`, perigo: true })),
      ],
    });
    if (r === 'arquivar') arquivarConta(c.id, !c.ativa);
    else if (r) excluirConta(c.id, Number(r));
  };
  return (
    <>
      <Grupo
        titulo={celular ? undefined : 'Contas'}
        descricao="Cada conta começa com um saldo numa data. Daí em diante, o saldo segue o que você marca como pago e recebido."
        acao={<button className="btn sm" onClick={() => setEditar({})}><Plus size={15} /> Nova conta</button>}
      >
        <ul className="lista-aj">
          {lista.map((c) => {
            const fora = c.tipo === 'poupanca' || c.tipo === 'investimento';
            return (
              <li key={c.id} className={`com-valor ${c.ativa ? '' : 'arquivada'}`}>
                <span className="lista-aj-cor" style={{ background: c.cor }} aria-hidden />
                <button className="lista-aj-info" onClick={() => setEditar(c)} title="Editar a conta">
                  <span className="lista-aj-nome">{c.nome}{!c.ativa && <span className="tag">arquivada</span>}</span>
                  <span className="lista-aj-meta">
                    {TIPO_CONTA[c.tipo] ?? 'Conta'} · começou com <span style={{ whiteSpace: 'nowrap' }}><Vlr v={c.saldo_inicial} /></span> em {fmtDate(c.data_inicial)}
                    {fora && c.ativa ? ' · fica fora do "quanto posso gastar"' : ''}
                  </span>
                </button>
                <span className="lista-aj-valor"><Money v={saldoHoje(c.id)} /><small>hoje</small></span>
                <div className="lista-aj-acoes">
                  {c.ativa ? <button className="btn sm" onClick={() => setConferir(c)} title="Comparar com o app do banco e acertar a diferença"><Scale size={14} />Conferir</button> : null}
                  {!celular && <button className="icon-btn sm" onClick={() => setEditar(c)} aria-label={`Editar ${c.nome}`} title="Editar"><Pencil size={15} /></button>}
                  {!celular && <button className="icon-btn sm perigo" onClick={() => void remover(c)} aria-label={`Remover ${c.nome}`} title="Remover ou arquivar"><Trash2 size={15} /></button>}
                </div>
              </li>
            );
          })}
        </ul>
      </Grupo>
      {editar && (
        <ContaDialog
          conta={editar}
          onClose={() => setEditar(null)}
          onRemover={celular && editar.id ? () => { setEditar(null); void remover(editar as Conta); } : undefined}
        />
      )}
      {conferir && <ConferirSaldo conta={conferir} onClose={() => setConferir(null)} />}
    </>
  );
}

function Gastar() {
  const [margem, setMargem] = useState<number | null>(Number(store.meta('margem')) || 0);
  const [salvo, marcar] = useSalvo();
  const conservador = store.meta('conservador') === '1';
  const l = livreParaGastar(currentYm());
  const salvarMargem = () => {
    const v = String(Math.max(0, margem ?? 0));
    if (v === (store.meta('margem') || '0')) return;
    setPreferencias({ margem: v });
    marcar();
  };
  return (
    <>
      <Grupo titulo="Como fica agora" descricao="Com os ajustes abaixo, é isto que aparece no Início e no Extrato. Mude e veja o resultado na hora.">
        <div className="cfg-numeros destaque">
          <div><span>Livre para gastar até o fim do mês</span><b className="num"><Money v={l.livre} /></b></div>
          <div><span>Por dia, nos {plural(l.dias, 'dia', 'dias')} que faltam</span><b className="num"><Money v={l.porDia} /></b></div>
          {l.minimo && <div><span>Menor saldo previsto, em {fmtDate(l.minimo.data).slice(0, 5)}</span><b className="num"><Money v={l.minimo.saldo} /></b></div>}
        </div>
      </Grupo>
      <Grupo
        titulo="Como calcular"
        descricao={<>O valor livre é o <b>menor saldo previsto</b> entre hoje e o fim do mês, já contando o que vai entrar e sair. Assim a conta não fica negativa em nenhum dia.{l.contasFora.length ? ` Ficam de fora: ${l.contasFora.join(', ')}.` : ''}</>}
      >
        <Linha rotulo="Margem de segurança" dica="Um valor que você quer manter sempre na conta, para imprevistos." htmlFor="g-margem">
          <div className="campo-salva" style={{ width: 'min(11rem, 100%)' }} onBlur={salvarMargem}>
            <MoneyInput id="g-margem" value={margem} onChange={setMargem} onEnter={salvarMargem} />
            <SeloSalvo visivel={salvo} />
          </div>
        </Linha>
        <Linha rotulo="Modo conservador" dica="Só conta o dinheiro que já entrou. Bom para renda variável (cachês, comissões) que pode atrasar.">
          <Switch on={conservador} onChange={(v) => setPreferencias({ conservador: v ? '1' : '0' })} label="Modo conservador" />
        </Linha>
      </Grupo>
    </>
  );
}

/** No celular: onde a planilha fica e a planilha anterior (de antes da última troca), que dá para restaurar. */
function ArquivoNoAparelho() {
  useStore();
  const [anterior, setAnterior] = useState<NoAparelho | undefined>();
  const versao = store.version;
  useEffect(() => {
    void planilhaAnterior().then(setAnterior);
  }, [versao]);
  const nomeDe = (n: string) => n.replace(/\.(tena|compasso)$/i, '');
  const data = (ms: number) => {
    const d = new Date(ms);
    const p = (n: number) => String(n).padStart(2, '0');
    return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()} às ${fmtTime(d)}`;
  };
  return (
    <Grupo titulo="Arquivo">
      <Linha
        rotulo={`${nomeDe(store.file.fileName)}, guardada ${NESTE}`}
        dica={`Salva sozinha a cada mudança${store.lastSavedAt ? ` (a última às ${fmtTime(store.lastSavedAt)})` : ''}. Fica dentro do app: apagar o ícone do Trifena apaga a planilha junto.`}
      >
        <button className="btn sm" onClick={() => pedirEnvio()}>Enviar cópia…</button>
      </Linha>
      {anterior && (
        <Linha rotulo={`Planilha anterior: ${nomeDe(anterior.nome)}`} dica={`Estava aqui até ser substituída. Última mudança nela em ${data(anterior.quando)}. Restaurar troca as duas de lugar.`}>
          <button
            className="btn sm"
            onClick={async () => {
              const ok = await confirmar({
                titulo: `Voltar para "${nomeDe(anterior.nome)}"?`,
                mensagem: `A planilha aberta agora passa a ser a anterior, então dá para trocar de volta depois.`,
                confirmar: 'Restaurar',
              });
              if (ok && (await restaurarAnterior())) toast('Planilha anterior restaurada.');
            }}
          >
            Restaurar
          </button>
        </Linha>
      )}
    </Grupo>
  );
}

function Seguranca() {
  const protegido = !!store.crypto;
  const autosave = store.meta('autosave') !== '0';
  const salvoInfo = store.lastSavedAt ? `Salvo às ${fmtTime(store.lastSavedAt)}.` : store.file.handle ? 'Aberto deste computador.' : 'Ainda não foi salvo.';
  return (
    <>
      <Grupo titulo="Senha" icone={protegido ? <Lock size={17} /> : <Unlock size={17} />}>
        {!cryptoDisponivel() ? (
          <Linha rotulo="Indisponível neste navegador" dica="Para proteger com senha, use o Chrome, o Edge ou o Firefox atualizados." />
        ) : (
          <Linha
            rotulo={protegido ? 'Protegida com senha' : 'Sem senha'}
            dica={
              MODO_APARELHO
                ? <>Com senha, a planilha é criptografada, aqui e nas cópias enviadas: no Google Drive ou no WhatsApp, ninguém lê os dados sem ela. O Trifena pede a senha toda vez que abre. <b>Não existe recuperação</b>: esquecendo a senha, a planilha não abre mais.</>
                : <>Com senha, o arquivo inteiro é criptografado: se o pendrive se perder, ou no Google Drive, ninguém lê os dados sem ela. <b>Não existe recuperação</b>: esquecendo a senha, o arquivo não abre mais.</>
            }
          >
            <button
              className="btn sm"
              onClick={async () => {
                const s = await pedirSenha({ titulo: protegido ? 'Nova senha' : 'Proteger com senha', mensagem: 'Escolha uma senha que você vai lembrar.', repetir: true });
                if (!s) return;
                await definirSenha(s);
                toast(MODO_APARELHO ? `Senha definida. Ela já protege a planilha guardada ${NESTE} e as cópias enviadas.` : 'Senha definida. Salve o arquivo para aplicar.');
              }}
            >
              <Lock size={15} /> {protegido ? 'Trocar a senha' : 'Proteger com senha'}
            </button>
            {protegido && (
              <button
                className="btn sm ghost"
                onClick={async () => {
                  if (await confirmar({ titulo: 'Remover a senha?', mensagem: 'O arquivo passa a abrir sem senha depois que você salvar.', confirmar: 'Remover senha' })) {
                    await definirSenha(null);
                    toast(MODO_APARELHO ? 'Senha removida.' : 'Senha removida. Salve o arquivo para aplicar.');
                  }
                }}
              >
                Remover senha
              </button>
            )}
          </Linha>
        )}
      </Grupo>
      {MODO_APARELHO ? <ArquivoNoAparelho /> : (
      <Grupo titulo="Arquivo">
        <Linha rotulo={store.file.fileName} dica={salvoInfo}>
          <button className="btn sm" onClick={() => void salvarComo()}>Salvar como…</button>
        </Linha>
        {suportaArquivoDireto ? (
          <Linha rotulo="Salvar automaticamente" dica="Grava no arquivo alguns segundos depois de cada mudança.">
            <Switch on={autosave} onChange={(v) => setPreferencias({ autosave: v ? '1' : '0' })} label="Salvar automaticamente" />
          </Linha>
        ) : (
          <Linha
            rotulo="Salvar baixa uma cópia"
            dica="Este navegador não grava direto no arquivo: cada vez que você salva, ele baixa uma cópia nova (na pasta Downloads). Para salvar sempre no mesmo arquivo, use o Chrome ou o Edge no computador."
          />
        )}
      </Grupo>
      )}
      <CopiasSeguranca />
    </>
  );
}
