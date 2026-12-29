// Tena AI: entende frases do dia a dia ("abasteci o carro, 150 no crédito do Nubank",
// "paguei a fatura", "quanto posso gastar?") e as transforma em lançamentos, baixas e respostas.
// Tudo roda aqui mesmo, sem internet: são regras do português somadas ao que a planilha já
// sabe (nomes das contas e cartões, categorias e o histórico de lançamentos).
import { store } from './store';
import { _marcarPago, contaPadraoId, contas, criarLancamento, lancView, secoes } from './ops';
import { cartoes, criarCompra, excluirCompra, fatura, faturaAtual, faturaDaCompra } from './cartoes';
import { gastosPorCategoria, livreParaGastar, resumoMes, saldoDisponivelHoje, saldoHoje } from './calc';
import { simularCompra } from './analise';
import { addDays, addMonths, currentYm, dateInMonth, daysInMonth, diffDays, fmtBRL, fmtDayMonth, lastDay, monthName, plural, todayISO, weekday } from '../lib/format';
import type { Cartao, Categoria, Conta, LancamentoView, Secao } from './types';

// ---------- texto ----------

const MARCAS = /[\u0300-\u036f]/g;

/** Minúsculas e sem acentos. */
export function semAcento(t: string): string {
  return t.normalize('NFD').replace(MARCAS, '').toLowerCase();
}

/** Versão sem acentos com o mesmo comprimento do original, para recortar trechos dos dois juntos. */
function espelho(orig: string): string {
  let out = '';
  for (const ch of orig) {
    const n = semAcento(ch);
    out += n.length === ch.length ? n : ' '.repeat(ch.length);
  }
  return out;
}

/** Palavras que não dizem nada sozinhas. */
const VAZIAS = new Set(
  ('a o as os um uma uns umas de do da dos das no na nos nas em pelo pela pelos pelas por para pra pro com e ou que ' +
    'meu minha meus minhas seu sua hoje ontem amanha ja foi deu ai la isso esse essa este esta aquele aquela me eu nos ' +
    'reais real r conta contas valor total mais menos so mes dia vez vezes').split(' '),
);

const VERBOS_GASTO = new Set('paguei gastei comprei fiz coloquei botei passei usei torrei pagamos gastamos compramos custou deu foi saiu recebi recebemos ganhei ganhamos caiu entrou entraram quitei'.split(' '));
/** Palavras de "quando" e "como" que não fazem parte do nome do lançamento. */
const VERBOS_SOLTOS = new Set('vence vencem vencimento vou vai vamos pagar receber preciso tenho tem agendei agendado agendada programei devo deve paguei recebi'.split(' '));

function palavras(n: string): string[] {
  return n.split(/[^a-z0-9]+/).filter((p) => p.length >= 3 && !VAZIAS.has(p) && !/^\d+$/.test(p));
}

/** Uma frase com o controle do que já foi entendido (os trechos usados saem da descrição). */
class Frase {
  readonly orig: string;
  readonly n: string;
  private usado: boolean[];

  constructor(texto: string) {
    this.orig = texto.normalize('NFC').replace(/\s+/g, ' ').trim();
    this.n = espelho(this.orig);
    this.usado = Array(this.n.length).fill(false);
  }

  /** Procura `re` (com a flag g) só nos trechos ainda não usados. */
  achar(re: RegExp): RegExpExecArray[] {
    const r: RegExpExecArray[] = [];
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(this.n))) {
      if (!m[0].length) {
        re.lastIndex++;
        continue;
      }
      if (!this.tocaUsado(m.index, m.index + m[0].length)) r.push(m);
    }
    return r;
  }

  tem(re: RegExp): boolean {
    return this.achar(new RegExp(re.source, re.flags.includes('g') ? re.flags : `${re.flags}g`)).length > 0;
  }

  usar(ini: number, fim: number) {
    for (let i = ini; i < fim && i < this.usado.length; i++) this.usado[i] = true;
  }

  usarMatch(m: RegExpExecArray) {
    this.usar(m.index, m.index + m[0].length);
  }

  private tocaUsado(ini: number, fim: number) {
    for (let i = ini; i < fim; i++) if (this.usado[i]) return true;
    return false;
  }

  /** O original sem os trechos já entendidos. */
  sobra(): string {
    let s = '';
    for (let i = 0; i < this.orig.length; i++) s += this.usado[i] ? ' ' : this.orig[i];
    return s;
  }
}

// ---------- dinheiro ----------

const MOEDA = String.raw`(?:reais|real|conto|contos|pila|pilas|pratas|mangos)`;
const NUMERO = String.raw`(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d{1,2}))?`;

function centavos(inteiro: string, dec?: string): number {
  return Number(inteiro.replace(/\./g, '')) * 100 + (dec ? Number(dec.padEnd(2, '0').slice(0, 2)) : 0);
}

/** Lê um valor solto ("150", "R$ 1.234,50", "1,5 mil", "150.90"). */
export function lerValor(texto: string): number | null {
  const f = new Frase(texto);
  return acharValor(f)?.valor ?? null;
}

interface ValorAchado {
  valor: number;
  pontos: number;
  m: RegExpExecArray;
}

function acharValor(f: Frase, usar = true): ValorAchado | null {
  const re = new RegExp(
    String.raw`(?<![\w/.,])(r\$\s*)?(?:(\d+)\.(\d{1,2})(?![\d.,])|${NUMERO})(?![\d/])(\s*mil\b)?(\s*${MOEDA}\b)?`,
    'g',
  );
  const achados: ValorAchado[] = [];
  for (const m of f.achar(re)) {
    const [, rs, inteiroPonto, decPonto, inteiro, dec, mil, moeda] = m;
    let v = inteiroPonto !== undefined ? centavos(inteiroPonto, decPonto) : centavos(inteiro, dec);
    if (mil) v *= 1000;
    if (!v) continue;
    let pontos = 0;
    if (rs || moeda) pontos += 5;
    if (dec || decPonto || mil) pontos += 2;
    const antes = f.n.slice(Math.max(0, m.index - 14), m.index);
    if (/\b(de|por|deu|custou|foi|valor|total|paguei|gastei|recebi|ganhei|pago|pagar|receber|caiu|entrou)\s*$/.test(antes)) pontos += 2;
    if (v >= 1000) pontos += 1;
    achados.push({ valor: v, pontos, m });
  }
  if (!achados.length) return null;
  achados.sort((a, b) => b.pontos - a.pontos || b.valor - a.valor);
  if (usar) f.usarMatch(achados[0].m);
  return achados[0];
}

// ---------- datas ----------

const MESES = ['janeiro', 'fevereiro', 'marco', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const DIAS_SEMANA = ['domingo', 'segunda', 'terca', 'quarta', 'quinta', 'sexta', 'sabado'];

interface DataAchada {
  data: string;
  /** A data veio de um dia do mês sem mês ("dia 10"): pode ser deste mês ou do próximo. */
  soDia: boolean;
}

function dataValida(ano: number, mes: number, dia: number): string | null {
  if (mes < 1 || mes > 12 || dia < 1) return null;
  const ym = `${ano}-${String(mes).padStart(2, '0')}`;
  if (dia > daysInMonth(ym)) return null;
  return `${ym}-${String(dia).padStart(2, '0')}`;
}

function acharData(f: Frase, futuro: boolean): DataAchada | null {
  const hoje = todayISO();
  const [ano] = hoje.split('-').map(Number);
  const simples: [RegExp, number][] = [
    [/\bdepois de amanha\b/g, 2],
    [/\b(?:anteontem|antes de ontem)\b/g, -2],
    [/\bontem\b/g, -1],
    [/\bamanha\b/g, 1],
    [/\bhoje\b/g, 0],
  ];
  for (const [re, d] of simples) {
    const m = f.achar(re)[0];
    if (m) {
      f.usarMatch(m);
      return { data: addDays(hoje, d), soDia: false };
    }
  }
  // 15/12, 15/12/26, 15/12/2026
  let m = f.achar(/\b(?:(?:no|em|dia)\s+)?(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/g)[0];
  if (m) {
    const a = m[3] ? (m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3])) : ano;
    let d = dataValida(a, Number(m[2]), Number(m[1]));
    if (d && !m[3]) {
      // Sem ano: a data mais perto de hoje (dezembro digitado em janeiro é do ano passado).
      const outra = dataValida(a + (d < hoje ? 1 : -1), Number(m[2]), Number(m[1]));
      if (outra && Math.abs(diffDays(hoje, outra)) < Math.abs(diffDays(hoje, d))) d = outra;
    }
    if (d) {
      f.usarMatch(m);
      return { data: d, soDia: false };
    }
  }
  // 15 de dezembro, dia 15 de dezembro
  m = f.achar(new RegExp(String.raw`\b(?:(?:no|em)\s+)?(?:dia\s+)?(\d{1,2})\s+de\s+(${MESES.join('|')})(?:\s+de\s+(\d{4}))?\b`, 'g'))[0];
  if (m) {
    const mes = MESES.indexOf(m[2]) + 1;
    let d = dataValida(m[3] ? Number(m[3]) : ano, mes, Number(m[1]));
    if (d && !m[3]) {
      const outra = dataValida(ano + (d < hoje ? 1 : -1), mes, Number(m[1]));
      if (outra && Math.abs(diffDays(hoje, outra)) < Math.abs(diffDays(hoje, d))) d = outra;
    }
    if (d) {
      f.usarMatch(m);
      return { data: d, soDia: false };
    }
  }
  // dia 10 (deste mês, ou do próximo se já passou e a frase fala do futuro)
  m = f.achar(/\b(?:(?:no|todo|para o|pro)\s+)?dia\s+(\d{1,2})\b/g)[0];
  if (m) {
    const dia = Number(m[1]);
    let ym = currentYm();
    let d = dia <= daysInMonth(ym) ? dateInMonth(ym, dia) : null;
    if (d && futuro && d < hoje) {
      ym = addMonths(ym, 1);
      d = dia <= daysInMonth(ym) ? dateInMonth(ym, dia) : dateInMonth(ym, daysInMonth(ym));
    } else if (d && !futuro && d > hoje) {
      ym = addMonths(ym, -1);
      d = dia <= daysInMonth(ym) ? dateInMonth(ym, dia) : null;
    }
    if (d) {
      f.usarMatch(m);
      return { data: d, soDia: true };
    }
  }
  // sexta, na sexta-feira passada, quarta que vem
  m = f.achar(
    /\b(?:(?:na|no|nessa|nesta|essa|esta|neste|nesse|ultima|ultimo|proxima|proximo)\s+)?(domingo|segunda|terca|quarta|quinta|sexta|sabado)(?:[-\s]feira)?(?:\s+(passad[oa]|que vem))?\b/g,
  )[0];
  if (m) {
    const alvo = DIAS_SEMANA.indexOf(m[1]);
    const hojeDow = new Date(`${hoje}T12:00:00`).getDay();
    const praFrente = m[2] === 'que vem' || /^(proxim)/.test(m[0]) || (futuro && m[2] !== 'passado' && m[2] !== 'passada');
    let delta: number;
    if (praFrente) delta = ((alvo - hojeDow + 7) % 7) || 7;
    else delta = -(((hojeDow - alvo + 7) % 7) || (m[2] ? 7 : 0));
    f.usarMatch(m);
    return { data: addDays(hoje, delta), soDia: false };
  }
  return null;
}

// ---------- o que a planilha sabe ----------

function categoriasAtivas(): readonly Categoria[] {
  return store.all<Categoria>('SELECT * FROM categorias WHERE ativa = 1 ORDER BY ordem, nome');
}

/** Palavras que não identificam uma conta ou cartão ("Cartão principal" se reconhece por "principal"). */
const GENERICAS_NOME = new Set('cartao cartoes conta contas corrente credito debito banco digital meu minha de do da the'.split(' '));

interface Nome {
  frase: string;
  marcas: string[];
}

function nomeDe(nome: string): Nome {
  const n = semAcento(nome).replace(/[^a-z0-9]+/g, ' ').trim();
  return { frase: n, marcas: n.split(' ').filter((p) => p.length >= 2 && !GENERICAS_NOME.has(p)) };
}

/** Procura o nome de uma conta ou cartão na frase; devolve o trecho para marcar como usado. */
function acharNome(f: Frase, nome: string): RegExpExecArray | null {
  const nm = nomeDe(nome);
  const prep = String.raw`(?:(?:no|na|do|da|pelo|pela|com o|com a|com|em|via|pro|pra)\s+)?(?:(?:cartao|conta)\s+(?:de credito\s+|de debito\s+)?(?:do|da)?\s*)?`;
  const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (nm.frase.length >= 3) {
    const m = f.achar(new RegExp(String.raw`\b${prep}${esc(nm.frase).replace(/ /g, '\\s+')}\b`, 'g'))[0];
    if (m) return m;
  }
  for (const marca of nm.marcas) {
    if (marca.length < 3) continue;
    const m = f.achar(new RegExp(String.raw`\b${prep}${esc(marca)}\b`, 'g'))[0];
    if (m) return m;
  }
  return null;
}

interface Historico {
  descricao: string;
  n: string;
  categoria_id: number | null;
  secao_id: number;
  conta_id: number | null;
  valor: number;
  vezes: number;
  tipo: 'entrada' | 'saida';
}

let cacheHist: { revisao: number; lista: Historico[]; porPalavra: Map<string, Map<number, number>> } | null = null;

function historico() {
  if (cacheHist && cacheHist.revisao === store.revisao) return cacheHist;
  const lista = store
    .all<Omit<Historico, 'n'>>(
      `SELECT l.descricao AS descricao, l.categoria_id AS categoria_id, l.secao_id AS secao_id, l.conta_id AS conta_id,
              l.valor_previsto AS valor, count(*) AS vezes, s.tipo AS tipo
       FROM lancamentos l JOIN secoes s ON s.id = l.secao_id
       WHERE l.status <> 'cancelado' AND s.sistema IS NULL AND s.ativa = 1 AND l.cartao_id IS NULL AND l.meta_id IS NULL AND trim(l.descricao) <> ''
       GROUP BY lower(trim(l.descricao)), s.tipo
       UNION ALL
       SELECT co.descricao, co.categoria_id, NULL, NULL, co.valor, count(*), 'saida'
       FROM compras co WHERE trim(co.descricao) <> '' GROUP BY lower(trim(co.descricao))`,
    )
    .map((h) => ({ ...h, n: semAcento(h.descricao).trim() }));
  const porPalavra = new Map<string, Map<number, number>>();
  for (const h of lista) {
    if (!h.categoria_id) continue;
    for (const p of new Set(palavras(h.n))) {
      const m = porPalavra.get(p) ?? new Map<number, number>();
      m.set(h.categoria_id, (m.get(h.categoria_id) ?? 0) + h.vezes);
      porPalavra.set(p, m);
    }
  }
  cacheHist = { revisao: store.revisao, lista, porPalavra };
  return cacheHist;
}

// Palavras comuns e as categorias que costumam combinar com elas (na ordem de preferência).
const DICIONARIO: { tipo: 'entrada' | 'saida'; palavras: string[]; categorias: string[] }[] = [
  { tipo: 'saida', palavras: ['abasteci', 'abastecer', 'abastecimento', 'gasolina', 'etanol', 'alcool', 'diesel', 'combustivel', 'posto', 'uber', '99', 'taxi', 'onibus', 'metro', 'trem', 'bilhete', 'estacionamento', 'estacionei', 'pedagio', 'oficina', 'mecanico', 'pneu', 'lavagem', 'carro', 'moto', 'scooter', 'ipva', 'licenciamento', 'multa', 'seguro do carro', 'revisao'], categorias: ['combustivel', 'transporte', 'carro', 'veiculo', 'veiculos', 'moto', 'locomocao'] },
  { tipo: 'saida', palavras: ['mercado', 'supermercado', 'feira', 'hortifruti', 'sacolao', 'acougue', 'atacadao', 'assai', 'carrefour', 'compras do mes', 'mercadinho', 'quitanda'], categorias: ['mercado', 'supermercado', 'alimentacao', 'comida', 'casa'] },
  { tipo: 'saida', palavras: ['almoco', 'almocei', 'jantar', 'jantei', 'lanche', 'lanchei', 'cafe', 'cafezinho', 'restaurante', 'ifood', 'rappi', 'pizza', 'hamburguer', 'sushi', 'padaria', 'marmita', 'delivery', 'sorvete', 'acai', 'pastel', 'cerveja', 'bar', 'boteco'], categorias: ['restaurantes', 'cafes e restaurantes', 'alimentacao', 'comida', 'lazer'] },
  { tipo: 'saida', palavras: ['farmacia', 'remedio', 'remedios', 'drogaria', 'medico', 'consulta', 'exame', 'exames', 'dentista', 'hospital', 'plano de saude', 'psicologo', 'terapia', 'fisioterapia', 'vacina', 'oculos'], categorias: ['saude', 'farmacia', 'medicos'] },
  { tipo: 'saida', palavras: ['academia', 'personal', 'pilates', 'natacao', 'crossfit'], categorias: ['academia', 'esporte', 'esportes', 'saude', 'lazer'] },
  { tipo: 'saida', palavras: ['aluguel', 'condominio', 'iptu', 'financiamento da casa', 'prestacao do apartamento', 'reforma', 'faxina', 'diarista', 'moveis'], categorias: ['moradia', 'condominio e aluguel', 'casa', 'aluguel'] },
  { tipo: 'saida', palavras: ['luz', 'energia', 'enel', 'cpfl', 'eletropaulo', 'light', 'cemig', 'copel'], categorias: ['luz', 'energia', 'contas da casa', 'moradia'] },
  { tipo: 'saida', palavras: ['agua', 'sabesp', 'esgoto', 'cedae', 'copasa'], categorias: ['agua', 'contas da casa', 'moradia'] },
  { tipo: 'saida', palavras: ['gas', 'comgas', 'botijao'], categorias: ['gas', 'contas da casa', 'moradia'] },
  { tipo: 'saida', palavras: ['internet', 'wifi', 'conta do celular', 'conta de celular', 'plano do celular', 'plano de celular', 'telefone', 'vivo', 'claro', 'tim', 'net', 'recarga'], categorias: ['internet e telefone', 'internet e celular', 'contas da casa', 'moradia'] },
  { tipo: 'saida', palavras: ['tv', 'televisao', 'celular', 'iphone', 'notebook', 'computador', 'fone', 'tablet', 'ipad', 'videogame', 'geladeira', 'fogao', 'microondas', 'maquina de lavar', 'eletronico', 'eletronicos', 'eletrodomestico', 'ar condicionado', 'ventilador'], categorias: ['eletronicos', 'eletrodomesticos', 'casa', 'compras', 'outros gastos'] },
  { tipo: 'saida', palavras: ['escola', 'faculdade', 'fiap', 'curso', 'mensalidade', 'livro', 'livros', 'material escolar', 'apostila', 'aula', 'aulas', 'ingles'], categorias: ['educacao', 'escola e faculdade', 'estudos'] },
  { tipo: 'saida', palavras: ['cinema', 'show', 'teatro', 'ingresso', 'viagem', 'hotel', 'passeio', 'festa', 'balada', 'jogo', 'game', 'steam', 'playstation', 'xbox', 'parque', 'museu'], categorias: ['lazer', 'entretenimento', 'diversao', 'viagens'] },
  { tipo: 'saida', palavras: ['netflix', 'spotify', 'disney', 'hbo', 'max', 'prime', 'youtube', 'deezer', 'globoplay', 'streaming', 'icloud', 'assinatura'], categorias: ['assinaturas', 'streaming', 'lazer'] },
  { tipo: 'saida', palavras: ['pet', 'racao', 'veterinario', 'petshop', 'banho e tosa', 'cachorro', 'gato'], categorias: ['pets', 'pet', 'animais'] },
  { tipo: 'saida', palavras: ['imposto', 'impostos', 'das', 'mei', 'irpf', 'darf', 'taxa', 'tarifa', 'anuidade', 'iss', 'inss'], categorias: ['impostos e taxas', 'impostos (das, ir)', 'impostos', 'taxas'] },
  { tipo: 'saida', palavras: ['palheta', 'palhetas', 'cana', 'canas', 'oboe', 'corne', 'instrumento', 'partitura', 'partituras', 'corda', 'cordas', 'microfone', 'equipamento', 'material', 'estante', 'metronomo', 'afinador'], categorias: ['equipamento e material', 'equipamento', 'trabalho'] },
  { tipo: 'saida', palavras: ['roupa', 'roupas', 'camisa', 'camiseta', 'calca', 'tenis', 'sapato', 'vestido', 'blusa', 'jaqueta', 'shopping'], categorias: ['vestuario', 'roupas', 'compras', 'lazer'] },
  { tipo: 'saida', palavras: ['cabelo', 'barbeiro', 'barbearia', 'salao', 'manicure', 'perfume', 'cosmetico', 'cosmeticos', 'maquiagem'], categorias: ['cuidados pessoais', 'beleza', 'higiene'] },
  { tipo: 'saida', palavras: ['presente', 'presentes', 'aniversario', 'amigo secreto', 'amigo ladrao', 'natal'], categorias: ['presentes', 'lazer'] },
  { tipo: 'saida', palavras: ['bebe', 'fralda', 'fraldas', 'pediatra', 'creche', 'leite'], categorias: ['filhos', 'bebe', 'familia', 'saude'] },
  { tipo: 'entrada', palavras: ['salario', 'holerite', 'pagamento do mes', 'adiantamento', 'vale'], categorias: ['salario', 'renda'] },
  { tipo: 'entrada', palavras: ['cache', 'caches', 'concerto', 'apresentacao', 'show', 'orquestra', 'gig', 'casamento', 'evento'], categorias: ['caches', 'renda extra', 'servicos e vendas', 'renda', 'outras entradas'] },
  { tipo: 'entrada', palavras: ['aula', 'aulas', 'aluno', 'alunos', 'masterclass'], categorias: ['aulas', 'renda extra', 'servicos e vendas', 'renda', 'outras entradas'] },
  { tipo: 'entrada', palavras: ['aposentadoria', 'beneficio', 'pensao'], categorias: ['aposentadoria', 'renda', 'outras entradas'] },
  { tipo: 'entrada', palavras: ['venda', 'vendi', 'servico', 'freela', 'freelance', 'job', 'projeto'], categorias: ['servicos e vendas', 'renda extra', 'outras entradas', 'renda'] },
  { tipo: 'entrada', palavras: ['reembolso', 'estorno', 'devolucao', 'cashback', 'rendimento', 'rendimentos', 'dividendo', 'dividendos', 'juros'], categorias: ['outras entradas', 'renda extra', 'renda'] },
];

function contemPalavra(n: string, p: string): boolean {
  return new RegExp(String.raw`(?<![a-z0-9])${p.replace(/ /g, '\\s+')}(?![a-z0-9])`).test(n);
}

function escolherCategoria(tipo: 'entrada' | 'saida', textoN: string): number | null {
  const cats = categoriasAtivas().filter((c) => c.tipo === tipo);
  if (!cats.length) return null;
  const porNome = new Map(cats.map((c) => [semAcento(c.nome).trim(), c]));
  const pontos = new Map<number, number>();
  const somar = (id: number, p: number) => pontos.set(id, (pontos.get(id) ?? 0) + p);
  // O nome da categoria escrito na frase ("lazer", "saúde") vale muito.
  for (const c of cats) {
    const nm = semAcento(c.nome).trim();
    if (nm.length >= 3 && contemPalavra(textoN, nm)) somar(c.id, 6);
  }
  // Dicionário de palavras comuns.
  for (const d of DICIONARIO) {
    if (d.tipo !== tipo || !d.palavras.some((p) => contemPalavra(textoN, p))) continue;
    const achadas = d.categorias.map((nome) => porNome.get(nome)).filter((c): c is Categoria => !!c);
    achadas.forEach((c, i) => somar(c.id, i === 0 ? 4 : 3 - Math.min(i, 2) * 0.5));
  }
  // O que a pessoa já fez: palavras de lançamentos antigos e as categorias que ela usou.
  const h = historico();
  for (const p of new Set(palavras(textoN))) {
    const m = h.porPalavra.get(p);
    if (!m) continue;
    for (const [catId, vezes] of m) if (cats.some((c) => c.id === catId)) somar(catId, Math.min(3, vezes) * 1.2);
  }
  let melhor: number | null = null;
  let max = 0;
  for (const [id, p] of pontos) if (p > max) [melhor, max] = [id, p];
  return max >= 2 ? melhor : null;
}

function secaoPara(tipo: 'entrada' | 'saida', categoriaId: number | null, descN: string): number | null {
  const lista = secoes().filter((s) => s.tipo === tipo && !s.sistema);
  if (!lista.length) return null;
  const ids = new Set(lista.map((s) => s.id));
  const h = historico().lista.filter((x) => x.tipo === tipo && x.secao_id && ids.has(x.secao_id));
  const igual = h.find((x) => x.n === descN);
  if (igual) return igual.secao_id;
  if (categoriaId) {
    const r = store.get<{ secao_id: number }>(
      `SELECT l.secao_id FROM lancamentos l JOIN secoes s ON s.id = l.secao_id
       WHERE l.categoria_id = ? AND s.tipo = ? AND s.sistema IS NULL AND s.ativa = 1 AND l.recorrencia_id IS NULL
       GROUP BY l.secao_id ORDER BY count(*) DESC LIMIT 1`,
      [categoriaId, tipo],
    );
    if (r && ids.has(r.secao_id)) return r.secao_id;
  }
  if (tipo === 'saida') {
    const extra = lista.find((s) => /extra|variav|dia a dia|avuls|diversos/.test(semAcento(s.nome)));
    if (extra) return extra.id;
    // A seção com mais lançamentos avulsos (sem repetição).
    const r = store.get<{ secao_id: number }>(
      `SELECT l.secao_id FROM lancamentos l JOIN secoes s ON s.id = l.secao_id
       WHERE s.tipo = 'saida' AND s.sistema IS NULL AND s.ativa = 1 AND l.recorrencia_id IS NULL
       GROUP BY l.secao_id ORDER BY count(*) DESC LIMIT 1`,
    );
    if (r && ids.has(r.secao_id)) return r.secao_id;
  }
  return lista[0].id;
}

// ---------- o que a frase quer ----------

export type Forma = { tipo: 'conta'; contaId: number } | { tipo: 'cartao'; cartaoId: number };

export interface Lancar {
  acao: 'lancar';
  tipo: 'entrada' | 'saida';
  descricao: string;
  /** Total (no cartão) ou valor de cada parcela (na conta). Em centavos. */
  valor: number | null;
  data: string;
  pago: boolean;
  forma: Forma | null;
  parcelas: number;
  mensal: boolean;
  categoriaId: number | null;
  secaoId: number | null;
  /** O que o Tena deduziu sozinho (para mostrar "conta padrão" etc.). */
  formaPadrao: boolean;
  /** O valor dito é o de cada parcela ("10x de 300"), não o total. */
  valorEhParcela: boolean;
}

export interface Pagar {
  acao: 'pagar';
  ids: number[];
  valor: number | null;
  data: string;
}

export type Assunto = 'livre' | 'comprar' | 'saldo' | 'gastos' | 'vencimentos' | 'fatura' | 'resumo' | 'receber' | 'ajuda' | 'oi' | 'obrigado';

export interface Pergunta {
  acao: 'pergunta';
  assunto: Assunto;
  texto: string;
}

export interface Opcao {
  rotulo: string;
  /** O que muda no pedido quando a opção é escolhida. */
  aplicar: Partial<Lancar> | { pagarIds: number[] } | { novo: true };
}

export interface Falta {
  acao: 'falta';
  pergunta: string;
  opcoes: Opcao[];
  /** O pedido até aqui: a próxima mensagem completa o que falta. */
  pedido: Lancar | Pagar;
  campo: 'valor' | 'forma' | 'qual';
  /** Se a pessoa disser que não é nenhuma das opções: o lançamento novo que a frase descreve. */
  alternativa?: Intencao;
}

/** Uma resposta pronta, sem fazer nada (ex.: não achou a fatura). */
export interface Aviso {
  acao: 'aviso';
  texto: string;
}

export interface NaoEntendi {
  acao: 'nao-entendi';
}

export type Intencao = Lancar | Pagar | Pergunta | Falta | Aviso | NaoEntendi;

const RE_PAGAR = /\b(paguei|quitei|pagamos|ja paguei|dei baixa|baixa n[ao]|pago|paga|paguei a|paguei o)\b/;
const RE_RECEBER = /\b(recebi|recebemos|caiu|cairam|entrou|entraram|me pagaram|me pagou|depositaram|ganhei|ganhamos|me transferiram|me mandaram)\b/;
const RE_FUTURO = /\b(vou|vai|vamos|irei|preciso|tenho que|tem que|vence|vencem|vencimento|agendei|agendad[oa]|programei|a pagar|a receber|pagar|receber|devo)\b/;
const RE_PERGUNTA = /^(quanto|quantos|quantas|qual|quais|quando|onde|como|o que|oque|tem |ha |existe|me (mostra|diz|fala)|mostra|lista|resumo|saldo|livre|ajuda)\b/;

const RE_ENTRADA_SEM_VERBO = /\b(salario|cache|caches|aposentadoria|holerite|reembolso|estorno|rendimento|rendimentos|dividendos|cashback)\b/;

/** Entende uma frase. `pendente` é o pedido que esperava uma resposta (o valor, a forma...). */
export function interpretar(texto: string, pendente?: Falta | null): Intencao {
  const limpo = texto.trim();
  if (!limpo) return { acao: 'nao-entendi' };
  if (pendente) {
    const completo = completar(pendente, limpo);
    if (completo) return completo;
  }
  const f = new Frase(limpo);
  const n = f.n;

  const saudacao = /^(oi|ola|ei|opa|e ai|bom dia|boa tarde|boa noite|obrigad[oa]|valeu|brigad[oa])\b/.exec(n);
  if (saudacao && n.replace(/[^a-z ]/g, '').trim().split(/\s+/).length <= 4) {
    return { acao: 'pergunta', assunto: /^(obrigad|valeu|brigad)/.test(saudacao[1]) ? 'obrigado' : 'oi', texto: n };
  }
  if (RE_PERGUNTA.test(n) || /\?\s*$/.test(n)) {
    return pergunta(n) ?? { acao: 'nao-entendi' };
  }

  const recebendo = RE_RECEBER.test(n);
  const pagando = RE_PAGAR.test(n) && !recebendo;
  const futuro = RE_FUTURO.test(n) && !/\b(paguei|recebi|gastei|comprei)\b/.test(n);

  // Parcelas e repetição (antes do valor, para "10x de 300" não confundir).
  let parcelas = 1;
  let valorParcela: number | null = null;
  const reParc = /\b(?:em\s+|parcelad[oa]s?\s+(?:em\s+)?|dividid[oa]s?\s+em\s+)?(\d{1,2})\s*(?:x|vezes|parcelas?)(?![a-z])/g;
  const mp = f.achar(reParc)[0];
  if (mp && Number(mp[1]) >= 2 && Number(mp[1]) <= 48) {
    parcelas = Number(mp[1]);
    f.usarMatch(mp);
    const resto = f.n.slice(mp.index + mp[0].length);
    const mv = new RegExp(String.raw`^\s*(?:de\s+|x\s*)?(r\$\s*)?${NUMERO}(?![\d/])(\s*${MOEDA}\b)?`).exec(resto);
    if (mv) {
      valorParcela = centavos(mv[2], mv[3]);
      f.usar(mp.index + mp[0].length, mp.index + mp[0].length + mv[0].length);
    }
  }
  for (const m of f.achar(/\bsem juros\b/g)) f.usarMatch(m);
  let mensal = false;
  for (const m of f.achar(/\b(?:todo mes|todos os meses|por mes|ao mes|mensal(?:mente)?|assinatura|assinei|\/mes)\b/g)) {
    mensal = true;
    f.usarMatch(m);
  }

  // Datas e horas (antes do valor, para "dia 15" e "15/12" não virarem dinheiro).
  const dataAchada = acharData(f, futuro);
  for (const m of f.achar(/\b(?:as\s+)?\d{1,2}\s*h(?:\d{2})?\b|\b\d{1,2}:\d{2}\b/g)) f.usarMatch(m);
  for (const m of f.achar(/\b\d+(?:[.,]\d+)?\s*(?:litros?|l|kg|quilos?|g|gramas?|km|unidades?|un)\b/g)) f.usarMatch(m);
  for (const m of f.achar(/\bfinal\s+\d{4}\b/g)) f.usarMatch(m);

  const valorAchado = acharValor(f);
  let valor = valorAchado?.valor ?? null;
  if (valorParcela) valor = valorParcela;

  // Forma de pagamento: cartão, conta, ou os nomes que a pessoa deu a eles.
  const listaCartoes = cartoes();
  const listaContas = contas();
  const cartaoAchado = listaCartoes.map((c) => ({ c, m: acharNome(f, c.nome) })).find((x) => x.m);
  const contaAchada = listaContas.map((c) => ({ c, m: acharNome(f, c.nome) })).find((x) => x.m);
  if (cartaoAchado?.m) f.usarMatch(cartaoAchado.m);
  if (contaAchada?.m && contaAchada.m !== cartaoAchado?.m) f.usarMatch(contaAchada.m);
  let disseCredito = false;
  for (const m of f.achar(/\b(?:(?:no|na|pelo|pela|em|com o|com|via)\s+)?(?:cartao(?:\s+de\s+credito)?|credito)\b/g)) {
    disseCredito = true;
    f.usarMatch(m);
  }
  let disseConta = false;
  let meio: string | null = null;
  for (const m of f.achar(/\b(?:(?:no|na|pelo|pela|via|em|com o|com)\s+)?(debito|pix|dinheiro|especie|transferencia|ted|doc)\b/g)) {
    disseConta = true;
    meio ??= m[1];
    f.usarMatch(m);
  }
  for (const m of f.achar(/\b(?:no|via|pelo|em|com)\s+(?:boleto|carne|crediario)\b/g)) {
    disseConta = true;
    meio ??= 'boleto';
    f.usarMatch(m);
  }
  for (const m of f.achar(/\b(?:na|da|pela)\s+conta\b(?!\s+d[eoa])/g)) {
    disseConta = true;
    f.usarMatch(m);
  }
  if (parcelas > 1 && !disseConta) disseCredito = true;

  // Baixa numa conta que já existe ("paguei a luz", "recebi o salário").
  const candidatos = pagando || recebendo ? candidatosParaBaixa(f, recebendo ? 'entrada' : 'saida', valor, cartaoAchado?.c ?? null) : [];
  if (candidatos.some((c) => c.forte)) return pedidoDeBaixa(candidatos, valor, dataAchada?.data ?? null, null)!;
  if (pagando && /\bfatura\b/.test(n) && !candidatos.length) {
    return { acao: 'aviso', texto: cartaoAchado ? `Não achei fatura em aberto do ${cartaoAchado.c.nome}.` : 'Não achei fatura em aberto.' };
  }
  // Transferência entre as próprias contas não é gasto: o Trifena ainda não tem um jeito próprio para ela.
  if (/\b(transferi|transferir|guardei|guardar|apliquei|investi|resgatei|depositei)\b/.test(n) && contaAchada && !cartaoAchado) {
    return {
      acao: 'aviso',
      texto: 'Transferência entre as suas contas ainda não tem um jeito próprio no Trifena, então não lancei nada. Para separar dinheiro todo mês, use uma meta na aba Metas.',
    };
  }

  const tipo: 'entrada' | 'saida' = recebendo || (!pagando && !/\b(paguei|gastei|comprei)\b/.test(n) && RE_ENTRADA_SEM_VERBO.test(n)) ? 'entrada' : 'saida';

  // Descrição: o que sobrou da frase, sem verbos genéricos nem preposições soltas.
  let desc = f.sobra().replace(/[,;:.!?]+/g, ' ').replace(/\s+/g, ' ').trim();
  // "pix de 50 pro João" vira "Pix para João".
  const paraAlguem = /^(?:(?:de|uns?|umas?)\s+)*(?:pro|pra|para|p\/)\s+(.+)$/i.exec(desc);
  if (paraAlguem && meio && /^(pix|transferencia|ted|doc)$/.test(meio)) desc = `${meio === 'pix' ? 'Pix' : 'Transferência'} para ${paraAlguem[1]}`;
  const pal = desc.split(' ');
  while (pal.length && (VERBOS_GASTO.has(semAcento(pal[0])) || /^(ja|eu|hoje|agora)$/.test(semAcento(pal[0])))) pal.shift();
  while (pal.length && /^(o|a|os|as|um|uma|de|do|da|no|na|em|com|pelo|pela|pra|pro|para|por|e)$/.test(semAcento(pal[0]))) pal.shift();
  while (pal.length && /^(o|a|os|as|um|uma|de|do|da|dos|das|no|na|em|com|pelo|pela|pra|pro|para|por|e|que|reais|real)$/.test(semAcento(pal[pal.length - 1]))) pal.pop();
  desc = pal.filter((w, i) => !(VERBOS_SOLTOS.has(semAcento(w)) || (i === 0 && VERBOS_GASTO.has(semAcento(w))))).join(' ');
  desc = desc.replace(/^(?:(?:o|a|os|as|um|uma|de|do|da|no|na|em|com)\s+)+/i, '').replace(/(?:\s+(?:o|a|os|as|de|do|da|no|na|em|com|e))+$/i, '').trim();
  const descN = semAcento(desc).trim();
  const hist = historico().lista.find((x) => x.n === descN && x.tipo === tipo);
  if (hist) desc = hist.descricao;

  const textoN = semAcento(`${desc} ${f.n}`);
  const categoriaId = hist?.categoria_id ?? escolherCategoria(tipo, textoN);
  const VERBO_NOME: Record<string, string> = { almocei: 'Almoço', jantei: 'Jantar', lanchei: 'Lanche', abasteci: 'Combustível', estacionei: 'Estacionamento' };
  if (VERBO_NOME[semAcento(desc).trim()]) desc = VERBO_NOME[semAcento(desc).trim()];
  if (!desc) {
    const cat = categoriaId ? categoriasAtivas().find((c) => c.id === categoriaId) : null;
    desc = cat ? cat.nome : tipo === 'entrada' ? 'Entrada' : 'Gasto';
  } else {
    desc = desc.charAt(0).toUpperCase() + desc.slice(1);
  }

  if (valor === null && !dataAchada && !cartaoAchado && !contaAchada && !disseCredito && !disseConta && !categoriaId && desc.split(' ').length > 6) {
    return { acao: 'nao-entendi' };
  }

  const hoje = todayISO();
  const data = dataAchada?.data ?? hoje;
  const aindaVai = futuro || data > hoje;

  let forma: Forma | null = null;
  let formaPadrao = false;
  if (tipo === 'saida' && cartaoAchado && contaAchada && !disseCredito && !disseConta) {
    forma = null; // mesmo nome nos dois: pergunta
  } else if (tipo === 'saida' && (cartaoAchado && !disseConta)) {
    forma = { tipo: 'cartao', cartaoId: cartaoAchado.c.id };
  } else if (tipo === 'saida' && disseCredito && !disseConta) {
    if (listaCartoes.length === 1) forma = { tipo: 'cartao', cartaoId: listaCartoes[0].id };
    else forma = null;
  } else if (contaAchada) {
    forma = { tipo: 'conta', contaId: contaAchada.c.id };
  } else {
    const padrao = (tipo === 'saida' && /\b(dinheiro|especie)\b/.test(n) ? listaContas.find((c) => c.tipo === 'carteira')?.id : null) ?? contaPadraoId();
    if (padrao) {
      forma = { tipo: 'conta', contaId: padrao };
      formaPadrao = !disseConta;
    }
  }

  const pedido: Lancar = {
    acao: 'lancar',
    tipo,
    descricao: desc,
    valor,
    data,
    pago: !aindaVai,
    forma,
    parcelas,
    mensal,
    categoriaId,
    secaoId: forma?.tipo === 'cartao' ? null : secaoPara(tipo, categoriaId, semAcento(desc).trim()),
    formaPadrao,
    valorEhParcela: valorParcela !== null,
  };
  const novo = conferir(pedido, cartaoAchado?.c ?? null, contaAchada?.c ?? null);
  if (candidatos.length) return pedidoDeBaixa(candidatos, valor, dataAchada?.data ?? null, novo) ?? novo;
  return novo;
}

/** Vê se falta algo para lançar e, se faltar, monta a pergunta. */
function conferir(p: Lancar, cartao: Cartao | null, conta: Conta | null): Intencao {
  if (p.valor === null) {
    const hist = historico().lista.find((x) => x.n === semAcento(p.descricao).trim() && x.tipo === p.tipo);
    return {
      acao: 'falta',
      campo: 'valor',
      pergunta: p.tipo === 'entrada' ? `Quanto entrou de “${p.descricao}”?` : `Qual foi o valor de “${p.descricao}”?`,
      opcoes: hist ? [{ rotulo: `${fmtBRL(hist.valor)}, como da última vez`, aplicar: { valor: hist.valor } }] : [],
      pedido: p,
    };
  }
  if (!p.forma) {
    if (cartao && conta) {
      return {
        acao: 'falta',
        campo: 'forma',
        pergunta: `Foi no crédito do cartão ${cartao.nome} ou na conta ${conta.nome} (débito ou Pix)?`,
        opcoes: [
          { rotulo: `Crédito, cartão ${cartao.nome}`, aplicar: { forma: { tipo: 'cartao', cartaoId: cartao.id }, secaoId: null } },
          { rotulo: `Débito ou Pix, conta ${conta.nome}`, aplicar: { forma: { tipo: 'conta', contaId: conta.id }, secaoId: secaoPara(p.tipo, p.categoriaId, semAcento(p.descricao)) } },
        ],
        pedido: p,
      };
    }
    const lista = cartoes();
    if (lista.length) {
      return {
        acao: 'falta',
        campo: 'forma',
        pergunta: 'Em qual cartão?',
        opcoes: lista.map((c) => ({ rotulo: c.nome, aplicar: { forma: { tipo: 'cartao', cartaoId: c.id }, secaoId: null } })),
        pedido: p,
      };
    }
    const padrao = contaPadraoId();
    if (!padrao) return { acao: 'nao-entendi' };
    p.forma = { tipo: 'conta', contaId: padrao };
    p.secaoId = secaoPara(p.tipo, p.categoriaId, semAcento(p.descricao));
  }
  return p;
}

/** A resposta a uma pergunta do Tena ("Quanto foi?", "Em qual cartão?"). */
function completar(pend: Falta, resposta: string): Intencao | null {
  const pedido = { ...pend.pedido } as Lancar | Pagar;
  if (pend.campo === 'valor') {
    const v = lerValor(resposta);
    if (v === null) return null;
    if (pedido.acao === 'lancar') {
      pedido.valor = v;
      return conferir(pedido, null, null);
    }
    pedido.valor = v;
    return pedido;
  }
  const r = semAcento(resposta).trim();
  const escolhida = pend.opcoes.find((o) => semAcento(o.rotulo).includes(r) || r.includes(semAcento(o.rotulo)));
  if (escolhida) return aplicarOpcao(pend, escolhida);
  if (pend.campo === 'qual') {
    if (/^(nao|outr[oa]|nov[oa]|nenhum[a]?)\b/.test(r)) {
      const o = pend.opcoes.find((x) => 'novo' in x.aplicar) ?? pend.opcoes.find((x) => 'pagarIds' in x.aplicar && !(x.aplicar as { pagarIds: number[] }).pagarIds.length);
      if (o) return aplicarOpcao(pend, o);
    }
    if (/^(sim|isso|essa|esse|pode|ok|claro|aham|uhum)\b/.test(r) && pend.opcoes[0]) return aplicarOpcao(pend, pend.opcoes[0]);
  }
  if (pend.campo === 'forma' && pedido.acao === 'lancar') {
    if (/credito|cartao/.test(r)) {
      const o = pend.opcoes.find((x) => 'forma' in x.aplicar && (x.aplicar as Partial<Lancar>).forma?.tipo === 'cartao');
      if (o) return aplicarOpcao(pend, o);
    }
    if (/debito|pix|conta|dinheiro/.test(r)) {
      const o = pend.opcoes.find((x) => 'forma' in x.aplicar && (x.aplicar as Partial<Lancar>).forma?.tipo === 'conta');
      if (o) return aplicarOpcao(pend, o);
    }
    const c = cartoes().find((x) => semAcento(x.nome).includes(r) || r.includes(semAcento(x.nome)));
    if (c) return aplicarOpcao(pend, { rotulo: c.nome, aplicar: { forma: { tipo: 'cartao', cartaoId: c.id }, secaoId: null } });
  }
  return null;
}

/** Aplica a opção escolhida (um botão da conversa) e devolve o pedido completo ou a próxima pergunta. */
export function aplicarOpcao(pend: Falta, o: Opcao): Intencao {
  if ('novo' in o.aplicar) return pend.alternativa ?? { acao: 'nao-entendi' };
  if ('pagarIds' in o.aplicar) {
    const p = pend.pedido as Pagar;
    return { ...p, ids: o.aplicar.pagarIds };
  }
  const p = { ...(pend.pedido as Lancar), ...o.aplicar } as Lancar;
  return conferir(p, null, null);
}

const GENERICAS_BAIXA = new Set('conta contas boleto mes deste desse este esse parcela valor hoje ontem agora tudo inteira inteiro'.split(' '));
const VERBOS_BAIXA = /^(paguei|quitei|pagamos|pago|paga|recebi|recebemos|caiu|cairam|entrou|entraram|baixa|dei|ganhei|depositaram|pagaram|pagou)$/;

interface Candidato {
  l: LancamentoView;
  pontos: number;
  /** Todas as palavras da frase batem e o valor (se dito) também. */
  forte: boolean;
}

/** As contas em aberto que combinam com a frase (para dar baixa), da que mais combina para a que menos. */
function candidatosParaBaixa(f: Frase, tipo: 'entrada' | 'saida', valor: number | null, cartao: Cartao | null): Candidato[] {
  const hoje = todayISO();
  const abertos = lancView(
    "l.status = 'aberto' AND s.tipo = ? AND l.vencimento BETWEEN ? AND ?",
    [tipo, addDays(hoje, -90), addDays(hoje, 45)],
    'l.vencimento, l.id',
  );
  if (!abertos.length) return [];
  const pals = [...new Set(palavras(semAcento(f.sobra())))].filter((p) => !VERBOS_BAIXA.test(p) && !GENERICAS_BAIXA.has(p));
  const falaFatura = /\b(fatura|cartao)\b/.test(f.n);
  const nomesCartoes = new Map(cartoes(true).map((c) => [c.id, c]));
  return abertos
    .map((l) => {
      const alvoN = semAcento(`${l.descricao} ${l.categoria_nome ?? ''} ${l.cartao_id ? `fatura cartao ${nomesCartoes.get(l.cartao_id)?.nome ?? ''}` : ''}`);
      const batem = pals.filter((p) => contemPalavra(alvoN, p));
      let pontos = batem.length * 2 - (pals.length - batem.length);
      if (l.cartao_id && falaFatura) pontos += 2;
      if (cartao && l.cartao_id === cartao.id) pontos += 3;
      if (cartao && l.cartao_id && l.cartao_id !== cartao.id) pontos -= 4;
      if (!l.cartao_id && falaFatura && !batem.length) pontos -= 2;
      const valorBate = valor === null ? null : Math.abs(l.valor_previsto - valor) <= Math.max(100, l.valor_previsto * 0.1);
      if (valorBate === true) pontos += 1;
      if (valorBate === false) pontos -= 1;
      const todas = batem.length === pals.length || (!!l.cartao_id && (falaFatura || (!!cartao && l.cartao_id === cartao.id)) && batem.length >= pals.length - 1);
      return { l, pontos, forte: todas && valorBate !== false };
    })
    .filter((c) => c.pontos >= 2)
    .sort((a, b) => Number(b.forte) - Number(a.forte) || b.pontos - a.pontos || a.l.vencimento.localeCompare(b.l.vencimento));
}

/** Um por descrição: do mesmo lançamento em vários meses, fica o mais antigo em aberto. */
function distintos(lista: Candidato[]): Candidato[] {
  const vistos = new Map<string, Candidato>();
  for (const c of lista) {
    const k = semAcento(c.l.descricao).trim() + (c.l.cartao_id ?? '');
    if (!vistos.has(k)) vistos.set(k, c);
  }
  return [...vistos.values()];
}

function rotuloCandidato(l: LancamentoView): string {
  return `${l.descricao} · ${fmtBRL(l.valor_previsto)} · ${fmtDayMonth(l.vencimento)}`;
}

/** Monta a baixa: direta quando só uma conta combina bem; senão, pergunta qual (ou se é outra coisa). */
function pedidoDeBaixa(cands: Candidato[], valor: number | null, data: string | null, alternativa: Intencao | null): Intencao | null {
  const hoje = todayISO();
  const pedido: Pagar = { acao: 'pagar', ids: [], valor, data: data ?? hoje };
  const fortes = distintos(cands.filter((c) => c.forte));
  const entrada = cands[0]?.l.tipo === 'entrada';
  if (fortes.length === 1) {
    const alvo = fortes[0].l;
    // A deste mês já teve baixa e a achada é a do mês que vem? Confirma antes de dar baixa adiantada.
    const recente = alvo.vencimento > lastDay(currentYm())
      ? store.get<{ data_pagamento: string }>(
          `SELECT data_pagamento FROM lancamentos WHERE status = 'pago' AND lower(trim(descricao)) = lower(trim(?))
             AND coalesce(cartao_id, 0) = coalesce(?, 0) AND data_pagamento >= ? ORDER BY data_pagamento DESC LIMIT 1`,
          [alvo.descricao, alvo.cartao_id, addDays(hoje, -25)],
        )
      : undefined;
    if (recente) {
      const mes = monthName(alvo.competencia).toLowerCase();
      return {
        acao: 'falta',
        campo: 'qual',
        pergunta: entrada
          ? `Você já marcou “${alvo.descricao}” deste mês como recebido (em ${fmtDayMonth(recente.data_pagamento)}). Quer marcar também o de ${mes}, previsto para ${fmtDayMonth(alvo.vencimento)}?`
          : `Você já deu baixa em “${alvo.descricao}” deste mês (em ${fmtDayMonth(recente.data_pagamento)}). Quer dar baixa adiantada no de ${mes}, que vence ${fmtDayMonth(alvo.vencimento)}?`,
        opcoes: [
          { rotulo: `Sim, o de ${mes}`, aplicar: { pagarIds: [alvo.id] } },
          ...(alternativa ? [{ rotulo: entrada ? 'Não, é outra entrada' : 'Não, é outro gasto', aplicar: { novo: true as const } }] : []),
          { rotulo: 'Não, deixa como está', aplicar: { pagarIds: [] } },
        ],
        pedido,
        alternativa: alternativa ?? undefined,
      };
    }
    pedido.ids = [alvo.id];
    return pedido;
  }
  const opcoes = distintos(fortes.length ? fortes : cands).slice(0, 3);
  if (!opcoes.length) return null;
  return {
    acao: 'falta',
    campo: 'qual',
    pergunta: fortes.length > 1
      ? entrada ? 'Qual delas você recebeu?' : 'Qual delas você pagou?'
      : opcoes.length === 1
        ? `É “${opcoes[0].l.descricao}” (${fmtBRL(opcoes[0].l.valor_previsto)}, ${fmtDayMonth(opcoes[0].l.vencimento)})?`
        : 'É alguma destas?',
    opcoes: [
      ...opcoes.map((c) => ({ rotulo: opcoes.length === 1 && !fortes.length ? `Sim, ${entrada ? 'recebi' : 'paguei'} essa` : rotuloCandidato(c.l), aplicar: { pagarIds: [c.l.id] } })),
      ...(alternativa ? [{ rotulo: entrada ? 'Não, é outra entrada' : 'Não, é outro gasto', aplicar: { novo: true as const } }] : []),
    ],
    pedido,
    alternativa: alternativa ?? undefined,
  };
}

// ---------- perguntas ----------

function pergunta(n: string): Pergunta | null {
  const t = n.replace(/\?+\s*$/, '').trim();
  let assunto: Assunto | null = null;
  if (/\b(ajuda|o que (voce|vc|tu) (faz|sabe|entende)|como (funciona|usar|uso)|exemplos?)\b/.test(t)) assunto = 'ajuda';
  else if (/\bfatura\b/.test(t)) assunto = 'fatura';
  else if (/\b(posso|da pra|da para|consigo|cabe|devo)\b.*\b(comprar|compro|gastar \d|pegar|fazer uma compra)\b/.test(t) && /\d/.test(t)) assunto = 'comprar';
  else if (/\b(posso|da pra|da para|consigo|livre|sobra|sobrar)\b.*\b(gastar|gasto|torrar|usar)?|\blivre\b/.test(t) && !/\bgastei\b/.test(t)) assunto = 'livre';
  else if (/\b(gastei|gasto|gastos|gastamos|saiu|foi (de|com|em)|quanto (foi|deu|custou))\b/.test(t)) assunto = 'gastos';
  else if (/\b(vence|vencem|vencendo|vencer|a pagar|pagar|contas? (de|da|desta|dessa|pra|para))\b/.test(t)) assunto = 'vencimentos';
  else if (/\b(receber|a receber|vai entrar|entra|entrar)\b/.test(t)) assunto = 'receber';
  else if (/\b(saldo|tenho|tem na conta|na conta|sobrou)\b/.test(t)) assunto = 'saldo';
  else if (/\b(resumo|balanco|como (esta|estou|ta|to|anda|andam)|como foi)\b/.test(t)) assunto = 'resumo';
  return assunto ? { acao: 'pergunta', assunto, texto: t } : null;
}

export interface Resposta {
  texto: string;
  linhas?: { rotulo: string; valor: string; detalhe?: string }[];
}

function mesDaPergunta(t: string): string {
  const ym = currentYm();
  if (/\bmes passado\b/.test(t)) return addMonths(ym, -1);
  if (/\b(proximo mes|mes que vem)\b/.test(t)) return addMonths(ym, 1);
  const m = new RegExp(`\\b(${MESES.join('|')})\\b`).exec(t);
  if (m) {
    const mes = MESES.indexOf(m[1]) + 1;
    let y = Number(ym.slice(0, 4));
    const alvo = `${y}-${String(mes).padStart(2, '0')}`;
    if (alvo > ym) y -= 1;
    return `${y}-${String(mes).padStart(2, '0')}`;
  }
  return ym;
}

function nomeDoMes(ym: string): string {
  return ym === currentYm() ? 'este mês' : `em ${monthName(ym).toLowerCase()}`;
}

export function responder(p: Pergunta): Resposta {
  const t = p.texto;
  const hoje = todayISO();
  const ym = currentYm();
  switch (p.assunto) {
    case 'oi':
      return { texto: 'Oi! Me conte o que aconteceu, do seu jeito, que eu anoto. Ou pergunte quanto dá para gastar, o que vence, como está a fatura.' };
    case 'obrigado':
      return { texto: 'De nada! Estou por aqui.' };
    case 'comprar': {
      const f = new Frase(t);
      for (const m of f.achar(/\b(?:em\s+)?(\d{1,2})\s*(?:x|vezes|parcelas?)(?![a-z])/g)) f.usarMatch(m);
      const parc = /\b(\d{1,2})\s*(?:x|vezes|parcelas?)(?![a-z])/.exec(t);
      const parcelas = parc ? Math.max(1, Math.min(48, Number(parc[1]))) : 1;
      const valor = acharValor(f)?.valor ?? null;
      if (!valor) return { texto: 'Me diga o valor da compra. Por exemplo: "posso comprar um celular de 2.500 em 10x?"' };
      const cartao = cartoes().find((c) => acharNome(new Frase(t), c.nome)) ?? (/\b(credito|cartao)\b/.test(t) || parcelas > 1 ? cartoes()[0] : undefined);
      const r = simularCompra({ valor, forma: cartao ? 'cartao' : 'conta', cartaoId: cartao?.id, parcelas, data: todayISO() });
      const como = `${fmtBRL(valor)}${parcelas > 1 ? ` em ${parcelas}x` : ''}${cartao ? ` no ${cartao.nome}` : ' à vista'}`;
      if (r.limite && r.limite.disponivelDepois < 0) return { texto: `${como} passa do limite do cartão: sobram só ${fmtBRL(r.limite.disponivelAntes)}.` };
      if (r.veredito === 'folga') return { texto: `Cabe com folga: com ${como}, o saldo mais baixo dos próximos meses fica em ${fmtBRL(r.depois.minimo.saldo)} (${fmtDayMonth(r.depois.minimo.data)}).` };
      if (r.veredito === 'aperta') return { texto: `Cabe, mas aperta: com ${como}, o saldo chega a ${fmtBRL(r.depois.minimo.saldo)} em ${fmtDayMonth(r.depois.minimo.data)}.` };
      return { texto: `Não cabe agora: com ${como}, o saldo ficaria negativo${r.depois.primeiroNegativo ? ` a partir de ${fmtDayMonth(r.depois.primeiroNegativo)}` : ''}. Para ver com calma, use o "Posso comprar?" do Início.` };
    }
    case 'ajuda':
      return {
        texto:
          'Escreva do seu jeito o que aconteceu. Eu lanço gastos e entradas, compras no cartão (até parceladas), contas para pagar depois, dou baixa no que você pagou e respondo sobre saldo, fatura, vencimentos e gastos. Por exemplo: "abasteci 150 no crédito do Nubank", "recebi 800 do cachê", "luz 230 vence dia 10", "paguei a fatura", "quanto posso gastar?".',
      };
    case 'livre': {
      const l = livreParaGastar(ym);
      if (!l.aplicavel) return { texto: 'Ainda não dá para calcular: lance as entradas e as contas do mês primeiro.' };
      if (l.livre <= 0) {
        return {
          texto: l.minimo
            ? `Agora não sobra nada até ${fmtDayMonth(lastDay(ym))}: o saldo chega a ${fmtBRL(l.minimo.saldo)} em ${fmtDayMonth(l.minimo.data)}.`
            : 'Agora não sobra nada até o fim do mês.',
        };
      }
      return { texto: `Você pode gastar ${fmtBRL(l.livre)} até ${fmtDayMonth(lastDay(ym))}, cerca de ${fmtBRL(l.porDia)} por dia, sem o saldo ficar negativo.` };
    }
    case 'saldo': {
      const lista = contas();
      const disp = saldoDisponivelHoje();
      const total = saldoHoje();
      const linhas = lista.map((c) => ({ rotulo: c.nome, valor: fmtBRL(saldoHoje(c.id)) }));
      return {
        texto: disp === total ? `Saldo atual: ${fmtBRL(total)}.` : `Saldo atual: ${fmtBRL(disp)}. Somando tudo (com poupança e investimentos): ${fmtBRL(total)}.`,
        linhas: lista.length > 1 ? linhas : undefined,
      };
    }
    case 'gastos': {
      const mes = mesDaPergunta(t);
      const gastos = gastosPorCategoria(mes);
      const cats = categoriasAtivas().filter((c) => c.tipo === 'saida');
      const alvo = cats.find((c) => contemPalavra(t, semAcento(c.nome).trim())) ?? (() => {
        const id = escolherCategoria('saida', t.replace(/\b(quanto|gastei|gasto|gastos|com|de|em|este|esse|mes|passado)\b/g, ' '));
        return id ? cats.find((c) => c.id === id) : undefined;
      })();
      if (alvo) {
        const g = gastos.find((x) => x.id === alvo.id);
        const v = g?.comprometido ?? 0;
        return { texto: `Com ${alvo.nome.toLowerCase()}, ${nomeDoMes(mes)}: ${fmtBRL(v)}${g && g.pago !== v ? ` (${fmtBRL(g.pago)} já pago)` : ''}${g?.limite ? `, de um limite de ${fmtBRL(g.limite)}` : ''}.` };
      }
      const r = resumoMes(mes);
      const total = gastos.reduce((s, g) => s + g.comprometido, 0);
      return {
        texto: `${nomeDoMes(mes).replace(/^./, (c) => c.toUpperCase())}, os gastos somam ${fmtBRL(total || r.porCompetencia.saidasPrevisto)}. Os maiores:`,
        linhas: gastos.slice(0, 5).map((g) => ({ rotulo: g.nome, valor: fmtBRL(g.comprometido) })),
      };
    }
    case 'vencimentos': {
      let ate = addDays(hoje, 7);
      let quando = 'nos próximos 7 dias';
      if (/\bhoje\b/.test(t)) [ate, quando] = [hoje, 'hoje'];
      else if (/\bamanha\b/.test(t)) [ate, quando] = [addDays(hoje, 1), 'até amanhã'];
      else if (/\bmes\b/.test(t)) [ate, quando] = [lastDay(ym), 'até o fim do mês'];
      const lista = lancView("l.status = 'aberto' AND s.tipo = 'saida' AND l.vencimento <= ?", [ate], 'l.vencimento, l.id');
      const atrasadas = lista.filter((l) => l.vencimento < hoje);
      if (!lista.length) return { texto: `Nada para pagar ${quando}.` };
      const total = lista.reduce((s, l) => s + l.valor_previsto, 0);
      return {
        texto: `${quando.charAt(0).toUpperCase()}${quando.slice(1)}: ${plural(lista.length, 'conta', 'contas')}, ${fmtBRL(total)} no total${atrasadas.length ? `, contando ${plural(atrasadas.length, 'atrasada', 'atrasadas')}` : ''}.`,
        linhas: lista.slice(0, 8).map((l) => ({ rotulo: l.descricao, valor: fmtBRL(l.valor_previsto), detalhe: quandoVence(l.vencimento) })),
      };
    }
    case 'receber': {
      const fim = lastDay(ym);
      const lista = lancView("l.status = 'aberto' AND s.tipo = 'entrada' AND l.vencimento <= ?", [fim], 'l.vencimento, l.id');
      if (!lista.length) return { texto: 'Nada para receber até o fim do mês.' };
      return {
        texto: `Ainda entram ${fmtBRL(lista.reduce((s, l) => s + l.valor_previsto, 0))} até ${fmtDayMonth(fim)}:`,
        linhas: lista.slice(0, 8).map((l) => ({ rotulo: l.descricao, valor: fmtBRL(l.valor_previsto), detalhe: quandoVence(l.vencimento) })),
      };
    }
    case 'fatura': {
      const lista = cartoes();
      if (!lista.length) return { texto: 'Você ainda não tem cartões cadastrados. Dá para criar um na aba Cartões.' };
      const f = new Frase(t);
      const um = lista.find((c) => acharNome(f, c.nome));
      const alvos = um ? [um] : lista;
      const linhas = alvos.map((c) => {
        // A próxima fatura a pagar: a mais antiga em aberto, ou a atual.
        const aberta = lancView("l.cartao_id = ? AND l.status = 'aberto'", [c.id], 'l.vencimento')[0];
        const ymF = aberta ? aberta.competencia : faturaAtual(c);
        const fa = fatura(c.id, ymF);
        return {
          rotulo: c.nome,
          valor: fmtBRL(fa?.total ?? 0),
          detalhe: fa ? `${fa.status === 'atrasada' ? 'atrasada, venceu' : 'vence'} ${fmtDayMonth(fa.vencimento)}${fa.status === 'aberta' ? ', ainda recebendo compras' : ''}` : '',
        };
      });
      if (alvos.length === 1) {
        const l = linhas[0];
        return { texto: `A fatura do ${l.rotulo} está em ${l.valor}${l.detalhe ? ` e ${l.detalhe}` : ''}.` };
      }
      return { texto: 'Suas próximas faturas:', linhas };
    }
    case 'resumo': {
      const mes = mesDaPergunta(t);
      const r = resumoMes(mes);
      return {
        texto: `${monthName(mes)}: entraram ${fmtBRL(r.entrou)} e saíram ${fmtBRL(r.saiu)}${mes === ym ? `. Ainda entram ${fmtBRL(r.vaiEntrar)} e saem ${fmtBRL(r.vaiSair)}; o mês deve fechar com ${fmtBRL(r.fim)}.` : '.'}`,
      };
    }
  }
}

function quandoVence(data: string): string {
  const d = diffDays(todayISO(), data);
  if (d === 0) return 'hoje';
  if (d === 1) return 'amanhã';
  if (d < 0) return `atrasada há ${plural(-d, 'dia', 'dias')}`;
  return `${weekday(data)}, ${fmtDayMonth(data)}`;
}

// ---------- fazer ----------

export interface Feito {
  texto: string;
  linhas: { rotulo: string; valor: string }[];
  /** Desfaz exatamente o que foi feito. */
  desfazer: () => void;
  editar: { tipo: 'lancamento'; id: number } | { tipo: 'compra'; id: number } | null;
}

function nomeConta(id: number): string {
  return contas(true).find((c) => c.id === id)?.nome ?? 'conta';
}

function nomeCategoria(id: number | null): string | null {
  return id ? categoriasAtivas().find((c) => c.id === id)?.nome ?? null : null;
}

function quando(data: string): string {
  const d = diffDays(todayISO(), data);
  if (d === 0) return 'hoje';
  if (d === -1) return 'ontem';
  if (d === 1) return 'amanhã';
  return fmtDayMonth(data);
}

/** Faz o que o pedido diz e conta como ficou. */
export function executar(p: Lancar | Pagar): Feito {
  if (p.acao === 'pagar') return darBaixa(p);
  if (p.valor === null || !p.forma) throw new Error('Pedido incompleto.');
  const cat = nomeCategoria(p.categoriaId);
  const parcelado = p.parcelas > 1 && !p.mensal;
  if (p.forma.tipo === 'cartao') {
    const cartaoId = p.forma.cartaoId;
    const cartao = cartoes(true).find((c) => c.id === cartaoId);
    if (!cartao) throw new Error('Cartão não encontrado.');
    const total = parcelado && p.valorEhParcela ? p.valor * p.parcelas : p.valor;
    const id = criarCompra({
      cartao_id: cartao.id,
      descricao: p.descricao,
      categoria_id: p.categoriaId,
      data: p.data,
      valor: total,
      parcelas: parcelado ? p.parcelas : 1,
      mensal: p.mensal,
    });
    const compra = store.get<{ primeira_fatura: string }>('SELECT primeira_fatura FROM compras WHERE id = ?', [id]);
    const ymFat = compra?.primeira_fatura ?? faturaDaCompra(cartao, p.data);
    const linhas = [
      {
        rotulo: 'Valor',
        valor: p.mensal ? `${fmtBRL(total)} por mês` : parcelado ? `${fmtBRL(total)} em ${p.parcelas}x de ${fmtBRL(Math.round(total / p.parcelas))}` : fmtBRL(total),
      },
      { rotulo: 'Cartão', valor: cartao.nome },
      { rotulo: 'Fatura', valor: `${monthName(ymFat).toLowerCase()}${parcelado || p.mensal ? ' em diante' : ''}` },
      { rotulo: 'Data', valor: quando(p.data) },
    ];
    if (cat) linhas.push({ rotulo: 'Categoria', valor: cat });
    return {
      texto: p.mensal ? `Lancei a assinatura “${p.descricao}” no cartão ${cartao.nome}.` : `Lancei “${p.descricao}” no cartão ${cartao.nome}.`,
      linhas,
      desfazer: () => excluirCompra(id),
      editar: { tipo: 'compra', id },
    };
  }
  const contaId = p.forma.contaId;
  const secaoId = p.secaoId ?? secaoPara(p.tipo, p.categoriaId, semAcento(p.descricao));
  if (!secaoId) throw new Error(`Crie uma seção de ${p.tipo === 'entrada' ? 'entradas' : 'gastos'} antes.`);
  const valorCada = parcelado && !p.valorEhParcela ? Math.round(p.valor / p.parcelas) : p.valor;
  const antes = saldoDisponivelHoje();
  const id = criarLancamento({
    descricao: p.descricao,
    secao_id: secaoId,
    categoria_id: p.categoriaId,
    conta_id: contaId,
    valor: valorCada,
    vencimento: p.data,
    repetir: parcelado ? 'parcelado' : p.mensal ? 'mensal' : 'nao',
    parcelas: parcelado ? p.parcelas : undefined,
    // Compra parcelada no boleto ou carnê: as parcelas ficam para pagar, cada uma no seu mês.
    pago: p.pago && !parcelado,
  });
  const secao = secoes(true).find((s: Secao) => s.id === secaoId);
  const depois = saldoDisponivelHoje();
  const pagoAgora = p.pago && !parcelado;
  const linhas = [
    { rotulo: 'Valor', valor: parcelado ? `${p.parcelas}x de ${fmtBRL(valorCada)}` : p.mensal ? `${fmtBRL(valorCada)} todo mês` : fmtBRL(valorCada) },
    { rotulo: 'Conta', valor: nomeConta(contaId) },
    { rotulo: pagoAgora ? (p.tipo === 'entrada' ? 'Recebido' : 'Pago') : p.tipo === 'entrada' ? 'Recebe' : parcelado ? '1ª parcela vence' : 'Vence', valor: quando(p.data) },
  ];
  if (cat) linhas.push({ rotulo: 'Categoria', valor: cat });
  if (secao) linhas.push({ rotulo: 'Seção', valor: secao.nome });
  let texto = p.tipo === 'entrada'
    ? pagoAgora ? `Lancei a entrada “${p.descricao}”.` : `Anotei “${p.descricao}” para receber.`
    : pagoAgora ? `Lancei “${p.descricao}”.` : parcelado ? `Anotei “${p.descricao}” em ${p.parcelas} parcelas para pagar.` : `Anotei “${p.descricao}” para pagar.`;
  if (depois !== antes) texto += ` Saldo atual: ${fmtBRL(depois)}.`;
  return {
    texto,
    linhas,
    desfazer: () => desfazerLancamento(id),
    editar: { tipo: 'lancamento', id },
  };
}

/** Apaga tudo o que um pedido criou: o lançamento ou, se repete, todas as parcelas e meses (até os já pagos). */
function desfazerLancamento(id: number) {
  store.mutate(() => {
    const rec = store.value('SELECT recorrencia_id FROM lancamentos WHERE id = ?', [id]);
    if (rec) {
      store.run('DELETE FROM lancamentos WHERE recorrencia_id = ?', [rec]);
      store.run('DELETE FROM recorrencias WHERE id = ?', [rec]);
    } else {
      store.run('DELETE FROM lancamentos WHERE id = ?', [id]);
    }
  });
}

function darBaixa(p: Pagar): Feito {
  const lista = p.ids.map((id) => lancView('l.id = ?', [id])[0]).filter((l): l is LancamentoView => !!l);
  if (!lista.length) {
    return { texto: 'Tudo bem, não mudei nada.', linhas: [], desfazer: () => undefined, editar: null };
  }
  const antesSaldo = saldoDisponivelHoje();
  const antesLivre = livreParaGastar(currentYm()).livre;
  const data = p.data > todayISO() ? todayISO() : p.data;
  const valorUnico = lista.length === 1 && p.valor !== null ? p.valor : null;
  store.mutate(() => {
    for (const l of lista) _marcarPago(l.id, true, valorUnico ?? l.valor_previsto, data);
  });
  const l = lista[0];
  const entrada = l.tipo === 'entrada';
  const pago = lancView('l.id = ?', [l.id])[0];
  const depoisSaldo = saldoDisponivelHoje();
  let texto = entrada ? `Marquei “${l.descricao}” como recebido.` : `Dei baixa em “${l.descricao}”.`;
  if (depoisSaldo !== antesSaldo) {
    texto += ` Saldo atual: ${fmtBRL(depoisSaldo)}.`;
    if (!entrada && livreParaGastar(currentYm()).livre === antesLivre) texto += ' O livre para gastar já contava com ela.';
  }
  return {
    texto,
    linhas: [
      { rotulo: 'Valor', valor: fmtBRL(pago?.valor_pago ?? valorUnico ?? l.valor_previsto) },
      { rotulo: entrada ? 'Recebido' : 'Pago', valor: quando(pago?.data_pagamento ?? data) },
      { rotulo: 'Vencimento', valor: fmtDayMonth(l.vencimento) },
    ],
    desfazer: () => store.mutate(() => lista.forEach((x) => _marcarPago(x.id, false))),
    editar: { tipo: 'lancamento', id: l.id },
  };
}
