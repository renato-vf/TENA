// Lê códigos de pagamento sem internet: linha digitável / código de barras de
// boleto (bancário ou de contas de consumo) e Pix "copia e cola" (BR Code).
import { addDays, diffDays, todayISO } from './format';

export interface CodigoLido {
  tipo: 'boleto' | 'consumo' | 'pix';
  valor: number | null; // centavos
  vencimento: string | null;
  descricao: string;
  detalhe: string;
  aviso?: string;
}

const BANCOS: Record<string, string> = {
  '001': 'Banco do Brasil', '033': 'Santander', '041': 'Banrisul', '070': 'BRB', '077': 'Inter', '104': 'Caixa', '212': 'Banco Original',
  '237': 'Bradesco', '260': 'Nubank', '290': 'PagBank', '323': 'Mercado Pago', '336': 'C6 Bank', '341': 'Itaú', '380': 'PicPay',
  '422': 'Safra', '748': 'Sicredi', '756': 'Sicoob',
};

const SEGMENTOS: Record<string, string> = {
  '1': 'Prefeitura (IPTU, taxas)', '2': 'Água e saneamento', '3': 'Luz e gás', '4': 'Telefone e internet', '5': 'Órgão do governo',
  '6': 'Carnê ou empresa', '7': 'Multa de trânsito',
};

function mod10(num: string): number {
  let soma = 0;
  let peso = 2;
  for (let i = num.length - 1; i >= 0; i--) {
    let p = Number(num[i]) * peso;
    if (p > 9) p = Math.floor(p / 10) + (p % 10);
    soma += p;
    peso = peso === 2 ? 1 : 2;
  }
  const r = soma % 10;
  return r === 0 ? 0 : 10 - r;
}

/** Fator de vencimento: conta dias desde 07/10/1997; em 22/02/2025 o ciclo recomeçou em 1000. */
function dataDoFator(fator: number): string | null {
  if (!fator) return null;
  const antigo = addDays('1997-10-07', fator);
  const novo = addDays('2025-02-22', fator - 1000);
  const hoje = todayISO();
  return Math.abs(diffDays(hoje, novo)) < Math.abs(diffDays(hoje, antigo)) ? novo : antigo;
}

function lerBoleto(d: string): CodigoLido | null {
  let barras: string;
  let avisos = '';
  if (d.length === 47) {
    const campos = [d.slice(0, 9), d.slice(10, 20), d.slice(21, 31)];
    const dvs = [d[9], d[20], d[31]].map(Number);
    if (campos.some((c, i) => mod10(c) !== dvs[i])) avisos = 'Algum número parece digitado errado. Confira o valor e a data.';
    barras = d.slice(0, 4) + d[32] + d.slice(33, 47) + d.slice(4, 9) + d.slice(10, 20) + d.slice(21, 31);
  } else if (d.length === 44 && d[0] !== '8') barras = d;
  else return null;
  const banco = barras.slice(0, 3);
  const fator = Number(barras.slice(5, 9));
  const valor = Number(barras.slice(9, 19));
  const nomeBanco = BANCOS[banco] ?? `banco ${banco}`;
  return {
    tipo: 'boleto',
    valor: valor || null,
    vencimento: dataDoFator(fator),
    descricao: 'Boleto',
    detalhe: `Boleto do ${nomeBanco}`,
    aviso: avisos || (!valor ? 'Este boleto não traz o valor no código: digite o valor.' : undefined),
  };
}

function lerConsumo(d: string): CodigoLido | null {
  let barras: string;
  if (d.length === 48 && d[0] === '8') barras = [0, 12, 24, 36].map((i) => d.slice(i, i + 11)).join('');
  else if (d.length === 44 && d[0] === '8') barras = d;
  else return null;
  const segmento = barras[1];
  const idValor = barras[2];
  const valor = idValor === '6' || idValor === '7' ? Number(barras.slice(4, 15)) : null;
  // Algumas concessionárias põem a data (AAAAMMDD) logo depois do código da empresa.
  let venc: string | null = null;
  const m = barras.slice(19, 27).match(/^(20\d{2})(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])$/);
  if (m) {
    const iso = `${m[1]}-${m[2]}-${m[3]}`;
    if (Math.abs(diffDays(todayISO(), iso)) < 400) venc = iso;
  }
  const nome = SEGMENTOS[segmento] ?? 'Conta de consumo';
  return {
    tipo: 'consumo',
    valor: valor || null,
    vencimento: venc,
    descricao: nome.split(' (')[0],
    detalhe: `Conta de consumo — ${nome}`,
    aviso: venc ? undefined : 'Contas de consumo geralmente não trazem a data no código: confira o vencimento.',
  };
}

function tlv(s: string): Map<string, string> {
  const out = new Map<string, string>();
  let i = 0;
  while (i + 4 <= s.length) {
    const id = s.slice(i, i + 2);
    const len = Number(s.slice(i + 2, i + 4));
    if (!Number.isFinite(len)) break;
    out.set(id, s.slice(i + 4, i + 4 + len));
    i += 4 + len;
  }
  return out;
}

function lerPix(s: string): CodigoLido | null {
  const t = s.trim();
  if (!t.startsWith('000201')) return null;
  const campos = tlv(t);
  const conta = tlv(campos.get('26') ?? '');
  if (!(conta.get('00') ?? '').toLowerCase().includes('br.gov.bcb.pix')) return null;
  const nome = (campos.get('59') ?? '').trim();
  const cidade = (campos.get('60') ?? '').trim();
  const valorTxt = campos.get('54');
  const valor = valorTxt ? Math.round(Number(valorTxt) * 100) : null;
  const titulo = nome ? nome.toLowerCase().replace(/(^|\s)\S/g, (x) => x.toUpperCase()) : 'Pix';
  return {
    tipo: 'pix',
    valor: valor && Number.isFinite(valor) ? valor : null,
    vencimento: null,
    descricao: nome ? `Pix — ${titulo}` : 'Pix',
    detalhe: `Pix para ${titulo}${cidade ? ` (${cidade.toLowerCase().replace(/(^|\s)\S/g, (x) => x.toUpperCase())})` : ''}`,
    aviso: valor ? undefined : 'Este Pix não traz o valor no código: digite o valor.',
  };
}

export function lerCodigo(texto: string): CodigoLido | null {
  const pix = lerPix(texto);
  if (pix) return pix;
  const d = texto.replace(/\D/g, '');
  return lerConsumo(d) ?? lerBoleto(d);
}
