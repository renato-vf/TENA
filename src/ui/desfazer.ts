// Aviso com "Desfazer" para o que acabou de ser feito. Se outra mudança vier antes do toque, o aviso sai:
// desfazer ali tiraria a mudança errada (para essa, há o botão do alto da tela e o Ctrl+Z).
import { store } from '../db/store';
import { dispensarAviso, toast } from './servicos';

const DURACAO = 6000;

/** Chame logo depois da mudança. */
export function toastDesfazer(texto: string) {
  const ponto = store.pontoDesfazer;
  const id = toast(texto, 'ok', { rotulo: 'Desfazer', fn: () => store.undo() }, DURACAO);
  const parar = store.subscribe(() => {
    if (store.pontoDesfazer === ponto) return;
    parar();
    dispensarAviso(id);
  });
  setTimeout(parar, DURACAO);
}
