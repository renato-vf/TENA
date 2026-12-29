// "Posso comprar?": testa uma compra na previsão dos próximos 12 meses sem gravar nada.
import { useMemo, useState } from 'react';
import { CheckCircle2, AlertTriangle, XCircle } from 'lucide-react';
import { useStore } from '../db/store';
import { cartoes } from '../db/cartoes';
import { simularCompra, type ResultadoSimulacao } from '../db/analise';
import { taxaAnual, taxaImplicita } from '../db/financiamentos';
import { Field, Modal, Money, MoneyInput, Seg } from '../ui/kit';
import { useCelular } from '../ui/celular';
import { Vlr } from '../ui/privado';
import { fmtBRL, fmtDate, todayISO } from '../lib/format';

function pctTxt(x: number): string {
  return `${(x * 100).toFixed(x < 0.1 ? 2 : 1).replace('.', ',')}%`;
}

export function PossoComprarDialog(props: { cartaoId?: number; onClose: () => void }) {
  useStore();
  const celular = useCelular();
  const lista = cartoes();
  const [valor, setValor] = useState<number | null>(null);
  const [forma, setForma] = useState<'conta' | 'cartao'>(lista.length ? 'cartao' : 'conta');
  const [cartaoId, setCartaoId] = useState<number>(props.cartaoId ?? lista[0]?.id ?? 0);
  const [parcelas, setParcelas] = useState(1);
  const [avista, setAvista] = useState<number | null>(null);
  const [res, setRes] = useState<ResultadoSimulacao | null>(null);

  const testar = () => {
    if (!valor || valor <= 0) return;
    setRes(simularCompra({ valor, forma, cartaoId, parcelas, data: todayISO() }));
  };

  const juros = useMemo(() => {
    if (!valor || !avista || parcelas < 2 || avista >= valor) return null;
    const i = taxaImplicita(avista, valor / parcelas, parcelas);
    return i === null ? null : { mensal: i, anual: taxaAnual(i), economia: valor - avista };
  }, [valor, avista, parcelas]);

  const v = res?.veredito;
  return (
    <Modal titulo="Posso comprar?" onClose={props.onClose} semRascunho largo rodape={<><span className="spacer" /><button className="btn" onClick={props.onClose}>Fechar</button><button className="btn primary" onClick={testar}>Testar compra</button></>}>
      <p className="small muted" style={{ marginTop: 0 }}>
        O Trifena coloca a compra na sua previsão dos próximos 12 meses e mostra o efeito, sem gravar nada.
      </p>
      <div className="form-grid">
        <Field label="Preço" htmlFor="pc-valor">
          <MoneyInput id="pc-valor" value={valor} onChange={(x) => { setValor(x); setRes(null); }} autoFocus onEnter={testar} />
        </Field>
        <Field label="Parcelas" htmlFor="pc-parc">
          <select id="pc-parc" className="input" value={parcelas} onChange={(e) => { setParcelas(Number(e.target.value)); setRes(null); }}>
            <option value={1}>À vista</option>
            {Array.from({ length: 23 }, (_, i) => i + 2).map((k) => <option key={k} value={k}>{k}x{valor ? ` de ${fmtBRL(Math.floor(valor / k))}` : ''}</option>)}
          </select>
        </Field>
        <div className="full col">
          <span className="field-label">Como vai pagar</span>
          <Seg<'conta' | 'cartao'> value={forma} onChange={(x) => { setForma(x); setRes(null); }} options={[
            ...(lista.length ? [{ value: 'cartao' as const, label: 'No cartão' }] : []),
            { value: 'conta', label: celular ? 'Da conta' : 'Da conta (débito, Pix, boleto)' },
          ]} />
        </div>
        {forma === 'cartao' && lista.length > 1 && (
          <Field label="Cartão" htmlFor="pc-cartao">
            <select id="pc-cartao" className="input" value={cartaoId} onChange={(e) => { setCartaoId(Number(e.target.value)); setRes(null); }}>
              {lista.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
            </select>
          </Field>
        )}
        {parcelas > 1 && (
          <Field label="Preço à vista com desconto (se tiver)" htmlFor="pc-avista" hint="Para saber se parcelar esconde juros.">
            <MoneyInput id="pc-avista" value={avista} onChange={setAvista} placeholder="Opcional" />
          </Field>
        )}
      </div>

      {juros && (
        <div className="alerta small">
          <AlertTriangle size={16} />
          <span>
            Parcelar em {parcelas}x em vez de pagar <Vlr v={avista} /> à vista equivale a juros de <b>{pctTxt(juros.mensal)} ao mês</b> ({pctTxt(juros.anual)} ao ano).
            Se você tem o dinheiro e ele rende menos que isso, à vista sai mais barato: economia de <b><Vlr v={juros.economia} /></b>.
          </span>
        </div>
      )}

      {res && (
        <div className={`veredito ${v}`}>
          <div className="row" style={{ gap: '0.5rem' }}>
            {v === 'folga' ? <CheckCircle2 size={26} /> : v === 'aperta' ? <AlertTriangle size={26} /> : <XCircle size={26} />}
            <div className="col" style={{ gap: 0 }}>
              <b style={{ fontSize: '1.15rem' }}>{v === 'folga' ? 'Cabe com folga' : v === 'aperta' ? 'Cabe, mas aperta' : 'Não cabe agora'}</b>
              <span className="small">
                {v === 'nao-cabe' && res.limite && res.limite.disponivelDepois < 0
                  ? <>Passa do limite do cartão em <Vlr v={-res.limite.disponivelDepois} />.</>
                  : v === 'nao-cabe'
                    ? `A conta ficaria negativa a partir de ${fmtDate(res.depois.primeiroNegativo)}.`
                    : v === 'aperta'
                      ? <>O saldo mais baixo do ano ficaria em <Vlr v={res.depois.minimo.saldo} />.</>
                      : 'A previsão continua positiva em todos os dias dos próximos 12 meses.'}
              </span>
            </div>
          </div>
          <table className="grade comparacao">
            <thead><tr><th /><th className="right">Sem a compra</th><th className="right">Com a compra</th></tr></thead>
            <tbody>
              <tr><td>Livre para gastar neste mês</td><td className="right"><Money v={res.antes.livreMes} /></td><td className="right bold"><Money v={res.depois.livreMes} /></td></tr>
              <tr>
                <td>Saldo mais baixo em 12 meses</td>
                <td className="right"><Money v={res.antes.minimo.saldo} /> <span className="tiny muted">{fmtDate(res.antes.minimo.data)}</span></td>
                <td className="right bold"><Money v={res.depois.minimo.saldo} /> <span className="tiny muted">{fmtDate(res.depois.minimo.data)}</span></td>
              </tr>
              <tr><td>Dias no vermelho</td><td className="right">{res.antes.diasNegativos}</td><td className={`right bold ${res.depois.diasNegativos > res.antes.diasNegativos ? 'neg' : ''}`}>{res.depois.diasNegativos}</td></tr>
              {res.limite && <tr><td>Limite disponível no cartão</td><td className="right"><Money v={res.limite.disponivelAntes} /></td><td className="right bold"><Money v={res.limite.disponivelDepois} /></td></tr>}
            </tbody>
          </table>
          <span className="tiny muted">Considera só a conta do dia a dia (sem poupança e investimentos) e tudo o que já está lançado para os próximos meses.</span>
        </div>
      )}
    </Modal>
  );
}
