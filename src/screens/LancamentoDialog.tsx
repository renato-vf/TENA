// Formulário completo de um lançamento: criar ou editar, com repetição
// (todo mês ou parcelado), categoria, conta, pagamento e observação.
import { useMemo, useState } from 'react';
import { ClipboardPaste, Copy, CreditCard, Landmark, Repeat, ScanLine, Trash2 } from 'lucide-react';
import { store, useStore } from '../db/store';
import {
  contas, criarLancamento, duplicarLancamento, excluirLancamento, getLanc, getRec, mesFechado, salvarEdicaoCompleta, secoes,
  type EdicaoLancamento, type Repeticao,
} from '../db/ops';
import type { Categoria } from '../db/types';
import { Field, Modal, MoneyInput, Seg, Switch } from '../ui/kit';
import { ehToque } from '../ui/teclado';
import { dicaDesfazer, useCelular } from '../ui/celular';
import { CampoSugestoes } from '../ui/sugestoes';
import { confirmar, escolher, toast } from '../ui/servicos';
import { addMonths, currentYm, dateInMonth, dayOf, fmtBRL, fmtDate, monthShort, todayISO, ymOf } from '../lib/format';
import { cartoes, criarCompra, faturaDaCompra, vencimentoDaFatura } from '../db/cartoes';
import { lerCodigo, type CodigoLido } from '../lib/codigos';
import { irPara } from '../ui/navegar';
import { toastDesfazer } from '../ui/desfazer';
import { comValores, Vlr } from '../ui/privado';

export interface LancamentoDialogProps {
  id?: number;
  secaoId?: number;
  ym?: string;
  /** Data já escolhida (ex.: tocou num dia do calendário). */
  vencimento?: string;
  repetir?: Repeticao;
  onClose: () => void;
}

export function LancamentoDialog(props: LancamentoDialogProps) {
  useStore();
  const celular = useCelular();
  const existente = props.id ? getLanc(props.id) : undefined;
  const travado = !!existente && mesFechado(existente.competencia);
  const rec = existente?.recorrencia_id ? getRec(existente.recorrencia_id) : undefined;
  const listaSecoes = secoes().filter((s) => !s.sistema || s.id === existente?.secao_id);
  const listaCartoes = cartoes();
  const listaContas = contas();
  const categorias = store.all<Categoria>('SELECT * FROM categorias WHERE ativa = 1 ORDER BY ordem, nome');

  const hoje = todayISO();
  const ymBase = props.ym ?? currentYm();
  const vencPadrao = props.vencimento ?? (ymBase === ymOf(hoje) ? hoje : dateInMonth(ymBase, dayOf(hoje)));

  const [secaoId, setSecaoId] = useState<number>(existente?.secao_id ?? props.secaoId ?? listaSecoes[0]?.id ?? 0);
  const [descricao, setDescricao] = useState(existente?.descricao ?? '');
  const [valor, setValor] = useState<number | null>(existente ? existente.valor_previsto : null);
  const [vencimento, setVencimento] = useState(existente?.vencimento ?? vencPadrao);
  const [repetir, setRepetir] = useState<Repeticao>(props.repetir ?? 'nao');
  const [parcelas, setParcelas] = useState(10);
  const [modoValor, setModoValor] = useState<'parcela' | 'total'>('parcela');
  const [ateMes, setAteMes] = useState('');
  const [categoriaId, setCategoriaId] = useState<number | null>(existente ? existente.categoria_id : null);
  const [contaId, setContaId] = useState<number | null>(existente?.conta_id ?? listaContas[0]?.id ?? null);
  const [observacao, setObservacao] = useState(existente?.observacao ?? '');
  const [pago, setPago] = useState(existente ? existente.status === 'pago' : false);
  const [valorPago, setValorPago] = useState<number | null>(existente?.valor_pago ?? existente?.valor_previsto ?? null);
  const [dataPagamento, setDataPagamento] = useState(existente?.data_pagamento ?? (vencimento <= hoje ? vencimento : hoje));
  const [erro, setErro] = useState('');
  const [pagarCom, setPagarCom] = useState<number>(0); // 0 = conta; senão, id do cartão
  const [codigoAberto, setCodigoAberto] = useState(false);
  const [codigo, setCodigo] = useState('');
  const [lido, setLido] = useState<CodigoLido | null>(null);
  const [codigoErro, setCodigoErro] = useState('');

  const aplicarCodigo = (texto: string) => {
    setCodigo(texto);
    if (!texto.trim()) {
      setLido(null);
      setCodigoErro('');
      return;
    }
    const r = lerCodigo(texto);
    if (!r) {
      setLido(null);
      setCodigoErro('Não reconheci esse código. Cole a linha digitável do boleto (47 ou 48 números) ou o Pix copia e cola.');
      return;
    }
    setCodigoErro('');
    setLido(r);
    if (r.valor) setValor(r.valor);
    if (r.vencimento) {
      setVencimento(r.vencimento);
      setDataPagamento(r.vencimento <= hoje ? r.vencimento : hoje);
    }
    setDescricao((d) => d.trim() ? d : r.descricao);
    setPagarCom(0);
  };

  const secao = listaSecoes.find((s) => s.id === secaoId);
  const tipo = secao?.tipo ?? 'saida';
  const categoriasDoTipo = useMemo(() => categorias.filter((c) => c.tipo === tipo), [categorias, tipo]);
  const ehEntrada = tipo === 'entrada';

  const valorParcela = repetir === 'parcelado' && modoValor === 'total' && valor !== null ? Math.round(valor / Math.max(2, parcelas)) : valor;

  const cartaoEscolhido = !existente && tipo === 'saida' ? listaCartoes.find((c) => c.id === pagarCom) : undefined;

  const salvar = async () => {
    if (!descricao.trim()) return setErro('Escreva uma descrição.');
    if (valor === null || valor <= 0) return setErro('Informe um valor maior que zero.');
    if (cartaoEscolhido) {
      const n = repetir === 'parcelado' ? Math.max(2, parcelas) : 1;
      const total = repetir === 'parcelado' ? (modoValor === 'total' ? valor : valor * n) : valor;
      criarCompra({
        cartao_id: cartaoEscolhido.id, descricao, categoria_id: categoriaId, data: vencimento, valor: total, parcelas: n,
        mensal: repetir === 'mensal', observacao,
      });
      toast(`Compra lançada no cartão ${cartaoEscolhido.nome}${n > 1 ? ` em ${n}x` : ''}.`, 'ok', { rotulo: 'Ver cartão', fn: () => irPara('cartoes', { cartaoId: cartaoEscolhido.id }) });
      props.onClose();
      return;
    }
    if (!vencimento) return setErro('Escolha a data.');
    if (!secaoId) return setErro('Escolha a seção.');
    if (pago && (valorPago === null || valorPago < 0)) return setErro('Informe o valor pago.');
    if (!existente) {
      criarLancamento({
        descricao, secao_id: secaoId, categoria_id: categoriaId, conta_id: contaId, valor: Math.abs(valorParcela ?? valor),
        vencimento, repetir, parcelas, fim: repetir === 'mensal' && ateMes ? ateMes : null, observacao, pago,
      });
      toast(repetir === 'mensal' ? 'Conta fixa criada: ela aparece em todos os meses.' : repetir === 'parcelado' ? `Parcelamento criado em ${parcelas}x.` : 'Lançamento criado.');
      props.onClose();
      return;
    }
    const ch: EdicaoLancamento = {};
    if (descricao.trim() !== existente.descricao) ch.descricao = descricao;
    if (secaoId !== existente.secao_id) ch.secao_id = secaoId;
    if (categoriaId !== existente.categoria_id) ch.categoria_id = categoriaId;
    if (contaId !== existente.conta_id) ch.conta_id = contaId;
    if (valor !== existente.valor_previsto) ch.valor_previsto = Math.abs(valor);
    if (vencimento !== existente.vencimento) ch.vencimento = vencimento;
    if (observacao !== existente.observacao) ch.observacao = observacao;
    let escopo: 'este' | 'proximos' = 'este';
    if (existente.recorrencia_id && Object.keys(ch).length) {
      const r = await escolher<'este' | 'proximos'>({
        titulo: 'Aplicar a mudança onde?',
        mensagem: rec?.parcelas ? 'Este lançamento é uma parcela.' : 'Este lançamento é uma conta fixa que se repete todo mês.',
        opcoes: [
          { valor: 'este', rotulo: `Só em ${monthShort(existente.competencia)}`, descricao: 'Os outros meses continuam como estão.' },
          { valor: 'proximos', rotulo: 'Neste e nos próximos meses', descricao: 'Os meses que já foram pagos não mudam.' },
        ],
      });
      if (!r) return;
      escopo = r;
    }
    const mudouPagamento =
      pago !== (existente.status === 'pago') ||
      (pago && (valorPago !== existente.valor_pago || dataPagamento !== existente.data_pagamento));
    salvarEdicaoCompleta(existente.id, ch, escopo, mudouPagamento ? { pago, valor: valorPago ?? undefined, data: dataPagamento } : null);
    toast('Alterações salvas.');
    props.onClose();
  };

  const excluir = async () => {
    if (!existente) return;
    if (!existente.recorrencia_id) {
      const ok = await confirmar({ titulo: 'Excluir lançamento?', mensagem: `"${existente.descricao}" será removido. ${dicaDesfazer()}`, confirmar: 'Excluir', perigo: true });
      if (!ok) return;
      excluirLancamento(existente.id, 'este');
    } else {
      const r = await escolher<'este' | 'proximos' | 'tudo'>({
        titulo: `Excluir "${existente.descricao}"`,
        mensagem: rec?.parcelas ? 'É uma parcela de um parcelamento.' : 'É uma conta fixa que se repete todo mês.',
        opcoes: [
          { valor: 'este', rotulo: `Só ${monthShort(existente.competencia)}`, descricao: 'Remove só este mês; os outros continuam.' },
          { valor: 'proximos', rotulo: `De ${monthShort(existente.competencia)} em diante`, descricao: 'Encerra a repetição; os meses anteriores ficam.' },
          { valor: 'tudo', rotulo: 'Todos os meses', descricao: 'Remove a repetição inteira (os meses já pagos ficam como histórico).', perigo: true },
        ],
      });
      if (!r) return;
      excluirLancamento(existente.id, r);
    }
    toastDesfazer('Excluído.');
    props.onClose();
  };

  const infoRepeticao = rec
    ? rec.parcelas
      ? `Parcela ${existente?.parcela} de ${rec.parcelas} — ${fmtBRL(rec.valor)} por mês, de ${monthShort(rec.inicio)} a ${monthShort(addMonths(rec.inicio, rec.parcelas - 1))}.`
      : `Conta fixa: ${fmtBRL(rec.valor)} todo dia ${rec.dia}, desde ${monthShort(rec.inicio)}${rec.fim ? ` até ${monthShort(rec.fim)}` : ''}.`
    : null;

  return (
    <Modal
      titulo={travado ? 'Lançamento (ano encerrado)' : existente ? 'Editar lançamento' : ehEntrada ? 'Nova entrada' : 'Novo gasto'}
      onClose={props.onClose}
      largo
      rodape={travado ? <><span className="spacer" /><button className="btn primary" onClick={props.onClose}>Fechar</button></> : (
        <>
          {existente && (
            <>
              <button className="btn ghost" onClick={excluir}><Trash2 size={16} />Excluir</button>
              <button
                className="btn ghost"
                onClick={() => {
                  duplicarLancamento(existente.id);
                  toastDesfazer('Cópia criada no mesmo mês.');
                  props.onClose();
                }}
              >
                <Copy size={16} />Duplicar
              </button>
            </>
          )}
          <span className="spacer" />
          <button className="btn" onClick={props.onClose}>Cancelar</button>
          <button className="btn primary" onClick={salvar}>{existente ? 'Salvar' : 'Adicionar'}</button>
        </>
      )}
    >
      {!existente && (
        <div className="codigo-box">
          {!codigoAberto ? (
            <button type="button" className="btn ghost sm" onClick={() => setCodigoAberto(true)}>
              <ScanLine size={15} />Colar código de boleto ou Pix
            </button>
          ) : (
            <div className="col" style={{ gap: '0.375rem' }}>
              <label className="field-label" htmlFor="ld-codigo"><ClipboardPaste size={14} style={{ verticalAlign: '-2px' }} /> Cole aqui a linha digitável do boleto ou o Pix copia e cola</label>
              <textarea id="ld-codigo" className="input" rows={2} autoFocus value={codigo} onChange={(e) => aplicarCodigo(e.target.value)}
                placeholder="Ex.: 34191.79001 01043.510047 91020.150008 8 92340000015000" />
              {lido && (
                <span className="small pos">
                  ✓ {lido.detalhe}{lido.valor ? <> · <Vlr v={lido.valor} /></> : ''}{lido.vencimento ? ` · vence ${fmtDate(lido.vencimento)}` : ''}
                  {lido.aviso && <span className="warn-text"> — {lido.aviso}</span>}
                </span>
              )}
              {codigoErro && <span className="small neg">{codigoErro}</span>}
            </div>
          )}
        </div>
      )}
      {travado && (
        <div className="alerta info small">
          <span>Este lançamento é de {existente!.competencia.slice(0, 4)}, um ano encerrado: só para consulta.
            {existente!.status === 'aberto' ? ' Se já pagou, marque o círculo na tela do Mês (o pagamento fica com a data de hoje).' : ''}</span>
        </div>
      )}
      <fieldset disabled={travado} className="fieldset-limpo">
      <div className="form-grid lanc-form">
        <Field label="Descrição" className="full campo-1" htmlFor="ld-desc">
          <CampoSugestoes
            id="ld-desc"
            className="input"
            autoFocus={!existente}
            value={descricao}
            ativo={!existente}
            placeholder={ehEntrada ? 'Ex.: Salário, Cachê, Aluguel recebido' : 'Ex.: Condomínio, Luz, Cartão'}
            onChange={(v) => {
              setDescricao(v);
              setErro('');
            }}
            onEscolher={(sug) => {
              // Preenche tudo de uma vez a partir do último lançamento com essa descrição.
              setDescricao(sug.descricao);
              if (listaSecoes.some((x) => x.id === sug.secao_id)) setSecaoId(sug.secao_id);
              setCategoriaId(sug.categoria_id);
              if (sug.conta_id && listaContas.some((c) => c.id === sug.conta_id)) setContaId(sug.conta_id);
              if (valor == null) setValor(sug.valor);
              setErro('');
              setTimeout(() => (document.getElementById('ld-valor') as HTMLInputElement | null)?.focus(), 0);
            }}
            onKeyDown={(e) => {
              // No computador, Enter já salva; no celular, leva ao próximo campo.
              if (e.key === 'Enter' && !ehToque()) {
                e.preventDefault();
                void salvar();
              }
            }}
          />
        </Field>
        <Field label="Seção" htmlFor="ld-secao">
          <select id="ld-secao" className="input" value={secaoId} onChange={(e) => { setSecaoId(Number(e.target.value)); setCategoriaId(null); }}>
            <optgroup label="Entradas (dinheiro que entra)">
              {listaSecoes.filter((s) => s.tipo === 'entrada').map((s) => <option key={s.id} value={s.id}>{s.nome}</option>)}
            </optgroup>
            <optgroup label="Saídas (dinheiro que sai)">
              {listaSecoes.filter((s) => s.tipo === 'saida').map((s) => <option key={s.id} value={s.id}>{s.nome}</option>)}
            </optgroup>
          </select>
        </Field>
        <Field label="Categoria" hint="Opcional. Serve para os gráficos e limites." htmlFor="ld-cat">
          <select id="ld-cat" className="input" value={categoriaId ?? ''} onChange={(e) => setCategoriaId(e.target.value ? Number(e.target.value) : null)}>
            <option value="">Sem categoria</option>
            {categoriasDoTipo.map((c) => <option key={c.id} value={c.id}>{c.icone ? `${c.icone} ` : ''}{c.nome}</option>)}
          </select>
        </Field>
        <Field
          label={repetir === 'parcelado' ? (modoValor === 'total' ? 'Valor total da compra' : 'Valor de cada parcela') : 'Valor'}
          htmlFor="ld-valor"
          className="campo-2"
          hint={repetir === 'parcelado' && valor ? (modoValor === 'total' ? `${parcelas}x de ${fmtBRL(valorParcela)}` : `Total: ${fmtBRL((valor ?? 0) * parcelas)}`) : undefined}
        >
          <MoneyInput id="ld-valor" value={valor} onChange={(v) => { setValor(v); setErro(''); }} onEnter={salvar} />
        </Field>
        <Field label={cartaoEscolhido ? 'Data da compra' : existente?.recorrencia_id ? `Vencimento (mês de ${monthShort(existente.competencia)})` : repetir === 'nao' ? 'Data (vencimento)' : 'Primeiro vencimento'} htmlFor="ld-venc" className="campo-3"
          hint={cartaoEscolhido ? `Cai na fatura de ${monthShort(faturaDaCompra(cartaoEscolhido, vencimento))} (vence ${fmtDate(vencimentoDaFatura(cartaoEscolhido, faturaDaCompra(cartaoEscolhido, vencimento)))}).` : undefined}>
          <input id="ld-venc" type="date" className="input" value={vencimento} onChange={(e) => setVencimento(e.target.value)} />
        </Field>

        {!existente && tipo === 'saida' && listaCartoes.length > 0 && (
          <div className="full col">
            <span className="field-label">Como vai pagar</span>
            <Seg<string>
              value={String(pagarCom)}
              onChange={(v) => {
                setPagarCom(Number(v));
                if (Number(v) && vencimento > hoje) setVencimento(hoje);
              }}
              options={[{ value: '0', label: celular ? 'Da conta' : 'Da conta (Pix, boleto, débito)' }, ...listaCartoes.map((c) => ({ value: String(c.id), label: <><CreditCard size={13} style={{ verticalAlign: '-2px' }} /> {c.nome}</> }))]}
            />
          </div>
        )}
        {!existente && (
          <div className="full col">
            <span className="field-label">Repetição</span>
            <Seg<Repeticao>
              value={repetir}
              onChange={setRepetir}
              options={[
                { value: 'nao', label: 'Só uma vez' },
                { value: 'mensal', label: celular ? 'Todo mês' : cartaoEscolhido ? 'Todo mês (assinatura)' : 'Todo mês (conta fixa)' },
                { value: 'parcelado', label: 'Parcelado' },
              ]}
            />
            {repetir === 'mensal' && (
              <div className="row wrap small">
                <span className="muted">Repete todo dia {dayOf(vencimento)} a partir de {monthShort(ymOf(vencimento))}, até</span>
                <input type="month" className="input" style={{ width: 'auto', minWidth: '8rem' }} value={ateMes} min={ymOf(vencimento)} onChange={(e) => setAteMes(e.target.value)} aria-label="Repetir até" />
                <span className="muted">{ateMes ? '' : '(sem data para acabar)'}</span>
              </div>
            )}
            {repetir === 'parcelado' && (
              <div className="row wrap small">
                <input
                  type="number"
                  className="input"
                  style={{ width: '6rem' }}
                  min={2}
                  max={480}
                  value={parcelas}
                  onChange={(e) => setParcelas(Math.max(2, Math.min(480, Number(e.target.value) || 2)))}
                  aria-label="Número de parcelas"
                />
                <span className="muted">
                  {cartaoEscolhido
                    ? `parcelas nas faturas de ${monthShort(faturaDaCompra(cartaoEscolhido, vencimento))} a ${monthShort(addMonths(faturaDaCompra(cartaoEscolhido, vencimento), parcelas - 1))}.`
                    : `parcelas, todo dia ${dayOf(vencimento)}, de ${monthShort(ymOf(vencimento))} a ${monthShort(addMonths(ymOf(vencimento), parcelas - 1))}.`}
                </span>
                <Seg<'parcela' | 'total'> value={modoValor} onChange={setModoValor} options={[{ value: 'parcela', label: 'Informar a parcela' }, { value: 'total', label: 'Informar o total' }]} />
              </div>
            )}
          </div>
        )}
        {infoRepeticao && (
          <div className="full alerta info small">
            <Repeat size={16} />
            <span>{comValores(infoRepeticao)} Para mudar a repetição inteira, use a tela <b>Fixas e parcelas</b>.</span>
          </div>
        )}

        {existente?.financiamento_id ? (
          <div className="full alerta info small">
            <Landmark size={16} />
            <span>É uma parcela de financiamento. Aqui você muda só esta parcela; para mudar o financiamento inteiro, use a aba{' '}
              <button type="button" className="link" onClick={() => { props.onClose(); irPara('financiamentos'); }}>Financiamentos</button>.</span>
          </div>
        ) : null}
        {listaContas.length > 1 && !cartaoEscolhido && (
          <Field label="Conta" htmlFor="ld-conta">
            <select id="ld-conta" className="input" value={contaId ?? ''} onChange={(e) => setContaId(Number(e.target.value))}>
              {listaContas.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
            </select>
          </Field>
        )}

        <div className="full col" style={cartaoEscolhido ? { display: 'none' } : undefined}>
          <label className="check">
            <Switch on={pago} onChange={setPago} label={ehEntrada ? 'Já recebido' : 'Já pago'} />
            <span className="bold">{ehEntrada ? 'Já recebi' : 'Já paguei'}</span>
          </label>
          {pago && existente && (
            <div className="form-grid">
              <Field label={ehEntrada ? 'Valor recebido' : 'Valor pago'} hint="Pode ser diferente do previsto (juros, desconto)." htmlFor="ld-vpago">
                <MoneyInput id="ld-vpago" value={valorPago} onChange={setValorPago} />
              </Field>
              <Field label={ehEntrada ? 'Data em que recebi' : 'Data em que paguei'} htmlFor="ld-dpago">
                <input id="ld-dpago" type="date" className="input" max={hoje} value={dataPagamento} onChange={(e) => setDataPagamento(e.target.value)} />
              </Field>
            </div>
          )}
        </div>

        <Field label="Observação" className="full" htmlFor="ld-obs">
          <textarea id="ld-obs" className="input" rows={2} value={observacao} onChange={(e) => setObservacao(e.target.value)} placeholder="Opcional" />
        </Field>
      </div>
      </fieldset>
      {erro && <div className="alerta erro small">{erro}</div>}
    </Modal>
  );
}
