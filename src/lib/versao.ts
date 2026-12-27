// A versão que aparece no app (Como usar e Configurações): vem do package.json na hora de gerar.
declare const __VERSAO_APP__: string;
/** "5.4" (sem o último zero de "5.4.0"). */
export const VERSAO = (typeof __VERSAO_APP__ === 'string' ? __VERSAO_APP__ : '').replace(/\.0$/, '');
