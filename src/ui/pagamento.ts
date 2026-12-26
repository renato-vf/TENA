// Aviso depois de dar baixa numa conta: mostra o saldo novo, para ficar claro que ele mudou.
// O "livre para gastar" muitas vezes não muda, porque já contava com a conta paga; o aviso explica isso.
import { livreParaGastar, saldoDisponivelHoje } from '../db/calc';
import { store } from '../db/store';
import { currentYm, fmtBRL } from '../lib/format';
import { toast } from './servicos';

export interface Antes {
  saldo: number;
  livre: number;
}

/** Os números antes do pagamento (chame logo antes de marcar como pago). */
export function antesDoPagamento(): Antes {
  return { saldo: saldoDisponivelHoje(), livre: livreParaGastar(currentYm()).livre };
}

/** Mostra "<titulo> Em conta hoje: R$ X." com o botão Desfazer. */
export function avisarPagamento(antes: Antes, titulo: string) {
  const saldo = saldoDisponivelHoje();
  let texto = titulo;
  if (saldo !== antes.saldo) {
    texto += ` Em conta hoje: ${fmtBRL(saldo)}.`;
    if (livreParaGastar(currentYm()).livre === antes.livre) texto += ' O livre para gastar já contava com isso.';
  }
  toast(texto, 'ok', { rotulo: 'Desfazer', fn: () => store.undo() });
}
