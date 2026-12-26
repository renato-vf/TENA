export type Tipo = 'entrada' | 'saida';
export type Status = 'aberto' | 'pago' | 'cancelado';

export interface Secao {
  id: number;
  nome: string;
  tipo: Tipo;
  cor: string;
  ordem: number;
  ativa: number;
  /** Seções criadas pelo app: 'cartoes', 'financiamentos' ou 'metas'. */
  sistema: string | null;
}

export interface Categoria {
  id: number;
  nome: string;
  tipo: Tipo;
  cor: string;
  icone: string;
  limite_mensal: number | null;
  ativa: number;
  ordem: number;
}

export interface Conta {
  id: number;
  nome: string;
  tipo: string;
  saldo_inicial: number;
  data_inicial: string;
  cor: string;
  ativa: number;
  ordem: number;
}

export interface Lancamento {
  id: number;
  descricao: string;
  secao_id: number;
  categoria_id: number | null;
  conta_id: number | null;
  competencia: string;
  vencimento: string;
  valor_previsto: number;
  valor_pago: number | null;
  data_pagamento: string | null;
  status: Status;
  recorrencia_id: number | null;
  parcela: number | null;
  parcelas: number | null;
  observacao: string;
  criado_em: string;
  atualizado_em: string;
  /** Fatura de cartão (o valor vem das compras). */
  cartao_id: number | null;
  /** Parcela de um financiamento. */
  financiamento_id: number | null;
  /** Dinheiro guardado para uma meta (ou resgatado dela, se for entrada). */
  meta_id: number | null;
}

/** Lançamento com dados das tabelas ligadas (seção, categoria, conta). */
export interface LancamentoView extends Lancamento {
  tipo: Tipo;
  secao_nome: string;
  secao_cor: string;
  categoria_nome: string | null;
  categoria_cor: string | null;
  categoria_icone: string | null;
  conta_nome: string | null;
}

export interface Recorrencia {
  id: number;
  descricao: string;
  secao_id: number;
  categoria_id: number | null;
  conta_id: number | null;
  valor: number;
  dia: number;
  inicio: string;
  fim: string | null;
  parcelas: number | null;
  observacao: string;
  ativa: number;
  criado_em: string;
  meta_id: number | null;
}

export interface Cartao {
  id: number;
  nome: string;
  cor: string;
  limite: number | null;
  fechamento: number;
  vencimento: number;
  conta_id: number | null;
  ativa: number;
  ordem: number;
  criado_em: string;
}

export interface Compra {
  id: number;
  cartao_id: number;
  descricao: string;
  categoria_id: number | null;
  data: string;
  /** Valor total (parcelada) ou valor de cada mês (assinatura). */
  valor: number;
  parcelas: number;
  /** Mês (AAAA-MM) da fatura em que cai a 1ª parcela. */
  primeira_fatura: string;
  mensal: number;
  fim: string | null;
  observacao: string;
  criado_em: string;
}

export interface ItemFatura {
  compra_id: number;
  cartao_id: number;
  competencia: string;
  parcela: number | null;
  parcelas: number | null;
  valor: number;
  descricao: string;
  data: string;
  mensal: number;
  categoria_id: number | null;
  categoria_nome: string | null;
  categoria_cor: string | null;
  categoria_icone: string | null;
}

export type TipoFinanciamento = 'veiculo' | 'imovel' | 'emprestimo' | 'consignado' | 'consorcio' | 'estudantil' | 'outro';

export interface Financiamento {
  id: number;
  nome: string;
  tipo: TipoFinanciamento;
  credor: string;
  valor_financiado: number | null;
  valor_parcela: number;
  parcelas: number;
  pagas_antes: number;
  /** Parcelas do fim do contrato pagas antes da hora (antecipação). */
  antecipadas: number;
  /** Quanto o banco diz que falta para quitar (valor real), e em que dia foi informado. */
  saldo_real: number | null;
  saldo_real_em: string | null;
  /** Taxa mensal deduzida do valor real (usada só para estimar descontos de antecipação). */
  taxa_mensal: number | null;
  /** Vencimento (AAAA-MM-DD) da primeira parcela lançada no app. */
  primeira: string;
  conta_id: number | null;
  categoria_id: number | null;
  cor: string;
  observacao: string;
  quitado_em: string | null;
  criado_em: string;
}

export interface Meta {
  id: number;
  nome: string;
  icone: string;
  cor: string;
  alvo: number;
  data_alvo: string | null;
  guardado_inicial: number;
  recorrencia_id: number | null;
  reserva: number;
  ativa: number;
  ordem: number;
  criado_em: string;
}
