// "PDF" nas telas: no computador, abre a janela de impressão do navegador (que salva em PDF). No celular
// e no tablet, o próprio Trifena monta o arquivo e abre o menu de compartilhar, de onde dá para enviar,
// guardar em Arquivos ou imprimir (no app da tela de início do iPhone, a impressão da página não é garantida).
import { ehToque } from './teclado';
import { toast } from './servicos';
import { salvarExportacao } from '../db/file';
import type { Documento } from '../pdf/documentos';

/** Diz se o PDF é montado aqui (celular e tablet) em vez de impresso pelo navegador. */
export const montaPdf = ehToque;

export function enviarPdf(gerar: () => Documento) {
  let d: Documento;
  try {
    d = gerar();
  } catch (e) {
    console.error(e);
    toast('Não foi possível montar o PDF agora.', 'erro');
    return;
  }
  // Sem esperar nada antes: o sistema só abre o menu de compartilhar logo depois de um toque.
  void salvarExportacao(new Blob([d.bytes as BlobPart], { type: 'application/pdf' }), d.nome, 'Documento PDF', 'application/pdf', '.pdf');
}
