// Contas fixas (que se repetem todo mês) e parcelamentos: ver, mudar o valor
// a partir de um mês, encerrar ou excluir.
import { useState } from 'react';
import { CalendarX, CreditCard, MoreHorizontal, Pencil, Plus, Repeat, Trash2 } from 'lucide-react';
import { store, useStore } from '../db/store';
import { contas, editarRecorrencia, encerrarRecorrencia, excluirRecorrencia, getRec, secoes } from '../db/ops';
import type { Categoria, Recorrencia } from '../db/types';
import { Field, Menu, Modal, Money, MoneyInput, Progress, Vazio } from '../ui/kit';
import { toqueNaLinha, useCelular } from '../ui/celular';
import { confirmar, escolher, toast } from '../ui/servicos';
import { LancamentoDialog } from './LancamentoDialog';
import { addMonths, currentYm, monthShort } from '../lib/format';
import { Info } from '../ui/pop';
import { toastDesfazer } from '../ui/desfazer';
import { Vlr } from '../ui/privado';

type RecView = Recorrencia & { secao_nome: string; secao_cor: string; tipo: string; categoria_nome: string | null; categoria_icone: string | null; pagas: number; abertas: number };

function listar(): readonly RecView[] {
  return store.all<RecView>(
    `SELECT r.*, s.nome AS secao_nome, s.cor AS secao_cor, s.tipo AS tipo, c.nome AS categoria_nome, c.icone AS categoria_icone,
       (SELECT count(*) FROM lancamentos l WHERE l.recorrencia_id = r.id AND l.status = 'pago') AS pagas,
       (SELECT count(*) FROM lancamentos l WHERE l.recorrencia_id = r.id AND l.status = 'aberto') AS abertas
     FROM recorrencias r JOIN secoes s ON s.id = r.secao_id LEFT JOIN categorias c ON c.id = r.categoria_id
     ORDER BY s.ordem, r.descricao`,
  );
}

function EditarRecorrencia({ id, onClose }: { id: number; onClose: () => void }) {
  const r = getRec(id)!;
  const listaSecoes = secoes();
  const listaContas = contas();
  const categorias = store.all<Categoria>('SELECT * FROM categorias WHERE ativa = 1 ORDER BY ordem, nome');
  const [descricao, setDescricao] = useState(r.descricao);
  const [secaoId, setSecaoId] = useState(r.secao_id);
  const [categoriaId, setCategoriaId] = useState<number | null>(r.categoria_id);
  const [contaId, setContaId] = useState<number | null>(r.conta_id);
  const [valor, setValor] = useState<number | null>(r.valor);
  const [dia, setDia] = useState(r.dia);
  const [fim, setFim] = useState(r.fim ?? '');
  const [parcelas, setParcelas] = useState(r.parcelas ?? 0);
  const [observacao, setObservacao] = useState(r.observacao);
  const inicioPadrao = r.inicio > currentYm() ? r.inicio : currentYm();
  const [aPartir, setAPartir] = useState(inicioPadrao);
  const tipo = listaSecoes.find((s) => s.id === secaoId)?.tipo ?? 'saida';

  const salvar = () => {
    if (!valor || valor <= 0) return toast('Informe o valor.', 'erro');
    editarRecorrencia(
      id,
      {
        descricao, secao_id: secaoId, categoria_id: categoriaId, conta_id: contaId, valor, dia: Math.min(31, Math.max(1, dia)),
        fim: fim || null, parcelas: r.parcelas ? Math.max(1, parcelas) : null, observacao,
      },
      aPartir < r.inicio ? r.inicio : aPartir,
    );
    toast('Repetição atualizada.');
    onClose();
  };

  return (
    <Modal
      titulo={r.parcelas ? 'Editar parcelamento' : 'Editar conta fixa'}
      onClose={onClose}
      largo
      rodape={<><button className="btn" onClick={onClose}>Cancelar</button><button className="btn primary" onClick={salvar}>Salvar</button></>}
    >
      <div className="form-grid">
        <Field label="Descrição" className="full" htmlFor="er-desc"><input id="er-desc" className="input" value={descricao} onChange={(e) => setDescricao(e.target.value)} /></Field>
        <Field label="Seção" htmlFor="er-secao">
          <select id="er-secao" className="input" value={secaoId} onChange={(e) => setSecaoId(Number(e.target.value))}>
            {listaSecoes.map((s) => <option key={s.id} value={s.id}>{s.nome} ({s.tipo === 'entrada' ? 'entra' : 'sai'})</option>)}
          </select>
        </Field>
        <Field label="Categoria" htmlFor="er-cat">
          <select id="er-cat" className="input" value={categoriaId ?? ''} onChange={(e) => setCategoriaId(e.target.value ? Number(e.target.value) : null)}>
            <option value="">Sem categoria</option>
            {categorias.filter((c) => c.tipo === tipo).map((c) => <option key={c.id} value={c.id}>{c.icone} {c.nome}</option>)}
          </select>
        </Field>
        <Field label={r.parcelas ? 'Valor de cada parcela' : 'Valor por mês'} htmlFor="er-valor"><MoneyInput id="er-valor" value={valor} onChange={setValor} /></Field>
        <Field label="Dia do vencimento" htmlFor="er-dia">
          <input id="er-dia" type="number" min={1} max={31} className="input" value={dia} onChange={(e) => setDia(Number(e.target.value) || 1)} />
        </Field>
        {r.parcelas ? (
          <Field label="Número de parcelas" hint={`Começou em ${monthShort(r.inicio)}; termina em ${monthShort(addMonths(r.inicio, Math.max(1, parcelas) - 1))}.`} htmlFor="er-parc">
            <input id="er-parc" type="number" min={1} max={480} className="input" value={parcelas} onChange={(e) => setParcelas(Number(e.target.value) || 1)} />
          </Field>
        ) : (
          <Field label="Repetir até" hint="Deixe vazio para não ter fim." htmlFor="er-fim">
            <input id="er-fim" type="month" className="input" value={fim} min={r.inicio} onChange={(e) => setFim(e.target.value)} />
          </Field>
        )}
        {listaContas.length > 1 && (
          <Field label="Conta" htmlFor="er-conta">
            <select id="er-conta" className="input" value={contaId ?? ''} onChange={(e) => setContaId(Number(e.target.value))}>
              {listaContas.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
            </select>
          </Field>
        )}
        <Field label="Aplicar as mudanças a partir de" hint="Os meses já pagos nunca mudam." htmlFor="er-apartir">
          <input id="er-apartir" type="month" className="input" value={aPartir} min={r.inicio} onChange={(e) => setAPartir(e.target.value)} />
        </Field>
        <Field label="Observação" className="full" htmlFor="er-obs"><textarea id="er-obs" className="input" rows={2} value={observacao} onChange={(e) => setObservacao(e.target.value)} /></Field>
      </div>
    </Modal>
  );
}

export function FixasScreen() {
  useStore();
  const [editar, setEditar] = useState<number | null>(null);
  const [nova, setNova] = useState<'mensal' | 'parcelado' | null>(null);
  const celular = useCelular();
  const todas = listar();
  const fixas = todas.filter((r) => !r.parcelas);
  const parcelamentos = todas.filter((r) => r.parcelas);
  const atual = currentYm();
  const ativa = (r: RecView) => {
    const ultimo = r.parcelas ? addMonths(r.inicio, r.parcelas - 1) : r.fim;
    return !ultimo || ultimo >= atual;
  };

  const encerrar = async (r: RecView) => {
    const ultimo = await escolher<string>({
      titulo: `Encerrar "${r.descricao}"`,
      mensagem: 'Qual é o último mês em que ela acontece? Os meses seguintes são removidos (os já pagos ficam).',
      opcoes: [
        { valor: addMonths(atual, -1), rotulo: `Até ${monthShort(addMonths(atual, -1))}`, descricao: `Não aparece mais a partir de ${monthShort(atual)}.` },
        { valor: atual, rotulo: `Até ${monthShort(atual)}`, descricao: `Este mês ainda conta; some a partir de ${monthShort(addMonths(atual, 1))}.` },
      ],
    });
    if (!ultimo) return;
    encerrarRecorrencia(r.id, ultimo);
    toastDesfazer('Repetição encerrada.');
  };

  const excluir = async (r: RecView) => {
    const ok = await confirmar({
      titulo: `Excluir "${r.descricao}"?`,
      mensagem: 'Todos os meses em aberto são removidos. Os meses que já foram pagos continuam no histórico.',
      confirmar: 'Excluir',
      perigo: true,
    });
    if (!ok) return;
    excluirRecorrencia(r.id);
    toastDesfazer('Excluído.');
  };

  const linha = (r: RecView) => {
    const ultimo = r.parcelas ? addMonths(r.inicio, r.parcelas - 1) : r.fim;
    return (
      <tr key={r.id} style={!ativa(r) ? { opacity: 0.55 } : undefined} onClick={toqueNaLinha(() => setEditar(r.id))}>
        <td>
          <div className="lanc-desc"><span className="bold">{r.descricao}</span>{!ativa(r) && <span className="tag">encerrada</span>}</div>
          {celular ? (
            <span className="lanc-meta">
              <span className="bolinha" style={{ background: r.secao_cor }} />
              dia {r.dia} · {r.categoria_nome ? `${r.categoria_icone ?? ''} ${r.categoria_nome}` : r.secao_nome}{!r.parcelas && ultimo ? ` · até ${monthShort(ultimo)}` : ''}
            </span>
          ) : <span className="lanc-meta"><span className="bolinha" style={{ background: r.secao_cor }} />{r.secao_nome}{r.categoria_nome ? ` · ${r.categoria_icone ?? ''} ${r.categoria_nome}` : ''}</span>}
        </td>
        <td className="valor"><Money v={r.tipo === 'entrada' ? r.valor : -r.valor} colorir={r.tipo === 'entrada'} /></td>
        <td className="num dia center">{r.dia}</td>
        <td className="small">
          {r.parcelas ? (
            <div className="col" style={{ gap: 4 }}>
              <span>{r.pagas} de {r.parcelas} pagas · faltam <Vlr v={(r.parcelas - r.pagas) * r.valor} /></span>
              <Progress valor={r.pagas} total={r.parcelas} />
            </div>
          ) : (
            !celular && <span className="muted">desde {monthShort(r.inicio)}{ultimo ? ` até ${monthShort(ultimo)}` : ', sem fim'}</span>
          )}
        </td>
        <td className="right acoes-linha" style={{ whiteSpace: 'nowrap' }}>
          {celular ? (
            <Menu
              trigger={(abrir) => <button className="icon-btn sm" onClick={abrir} aria-label={`Ações de ${r.descricao}`}><MoreHorizontal size={18} /></button>}
              itens={[
                { label: 'Editar…', icon: <Pencil size={16} />, onClick: () => setEditar(r.id) },
                ...(ativa(r) ? [{ label: 'Parar de repetir…', icon: <CalendarX size={16} />, onClick: () => void encerrar(r) }] : []),
                { label: 'Excluir…', icon: <Trash2 size={16} />, perigo: true, onClick: () => void excluir(r) },
              ]}
            />
          ) : (
            <>
              <button className="icon-btn sm" title="Editar" aria-label="Editar" onClick={() => setEditar(r.id)}><Pencil size={15} /></button>
              {ativa(r) && <button className="icon-btn sm" title="Encerrar (parar de repetir)" aria-label="Encerrar" onClick={() => encerrar(r)}><CalendarX size={15} /></button>}
              <button className="icon-btn sm" title="Excluir" aria-label="Excluir" onClick={() => excluir(r)}><Trash2 size={15} /></button>
            </>
          )}
        </td>
      </tr>
    );
  };

  const tabela = (lista: RecView[]) => (
    <div className="tabela-scroll">
      <table className="grade fixas-grade">
        <thead>
          <tr>
            <th>Descrição</th>
            <th className="w-valor right">Valor</th>
            <th className="center">Dia</th>
            <th>Período</th>
            <th><span className="sr-only">Ações</span></th>
          </tr>
        </thead>
        <tbody>{lista.map(linha)}</tbody>
      </table>
    </div>
  );

  const totalFixoSaidas = fixas.filter((r) => ativa(r) && r.tipo === 'saida').reduce((s, r) => s + r.valor, 0);
  const totalFixoEntradas = fixas.filter((r) => ativa(r) && r.tipo === 'entrada').reduce((s, r) => s + r.valor, 0);
  const totalParcelas = parcelamentos.filter((r) => ativa(r) && r.tipo === 'saida').reduce((s, r) => s + r.valor, 0);

  return (
    <div className="content">
      <div className="page-head">
        <div>
          <h1>Fixas e parcelas</h1>
          <p className="sub">Contas que se repetem todo mês. <Info titulo="Como funciona">Mude aqui e todos os meses em aberto acompanham; os meses já pagos não mudam. Compras no cartão e financiamentos ficam nas abas deles.</Info></p>
        </div>
        <span className="spacer" />
        <div className="row wrap" style={{ gap: '0.5rem' }}>
          <button className="btn" onClick={() => setNova('parcelado')}><CreditCard size={16} /> Novo parcelamento</button>
          <button className="btn primary" onClick={() => setNova('mensal')}><Plus size={16} /> Nova conta fixa</button>
        </div>
      </div>

      <div className="grid grid-3">
        <div className="card kpi"><span className="label">Entradas fixas por mês</span><Money v={totalFixoEntradas} className="value pos" /></div>
        <div className="card kpi"><span className="label">Contas fixas por mês</span><Money v={-totalFixoSaidas} className="value" /></div>
        <div className="card kpi"><span className="label">Parcelas por mês</span><Money v={-totalParcelas} className="value" /></div>
      </div>

      <div className="card">
        <div className="card-head"><Repeat size={18} /><h3 className="grow">Todo mês</h3><span className="small muted">{fixas.length}</span></div>
        {fixas.length ? tabela(fixas) : <Vazio titulo="Nenhuma conta fixa ainda" texto="Contas que se repetem (aluguel, luz, salário) aparecem aqui." />}
      </div>
      <div className="card">
        <div className="card-head"><CreditCard size={18} /><h3 className="grow">Parcelamentos</h3><span className="small muted">{parcelamentos.length}</span></div>
        {parcelamentos.length ? tabela(parcelamentos) : <Vazio titulo="Nenhum parcelamento" texto="Compras parceladas e financiamentos (ex.: 12x do celular) aparecem aqui, com quanto falta pagar." />}
      </div>
      {editar !== null && <EditarRecorrencia id={editar} onClose={() => setEditar(null)} />}
      {nova && <LancamentoDialog repetir={nova} secaoId={secoes().find((s) => s.tipo === 'saida')?.id} onClose={() => setNova(null)} />}
    </div>
  );
}
