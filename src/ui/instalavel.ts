// O Trifena instalado pela tela de início (iPhone): o service worker guarda o app para abrir
// sem internet, e o Trifena avisa quando há uma versão nova.
import { abertoComoApp, MODO_APARELHO, pedirArmazenamentoDuradouro } from '../db/aparelho';
import { store } from '../db/store';
import { guardarNoAparelho } from '../db/file';
import { lembrarLugar } from './navegar';
import { toast } from './servicos';

/** A página veio do pacote para instalar (site com manifest e service worker). */
const INSTALAVEL = typeof document !== 'undefined' && !!document.querySelector('meta[name="tena-app"]');

async function recarregar() {
  if (MODO_APARELHO && store.isOpen && !store.file.isExample) {
    if (store.dirty) await guardarNoAparelho();
    lembrarLugar();
  }
  location.reload();
}

export function iniciarInstalavel() {
  if (!INSTALAVEL) return;
  // Aberto pelo ícone: as margens do entalhe e da barra do início passam a valer (veja .como-app no CSS).
  if (abertoComoApp()) document.documentElement.classList.add('como-app');
  if (MODO_APARELHO && abertoComoApp()) pedirArmazenamentoDuradouro();
  if (!('serviceWorker' in navigator) || !window.isSecureContext) return;
  const tinhaControlador = !!navigator.serviceWorker.controller;
  navigator.serviceWorker
    .register('./sw.js', { updateViaCache: 'none' })
    .then((reg) => {
      // Ao voltar para o app, confere se há versão nova (sem atrapalhar quem está sem internet).
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') void reg.update().catch(() => undefined);
      });
    })
    .catch(() => undefined);
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!tinhaControlador) return; // primeira vez: o app acabou de ser guardado, não há o que avisar
    toast('Versão nova do Trifena instalada. Ela abre na próxima vez.', 'info', { rotulo: 'Abrir agora', fn: () => void recarregar() }, 12000);
  });
}
