// Gera um arquivo de agenda (.ics) com os vencimentos: importado no Google
// Agenda, no Outlook ou no celular, ele avisa no dia (e na véspera) de cada conta.
import { lancView } from '../db/ops';
import { addDays, addMonths, currentYm, fmtBRL, lastDay, todayISO } from './format';

function esc(s: string): string {
  return s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
}

function dobra(linha: string): string {
  // Linhas de no máximo 75 caracteres (regra do formato).
  const out: string[] = [];
  let resto = linha;
  while (resto.length > 74) {
    out.push(resto.slice(0, 74));
    resto = ` ${resto.slice(74)}`;
  }
  out.push(resto);
  return out.join('\r\n');
}

export function gerarIcs(meses: number, nomePlanilha: string, incluirEntradas: boolean): { texto: string; quantidade: number } {
  const hoje = todayISO();
  const ate = lastDay(addMonths(currentYm(), meses - 1));
  const itens = lancView(
    `l.status = 'aberto' AND l.vencimento >= ? AND l.vencimento <= ? ${incluirEntradas ? '' : "AND s.tipo = 'saida'"}`,
    [hoje, ate],
    'l.vencimento, l.id',
  );
  const carimbo = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const linhas = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Trifena//Financas//PT', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', `X-WR-CALNAME:${esc(`Trifena — ${nomePlanilha}`)}`];
  for (const l of itens) {
    const d = l.vencimento.replace(/-/g, '');
    const fimD = addDays(l.vencimento, 1).replace(/-/g, '');
    const entrada = l.tipo === 'entrada';
    const titulo = `${entrada ? 'Receber' : 'Pagar'}: ${l.descricao}${l.parcelas ? ` (${l.parcela}/${l.parcelas})` : ''} — ${fmtBRL(l.valor_previsto)}`;
    linhas.push(
      'BEGIN:VEVENT',
      `UID:tena-${l.id}-${d}@tena.local`,
      `DTSTAMP:${carimbo}`,
      `DTSTART;VALUE=DATE:${d}`,
      `DTEND;VALUE=DATE:${fimD}`,
      dobra(`SUMMARY:${esc(titulo)}`),
      dobra(`DESCRIPTION:${esc(`${l.secao_nome}${l.categoria_nome ? ` · ${l.categoria_nome}` : ''}. Gerado pelo Trifena (${nomePlanilha}).`)}`),
      'TRANSP:TRANSPARENT',
    );
    if (!entrada) {
      linhas.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${esc(titulo)}`, 'TRIGGER:-PT15H', 'END:VALARM');
      linhas.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${esc(titulo)}`, 'TRIGGER:PT9H', 'END:VALARM');
    }
    linhas.push('END:VEVENT');
  }
  linhas.push('END:VCALENDAR');
  return { texto: linhas.join('\r\n') + '\r\n', quantidade: itens.length };
}
