// Diálogos (confirmar, senha, escolha) e avisos rápidos que qualquer parte do
// app pode abrir, inclusive o código que não é tela.

export interface OpcaoEscolha<T> {
  valor: T;
  rotulo: string;
  descricao?: string;
  perigo?: boolean;
}

export type PedidoDialogo =
  | { id: number; tipo: 'confirmar'; titulo: string; mensagem: string; confirmar: string; cancelar: string; perigo: boolean; resolve: (v: boolean) => void }
  | { id: number; tipo: 'alerta'; titulo: string; mensagem: string; resolve: (v: void) => void }
  | { id: number; tipo: 'senha'; titulo: string; mensagem: string; erro?: string; repetir: boolean; resolve: (v: string | null) => void }
  | { id: number; tipo: 'escolha'; titulo: string; mensagem: string; opcoes: OpcaoEscolha<unknown>[]; resolve: (v: unknown) => void };

let fila: PedidoDialogo[] = [];
let seq = 1;
const ouvintes = new Set<() => void>();

function avisar() {
  ouvintes.forEach((f) => f());
}

export function ouvirDialogos(fn: () => void) {
  ouvintes.add(fn);
  return () => {
    ouvintes.delete(fn);
  };
}

export function dialogoAtual(): PedidoDialogo | undefined {
  return fila[0];
}

export function fecharDialogo(id: number) {
  fila = fila.filter((d) => d.id !== id);
  avisar();
}

function enfileirar(p: PedidoDialogo) {
  fila = [...fila, p];
  avisar();
}

export function confirmar(o: { titulo: string; mensagem: string; confirmar?: string; cancelar?: string; perigo?: boolean }): Promise<boolean> {
  return new Promise((resolve) =>
    enfileirar({ id: seq++, tipo: 'confirmar', titulo: o.titulo, mensagem: o.mensagem, confirmar: o.confirmar ?? 'Confirmar', cancelar: o.cancelar ?? 'Cancelar', perigo: !!o.perigo, resolve }),
  );
}

export function alertar(o: { titulo: string; mensagem: string }): Promise<void> {
  return new Promise((resolve) => enfileirar({ id: seq++, tipo: 'alerta', titulo: o.titulo, mensagem: o.mensagem, resolve }));
}

export function pedirSenha(o: { titulo: string; mensagem?: string; erro?: string; repetir?: boolean }): Promise<string | null> {
  return new Promise((resolve) =>
    enfileirar({ id: seq++, tipo: 'senha', titulo: o.titulo, mensagem: o.mensagem ?? '', erro: o.erro, repetir: !!o.repetir, resolve }),
  );
}

export function escolher<T>(o: { titulo: string; mensagem?: string; opcoes: OpcaoEscolha<T>[] }): Promise<T | null> {
  return new Promise((resolve) =>
    enfileirar({
      id: seq++, tipo: 'escolha', titulo: o.titulo, mensagem: o.mensagem ?? '', opcoes: o.opcoes as OpcaoEscolha<unknown>[],
      resolve: resolve as (v: unknown) => void,
    }),
  );
}

// ---------- avisos rápidos ----------
export interface Aviso {
  id: number;
  texto: string;
  tipo: 'ok' | 'erro' | 'info';
  acao?: { rotulo: string; fn: () => void };
}

let avisos: Aviso[] = [];
const ouvintesAvisos = new Set<() => void>();

export function ouvirAvisos(fn: () => void) {
  ouvintesAvisos.add(fn);
  return () => {
    ouvintesAvisos.delete(fn);
  };
}

export function avisosAtuais(): Aviso[] {
  return avisos;
}

/** Tira um aviso da tela antes da hora (a pessoa tocou nele ou usou o botão dele). */
export function dispensarAviso(id: number) {
  if (!avisos.some((a) => a.id === id)) return;
  avisos = avisos.filter((a) => a.id !== id);
  ouvintesAvisos.forEach((f) => f());
}

export function avisar_(texto: string, tipo: Aviso['tipo'] = 'ok', acao?: Aviso['acao'], duracao?: number): number {
  const id = seq++;
  avisos = [...avisos.slice(-2), { id, texto, tipo, acao }];
  ouvintesAvisos.forEach((f) => f());
  setTimeout(() => dispensarAviso(id), duracao ?? (acao ? 6000 : 3200));
  return id;
}

export { avisar_ as toast };

// ---------- enviar uma cópia (no celular, pelo menu de compartilhar) ----------
let envioAberto = false;
const ouvintesEnvio = new Set<() => void>();

/** Abre a janela "Enviar uma cópia" (Google Drive, WhatsApp, Arquivos). */
export function pedirEnvio() {
  envioAberto = true;
  ouvintesEnvio.forEach((f) => f());
}

export function fecharEnvio() {
  envioAberto = false;
  ouvintesEnvio.forEach((f) => f());
}

export function ouvirEnvio(fn: () => void) {
  ouvintesEnvio.add(fn);
  return () => {
    ouvintesEnvio.delete(fn);
  };
}

export function envioPedido(): boolean {
  return envioAberto;
}
