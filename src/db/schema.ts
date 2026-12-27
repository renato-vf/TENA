// Estrutura do banco de dados (SQLite) e modelos para criar uma planilha do zero.
import type { Database } from 'sql.js';
import { nowStamp } from '../lib/format';

export const SCHEMA_VERSION = 3;

export const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS meta (
  chave TEXT PRIMARY KEY,
  valor TEXT
);
CREATE TABLE IF NOT EXISTS contas (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nome TEXT NOT NULL,
  tipo TEXT NOT NULL DEFAULT 'corrente',
  saldo_inicial INTEGER NOT NULL DEFAULT 0,
  data_inicial TEXT NOT NULL,
  cor TEXT NOT NULL DEFAULT '#2563eb',
  ativa INTEGER NOT NULL DEFAULT 1,
  ordem INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS secoes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nome TEXT NOT NULL,
  tipo TEXT NOT NULL CHECK (tipo IN ('entrada','saida')),
  cor TEXT NOT NULL DEFAULT '#64748b',
  ordem INTEGER NOT NULL DEFAULT 0,
  ativa INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS categorias (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nome TEXT NOT NULL,
  tipo TEXT NOT NULL CHECK (tipo IN ('entrada','saida')),
  cor TEXT NOT NULL DEFAULT '#64748b',
  icone TEXT NOT NULL DEFAULT '',
  limite_mensal INTEGER,
  ativa INTEGER NOT NULL DEFAULT 1,
  ordem INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS recorrencias (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  descricao TEXT NOT NULL,
  secao_id INTEGER NOT NULL REFERENCES secoes(id),
  categoria_id INTEGER REFERENCES categorias(id),
  conta_id INTEGER REFERENCES contas(id),
  valor INTEGER NOT NULL,
  dia INTEGER NOT NULL,
  inicio TEXT NOT NULL,
  fim TEXT,
  parcelas INTEGER,
  observacao TEXT NOT NULL DEFAULT '',
  ativa INTEGER NOT NULL DEFAULT 1,
  criado_em TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS lancamentos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  descricao TEXT NOT NULL,
  secao_id INTEGER NOT NULL REFERENCES secoes(id),
  categoria_id INTEGER REFERENCES categorias(id),
  conta_id INTEGER REFERENCES contas(id),
  competencia TEXT NOT NULL,
  vencimento TEXT NOT NULL,
  valor_previsto INTEGER NOT NULL,
  valor_pago INTEGER,
  data_pagamento TEXT,
  status TEXT NOT NULL DEFAULT 'aberto' CHECK (status IN ('aberto','pago','cancelado')),
  recorrencia_id INTEGER REFERENCES recorrencias(id),
  parcela INTEGER,
  parcelas INTEGER,
  observacao TEXT NOT NULL DEFAULT '',
  criado_em TEXT NOT NULL,
  atualizado_em TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_lanc_comp ON lancamentos(competencia);
CREATE INDEX IF NOT EXISTS ix_lanc_venc ON lancamentos(vencimento);
CREATE INDEX IF NOT EXISTS ix_lanc_pgto ON lancamentos(data_pagamento);
CREATE INDEX IF NOT EXISTS ix_lanc_rec ON lancamentos(recorrencia_id, competencia);
`;

// Versão 2: cartões de crédito, financiamentos e metas.
export const SCHEMA_V2_SQL = `
CREATE TABLE IF NOT EXISTS cartoes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nome TEXT NOT NULL,
  cor TEXT NOT NULL DEFAULT '#7c3aed',
  limite INTEGER,
  fechamento INTEGER NOT NULL,
  vencimento INTEGER NOT NULL,
  conta_id INTEGER REFERENCES contas(id),
  ativa INTEGER NOT NULL DEFAULT 1,
  ordem INTEGER NOT NULL DEFAULT 0,
  criado_em TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS compras (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  cartao_id INTEGER NOT NULL REFERENCES cartoes(id),
  descricao TEXT NOT NULL,
  categoria_id INTEGER REFERENCES categorias(id),
  data TEXT NOT NULL,
  valor INTEGER NOT NULL,
  parcelas INTEGER NOT NULL DEFAULT 1,
  primeira_fatura TEXT NOT NULL,
  mensal INTEGER NOT NULL DEFAULT 0,
  fim TEXT,
  observacao TEXT NOT NULL DEFAULT '',
  criado_em TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS itens_fatura (
  compra_id INTEGER NOT NULL,
  cartao_id INTEGER NOT NULL,
  competencia TEXT NOT NULL,
  parcela INTEGER,
  parcelas INTEGER,
  valor INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_itens_fatura ON itens_fatura(cartao_id, competencia);
CREATE TABLE IF NOT EXISTS financiamentos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nome TEXT NOT NULL,
  tipo TEXT NOT NULL DEFAULT 'outro',
  credor TEXT NOT NULL DEFAULT '',
  valor_financiado INTEGER,
  valor_parcela INTEGER NOT NULL,
  parcelas INTEGER NOT NULL,
  pagas_antes INTEGER NOT NULL DEFAULT 0,
  antecipadas INTEGER NOT NULL DEFAULT 0,
  saldo_real INTEGER,
  saldo_real_em TEXT,
  taxa_mensal REAL,
  primeira TEXT NOT NULL,
  conta_id INTEGER REFERENCES contas(id),
  categoria_id INTEGER REFERENCES categorias(id),
  cor TEXT NOT NULL DEFAULT '#0891b2',
  observacao TEXT NOT NULL DEFAULT '',
  quitado_em TEXT,
  criado_em TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS metas (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nome TEXT NOT NULL,
  icone TEXT NOT NULL DEFAULT '🎯',
  cor TEXT NOT NULL DEFAULT '#16a34a',
  alvo INTEGER NOT NULL,
  data_alvo TEXT,
  guardado_inicial INTEGER NOT NULL DEFAULT 0,
  recorrencia_id INTEGER,
  reserva INTEGER NOT NULL DEFAULT 0,
  ativa INTEGER NOT NULL DEFAULT 1,
  ordem INTEGER NOT NULL DEFAULT 0,
  criado_em TEXT NOT NULL
);
`;


// Versão 3: anos encerrados (travas no próprio banco) e anotações.
const F = "(SELECT valor FROM meta WHERE chave = 'ano_fechado')";
export const SCHEMA_V3_SQL = `
CREATE TABLE IF NOT EXISTS notas (
  ref TEXT PRIMARY KEY,
  texto TEXT NOT NULL,
  atualizado_em TEXT NOT NULL
);
DROP TRIGGER IF EXISTS trava_lanc_ins;
DROP TRIGGER IF EXISTS trava_lanc_del;
DROP TRIGGER IF EXISTS trava_lanc_upd;
DROP TRIGGER IF EXISTS trava_contas_upd;
DROP TRIGGER IF EXISTS trava_compras_upd;
DROP TRIGGER IF EXISTS trava_compras_del;
DROP TRIGGER IF EXISTS trava_notas_ins;
DROP TRIGGER IF EXISTS trava_notas_upd;
DROP TRIGGER IF EXISTS trava_notas_del;
CREATE TRIGGER trava_lanc_ins BEFORE INSERT ON lancamentos
WHEN substr(NEW.competencia, 1, 4) <= ${F}
BEGIN SELECT RAISE(ABORT, 'ANO_FECHADO'); END;
CREATE TRIGGER trava_lanc_del BEFORE DELETE ON lancamentos
WHEN substr(OLD.competencia, 1, 4) <= ${F}
BEGIN SELECT RAISE(ABORT, 'ANO_FECHADO'); END;
CREATE TRIGGER trava_lanc_upd BEFORE UPDATE ON lancamentos
WHEN (substr(OLD.competencia, 1, 4) <= ${F} OR substr(NEW.competencia, 1, 4) <= ${F})
  AND (OLD.descricao IS NOT NEW.descricao OR OLD.secao_id IS NOT NEW.secao_id OR OLD.categoria_id IS NOT NEW.categoria_id
    OR OLD.conta_id IS NOT NEW.conta_id OR OLD.competencia IS NOT NEW.competencia OR OLD.vencimento IS NOT NEW.vencimento
    OR OLD.valor_previsto IS NOT NEW.valor_previsto OR OLD.valor_pago IS NOT NEW.valor_pago OR OLD.data_pagamento IS NOT NEW.data_pagamento
    OR OLD.status IS NOT NEW.status OR OLD.parcela IS NOT NEW.parcela OR OLD.parcelas IS NOT NEW.parcelas OR OLD.observacao IS NOT NEW.observacao)
  AND NOT (
    OLD.descricao IS NEW.descricao AND OLD.secao_id IS NEW.secao_id AND OLD.categoria_id IS NEW.categoria_id AND OLD.conta_id IS NEW.conta_id
    AND OLD.competencia IS NEW.competencia AND OLD.vencimento IS NEW.vencimento AND OLD.valor_previsto IS NEW.valor_previsto
    AND OLD.parcela IS NEW.parcela AND OLD.parcelas IS NEW.parcelas AND OLD.observacao IS NEW.observacao
    AND (
      (OLD.status = 'aberto' AND NEW.status = 'pago' AND NEW.data_pagamento > ${F} || '-12-31')
      OR (OLD.status = 'pago' AND OLD.data_pagamento > ${F} || '-12-31' AND NEW.status = 'aberto' AND NEW.data_pagamento IS NULL)
    )
  )
BEGIN SELECT RAISE(ABORT, 'ANO_FECHADO'); END;
CREATE TRIGGER trava_contas_upd BEFORE UPDATE ON contas
WHEN OLD.data_inicial <= ${F} || '-12-31' AND (OLD.saldo_inicial IS NOT NEW.saldo_inicial OR OLD.data_inicial IS NOT NEW.data_inicial)
BEGIN SELECT RAISE(ABORT, 'ANO_FECHADO'); END;
CREATE TRIGGER trava_compras_upd BEFORE UPDATE ON compras
WHEN OLD.primeira_fatura <= ${F} || '-12'
  AND (OLD.descricao IS NOT NEW.descricao OR OLD.valor IS NOT NEW.valor OR OLD.parcelas IS NOT NEW.parcelas
    OR OLD.primeira_fatura IS NOT NEW.primeira_fatura OR OLD.cartao_id IS NOT NEW.cartao_id OR OLD.categoria_id IS NOT NEW.categoria_id
    OR OLD.data IS NOT NEW.data OR OLD.mensal IS NOT NEW.mensal OR (NEW.fim IS NOT NULL AND NEW.fim <= ${F} || '-12'))
BEGIN SELECT RAISE(ABORT, 'ANO_FECHADO'); END;
CREATE TRIGGER trava_compras_del BEFORE DELETE ON compras
WHEN OLD.primeira_fatura <= ${F} || '-12'
BEGIN SELECT RAISE(ABORT, 'ANO_FECHADO'); END;
CREATE TRIGGER trava_notas_ins BEFORE INSERT ON notas
WHEN substr(NEW.ref, 1, 4) <= ${F}
BEGIN SELECT RAISE(ABORT, 'ANO_FECHADO'); END;
CREATE TRIGGER trava_notas_upd BEFORE UPDATE ON notas
WHEN substr(OLD.ref, 1, 4) <= ${F}
BEGIN SELECT RAISE(ABORT, 'ANO_FECHADO'); END;
CREATE TRIGGER trava_notas_del BEFORE DELETE ON notas
WHEN substr(OLD.ref, 1, 4) <= ${F}
BEGIN SELECT RAISE(ABORT, 'ANO_FECHADO'); END;
`;

function colunas(db: Database, tabela: string): string[] {
  const r = db.exec(`PRAGMA table_info(${tabela})`);
  return r.length ? r[0].values.map((v) => String(v[1])) : [];
}

function addColuna(db: Database, tabela: string, coluna: string, def: string) {
  if (!colunas(db, tabela).includes(coluna)) db.run(`ALTER TABLE ${tabela} ADD COLUMN ${coluna} ${def}`);
}

export const META_PADRAO: Record<string, string> = {
  app: 'Trifena',
  nome: 'Minhas finanças',
  dono: '',
  tema: 'sistema',
  fonte: 'normal',
  destaque: '#02505b',
  modo: 'completo',
  margem: '0',
  conservador: '0',
  autosave: '1',
  tela_inicial: 'inicio',
};

export function migrate(db: Database): void {
  db.exec(SCHEMA_SQL);
  db.exec(SCHEMA_V2_SQL);
  addColuna(db, 'lancamentos', 'cartao_id', 'INTEGER');
  addColuna(db, 'lancamentos', 'financiamento_id', 'INTEGER');
  addColuna(db, 'lancamentos', 'meta_id', 'INTEGER');
  addColuna(db, 'recorrencias', 'meta_id', 'INTEGER');
  addColuna(db, 'secoes', 'sistema', 'TEXT');
  addColuna(db, 'financiamentos', 'antecipadas', 'INTEGER NOT NULL DEFAULT 0');
  addColuna(db, 'financiamentos', 'saldo_real', 'INTEGER');
  addColuna(db, 'financiamentos', 'saldo_real_em', 'TEXT');
  addColuna(db, 'financiamentos', 'taxa_mensal', 'REAL');
  db.exec(SCHEMA_V3_SQL);
  const res = db.exec("SELECT valor FROM meta WHERE chave='schema_version'");
  const atual = res.length ? Number(res[0].values[0][0]) : 0;
  if (atual > SCHEMA_VERSION) {
    throw new Error('Este arquivo foi criado por uma versão mais nova do Trifena. Atualize o app para abri-lo.');
  }
  if (atual < SCHEMA_VERSION) {
    // As colunas e tabelas novas já foram criadas acima, sem perder nada.
    db.run("INSERT OR REPLACE INTO meta (chave, valor) VALUES ('schema_version', ?)", [String(SCHEMA_VERSION)]);
  }
  for (const [k, v] of Object.entries(META_PADRAO)) {
    db.run('INSERT OR IGNORE INTO meta (chave, valor) VALUES (?, ?)', [k, v]);
  }
}

// ---------- modelos ----------

export type TemplateId = 'branco' | 'pessoal' | 'autonomo' | 'casa';

interface SecaoModelo { nome: string; tipo: 'entrada' | 'saida'; cor: string }
interface CategoriaModelo { nome: string; tipo: 'entrada' | 'saida'; cor: string; icone: string }

export interface Modelo {
  id: TemplateId;
  titulo: string;
  descricao: string;
  secoes: SecaoModelo[];
  categorias: CategoriaModelo[];
}

const SECOES_BASE: SecaoModelo[] = [
  { nome: 'Entradas', tipo: 'entrada', cor: '#16a34a' },
  { nome: 'Gastos fixos', tipo: 'saida', cor: '#2563eb' },
  { nome: 'Gastos extras', tipo: 'saida', cor: '#ea580c' },
];

const c = (nome: string, tipo: 'entrada' | 'saida', cor: string, icone: string): CategoriaModelo => ({ nome, tipo, cor, icone });

export const MODELOS: Modelo[] = [
  {
    id: 'branco',
    titulo: 'Em branco',
    descricao: 'Só as seções Entradas, Gastos fixos e Gastos extras. Você cria o resto.',
    secoes: SECOES_BASE,
    categorias: [
      c('Renda', 'entrada', '#16a34a', '💰'),
      c('Outras entradas', 'entrada', '#0d9488', '➕'),
      c('Outros gastos', 'saida', '#64748b', '📦'),
    ],
  },
  {
    id: 'pessoal',
    titulo: 'Pessoal',
    descricao: 'Para organizar a vida de uma pessoa: salário, moradia, transporte, cartões, lazer.',
    secoes: SECOES_BASE,
    categorias: [
      c('Salário', 'entrada', '#16a34a', '💼'),
      c('Renda extra', 'entrada', '#0d9488', '✨'),
      c('Moradia', 'saida', '#2563eb', '🏠'),
      c('Contas da casa', 'saida', '#0891b2', '💡'),
      c('Alimentação', 'saida', '#ca8a04', '🛒'),
      c('Transporte', 'saida', '#7c3aed', '🚗'),
      c('Saúde', 'saida', '#dc2626', '🩺'),
      c('Educação', 'saida', '#4f46e5', '🎓'),
      c('Cartões', 'saida', '#be185d', '💳'),
      c('Lazer', 'saida', '#ea580c', '🎉'),
      c('Impostos e taxas', 'saida', '#475569', '🧾'),
      c('Outros gastos', 'saida', '#64748b', '📦'),
    ],
  },
  {
    id: 'autonomo',
    titulo: 'Autônomo / freelancer',
    descricao: 'Renda que varia: cachês, aulas e serviços, com uma seção só para impostos e custos do trabalho.',
    secoes: [
      { nome: 'Entradas', tipo: 'entrada', cor: '#16a34a' },
      { nome: 'Gastos fixos', tipo: 'saida', cor: '#2563eb' },
      { nome: 'Gastos extras', tipo: 'saida', cor: '#ea580c' },
      { nome: 'Trabalho e impostos', tipo: 'saida', cor: '#7c3aed' },
    ],
    categorias: [
      c('Cachês', 'entrada', '#16a34a', '🎵'),
      c('Aulas', 'entrada', '#0d9488', '📚'),
      c('Serviços e vendas', 'entrada', '#65a30d', '🤝'),
      c('Salário', 'entrada', '#15803d', '💼'),
      c('Moradia', 'saida', '#2563eb', '🏠'),
      c('Contas da casa', 'saida', '#0891b2', '💡'),
      c('Alimentação', 'saida', '#ca8a04', '🛒'),
      c('Transporte', 'saida', '#7c3aed', '🚗'),
      c('Cartões', 'saida', '#be185d', '💳'),
      c('Equipamento e material', 'saida', '#9333ea', '🎻'),
      c('Impostos (DAS, IR)', 'saida', '#475569', '🧾'),
      c('Educação', 'saida', '#4f46e5', '🎓'),
      c('Lazer', 'saida', '#ea580c', '🎉'),
      c('Outros gastos', 'saida', '#64748b', '📦'),
    ],
  },
  {
    id: 'casa',
    titulo: 'Casa e família',
    descricao: 'Para quem cuida das contas da casa: aposentadoria, água, luz, gás, mercado, escola, saúde.',
    secoes: [
      { nome: 'Entradas', tipo: 'entrada', cor: '#16a34a' },
      { nome: 'Contas da casa', tipo: 'saida', cor: '#2563eb' },
      { nome: 'Gastos da família', tipo: 'saida', cor: '#7c3aed' },
      { nome: 'Extras', tipo: 'saida', cor: '#ea580c' },
    ],
    categorias: [
      c('Salário', 'entrada', '#16a34a', '💼'),
      c('Aposentadoria', 'entrada', '#0d9488', '🏦'),
      c('Outras entradas', 'entrada', '#65a30d', '➕'),
      c('Água', 'saida', '#0891b2', '💧'),
      c('Luz', 'saida', '#ca8a04', '💡'),
      c('Gás', 'saida', '#ea580c', '🔥'),
      c('Internet e telefone', 'saida', '#4f46e5', '📶'),
      c('Condomínio e aluguel', 'saida', '#2563eb', '🏠'),
      c('Mercado', 'saida', '#65a30d', '🛒'),
      c('Saúde', 'saida', '#dc2626', '🩺'),
      c('Escola e faculdade', 'saida', '#7c3aed', '🎓'),
      c('Cartões', 'saida', '#be185d', '💳'),
      c('Carro', 'saida', '#475569', '🚗'),
      c('Pets', 'saida', '#a16207', '🐾'),
      c('Outros gastos', 'saida', '#64748b', '📦'),
    ],
  },
];

export interface NovoArquivoOpcoes {
  nome: string;
  dono: string;
  modelo: TemplateId;
  inicio: string; // AAAA-MM-DD
  contaNome: string;
  saldoInicial: number; // centavos
  fonte: string;
  modo: string;
  /** Abrir o tutorial de primeiros passos ao começar. */
  tutorial?: boolean;
}

export function popularNovo(db: Database, o: NovoArquivoOpcoes): void {
  migrate(db);
  const modelo = MODELOS.find((m) => m.id === o.modelo) ?? MODELOS[0];
  const set = (k: string, v: string) => db.run('INSERT OR REPLACE INTO meta (chave, valor) VALUES (?, ?)', [k, v]);
  set('nome', o.nome.trim() || 'Minhas finanças');
  set('dono', o.dono.trim());
  set('criado_em', nowStamp());
  set('data_inicio', o.inicio);
  set('modelo', modelo.id);
  set('fonte', o.fonte);
  set('modo', o.modo);
  if (o.tutorial) set('tutorial', 'pendente');
  db.run('INSERT INTO contas (nome, tipo, saldo_inicial, data_inicial, cor, ordem) VALUES (?, ?, ?, ?, ?, 0)', [
    o.contaNome.trim() || 'Conta principal', 'corrente', o.saldoInicial, o.inicio, '#02505b',
  ]);
  modelo.secoes.forEach((s, i) => db.run('INSERT INTO secoes (nome, tipo, cor, ordem) VALUES (?, ?, ?, ?)', [s.nome, s.tipo, s.cor, i]));
  modelo.categorias.forEach((cat, i) =>
    db.run('INSERT INTO categorias (nome, tipo, cor, icone, ordem) VALUES (?, ?, ?, ?, ?)', [cat.nome, cat.tipo, cat.cor, cat.icone, i]),
  );
}
