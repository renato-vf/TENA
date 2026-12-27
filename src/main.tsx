import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './fonts.css';
import './styles.css';
import './celular.css';
import { App } from './App';
import { store, loadSQL } from './db/store';
import * as ops from './db/ops';
import * as calc from './db/calc';
import * as file from './db/file';
import { montarExcel } from './xlsx/exportar';
import * as cartoes from './db/cartoes';
import * as financiamentos from './db/financiamentos';
import * as metas from './db/metas';
import * as analise from './db/analise';
import { lerCodigo } from './lib/codigos';
import { gerarIcs } from './lib/ics';
import * as backup from './db/backup';
import * as anos from './db/anos';
import * as relatorio from './db/relatorio';
import * as cripto from './db/crypto';
import * as assistente from './db/assistente';
import { iniciarTeclado } from './ui/teclado';
import { iniciarGestos } from './ui/gestos';
import { iniciarInstalavel } from './ui/instalavel';
import * as aparelho from './db/aparelho';
import * as pdf from './pdf/documentos';

backup.iniciarCopiasAutomaticas();
iniciarTeclado();
iniciarGestos();
iniciarInstalavel();

// Carrega o SQLite logo de início (fica pronto antes do primeiro clique).
void loadSQL();

// Acesso para testes automatizados e para quem quiser explorar pelo console.
window.__tena = { store, ops, calc, file, montarExcel, cartoes, financiamentos, metas, analise, lerCodigo, gerarIcs, backup, anos, relatorio, cripto, assistente, aparelho, pdf };

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
