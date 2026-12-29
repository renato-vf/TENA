// Estrutura do app: menu lateral, barra de cima (arquivo, salvar, desfazer) e telas.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  BarChart3, BellRing, BookHeart, CalendarDays, ChevronDown, ChevronLeft, CircleHelp, CreditCard, Download, Eye, EyeOff, FileDown, FilePlus2, FileSpreadsheet, FileText, FolderOpen, Home, Landmark, LayoutList, LogOut, Plus, Printer, Receipt, Redo2, Repeat, Save, Search, Settings, Share, ShieldCheck, Sparkles, Target, Undo2,
} from 'lucide-react';
import { store, useStore } from './db/store';
import { abrirArquivo, fechar, guardarNoAparelho, salvar, salvarComo, salvarExportacao } from './db/file';
import { abertura, APARELHO, MODO_APARELHO, NESTE } from './db/aparelho';
import { EnvioHost } from './ui/envio';
import { montarCsv, montarExcel } from './xlsx/exportar';
import { DialogHost, Toasts } from './ui/host';
import { Logo, Menu, Modal, type MenuItem } from './ui/kit';
import { PalavraTrifena } from './ui/marca';
import { aplicarAparencia } from './ui/aparencia';
import { ehCelular, ondeArquivo, useCelular } from './ui/celular';
import { entrarDeslizando, voltarAgora } from './ui/gestos';
import { ehToque } from './ui/teclado';
import { Doca, Painel } from './ui/painel';
import { alternarPrivado, BorraoDosGraficos, usePrivado } from './ui/privado';
import { enviarPdf, montaPdf } from './ui/pdf';
import { pdfExtrato } from './pdf/documentos';
import { esquecerDaTela, esquecerVisitas, sairDaTela, useTemVolta } from './ui/voltar';
import { fazerCopiaAgora } from './screens/Copias';
import { escolher, pedirEnvio, toast } from './ui/servicos';
import { Boasvindas } from './screens/Boasvindas';
import { InicioScreen } from './screens/Inicio';
import { MesScreen } from './screens/Mes';
import { ExtratoScreen } from './screens/Extrato';
import { AnoScreen } from './screens/Ano';
import { LancamentosScreen } from './screens/Lancamentos';
import { FixasScreen } from './screens/Fixas';
import { ConfigScreen } from './screens/Config';
import { CartoesScreen } from './screens/Cartoes';
import { FinanciamentosScreen } from './screens/Financiamentos';
import { MetasScreen } from './screens/Metas';
import { MemoriasScreen } from './screens/Memorias';
import { AssistenteScreen } from './screens/Assistente';
import { encerrarAutomaticamente } from './db/anos';
import { gerarIcs } from './lib/ics';
import { abrirTutorial, limparRetomada, lugarAtual, lugarARetomar, type Tela } from './ui/navegar';
import { Tutorial, type PassoId } from './screens/Tutorial';
import { Busca } from './screens/Busca';
import { LancamentoDialog } from './screens/LancamentoDialog';
import { mesFechado } from './db/ops';
import { addMonths, currentYm, fmtTime, safeFileName } from './lib/format';
import { VERSAO } from './lib/versao';

/** Diz "sim" só na primeira vez (guardado no aparelho); sem onde guardar, nunca. */
function lembrarUmaVez(chave: string): boolean {
  try {
    if (localStorage.getItem(chave)) return false;
    localStorage.setItem(chave, '1');
    return true;
  } catch {
    return false;
  }
}

/** Antes de trocar de planilha: oferece salvar o que mudou. */
async function podeSair(): Promise<boolean> {
  if (!store.isOpen || !store.dirty || store.file.isExample) return true;
  // No celular, a planilha fica guardada no aparelho: só grava o que faltar.
  if (MODO_APARELHO) return guardarNoAparelho();
  const r = await escolher<'salvar' | 'descartar'>({
    titulo: 'Salvar as alterações?',
    mensagem: `"${store.file.fileName}" tem alterações que ainda não foram salvas.`,
    opcoes: [
      { valor: 'salvar', rotulo: 'Salvar e continuar' },
      { valor: 'descartar', rotulo: 'Continuar sem salvar', descricao: 'As alterações desde o último salvamento serão perdidas.', perigo: true },
    ],
  });
  if (r === 'salvar') return salvar();
  return r === 'descartar';
}

async function exportarExcel(anoPadrao: number) {
  const ano = await escolher<number>({
    titulo: 'Exportar para Excel (.xlsx)',
    mensagem: 'Gera uma planilha com o resumo do ano, uma aba por mês (com fórmulas), todos os lançamentos, as contas fixas e as contas bancárias.',
    opcoes: [anoPadrao - 1, anoPadrao, anoPadrao + 1].map((a) => ({ valor: a, rotulo: `Ano de ${a}` })),
  });
  if (!ano) return;
  const bytes = montarExcel(ano);
  const nome = `${safeFileName(store.meta('nome'))} ${ano}.xlsx`;
  await salvarExportacao(new Blob([bytes as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), nome, 'Planilha do Excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', '.xlsx');
}

async function exportarAgenda() {
  const meses = await escolher<number>({
    titulo: 'Lembretes na agenda do celular',
    mensagem: 'Gera um arquivo de agenda (.ics) com as contas a pagar. Abra-o no celular ou importe no Google Agenda ou no Outlook: o aviso chega na véspera e no dia de cada conta.',
    opcoes: [
      { valor: 3, rotulo: 'Próximos 3 meses' },
      { valor: 6, rotulo: 'Próximos 6 meses' },
      { valor: 12, rotulo: 'Próximos 12 meses' },
    ],
  });
  if (!meses) return;
  const { texto, quantidade } = gerarIcs(meses, store.meta('nome'), false);
  if (!quantidade) {
    toast('Não há contas em aberto nesse período.', 'erro');
    return;
  }
  const ok = await salvarExportacao(new Blob([texto], { type: 'text/calendar;charset=utf-8' }), `Contas - ${safeFileName(store.meta('nome'))}.ics`, 'Agenda (.ics)', 'text/calendar', '.ics');
  if (ok) toast(`${quantidade} lembretes gerados.`);
}

function Ajuda({ onClose }: { onClose: () => void }) {
  const celular = useCelular();
  return (
    <Modal titulo="Como usar o Trifena" onClose={onClose} semRascunho largo rodape={<>
      <button className="btn" onClick={() => abrirTutorial()}>{celular ? 'Ver o tutorial' : 'Abrir o tutorial de primeiros passos'}</button>
      <span className="spacer" />
      <button className="btn primary" onClick={onClose}>Entendi</button>
    </>}>
      <div className="col small ajuda" style={{ gap: '0.75rem', lineHeight: 1.6 }}>
        {celular && (
          <p><b>Andar pelo Trifena.</b> O botão <b>Menu</b>, embaixo, abre todas as telas e as ações da planilha. O <b>+</b> lança um gasto ou uma entrada de qualquer lugar. Para voltar, arraste da borda esquerda para o meio ou toque em <b>‹</b>. As janelas também fecham quando você puxa o título para baixo.</p>
        )}
        <p><b>1. Lance o que entra e o que sai.</b> {celular ? <>O <b>+</b> funciona em qualquer tela.</> : <>O botão <b>+ Novo lançamento</b> (ou a tecla <b>N</b>) funciona em qualquer tela.</>} Ao escrever a descrição, o Trifena sugere os lançamentos que você já fez: escolha um e ele preenche o resto. Na tela <b>Mês</b>, cada seção também tem o botão <b>Adicionar</b>. Marque <b>todo mês</b> para contas que se repetem. Prefere ver por dia? Use <b>Calendário</b>, no alto do Mês. Tem o código do boleto ou do Pix? Em <b>{celular ? 'Novo gasto' : 'Novo lançamento'}</b>, use <b>Colar código</b>: o valor e o vencimento são preenchidos sozinhos.</p>
        <p><b>Tena AI.</b> Prefere escrever do seu jeito? {celular ? 'Em' : 'Na aba'} <b>Tena AI</b>, conte o que aconteceu: "abasteci o carro, 150 no crédito do Nubank", "recebi 800 do cachê", "luz 230 vence dia 10". Ele lança, dá baixa ("paguei a fatura") e responde perguntas como "quanto posso gastar?" ou "o que vence esta semana?". Cada resposta mostra o que foi feito, com <b>Desfazer</b> e <b>Editar</b>. Ele funciona sem internet e aprende com os seus lançamentos a categoria de cada gasto.</p>
        <p><b>2. Cartões.</b> Cadastre o cartão com o dia do fechamento e do vencimento e lance cada compra uma vez (à vista, parcelada ou todo mês). As parcelas vão para as faturas certas e cada fatura entra sozinha no mês, no extrato e no ano.</p>
        <p><b>3. Financiamentos.</b> Informe a parcela, o total de parcelas, quantas já pagou e quanto falta pagar hoje (o valor de quitação que o banco mostra). As parcelas entram sozinhas nos meses e o Trifena simula quanto você economiza adiantando.</p>
        <p><b>4. Metas.</b> Crie a reserva de emergência e outros objetivos. O valor mensal entra como "Guardar dinheiro" e já sai do quanto você pode gastar.</p>
        <p><b>5. Veja quanto tem e quanto pode gastar.</b> O <b>Início</b> começa pelo <b>saldo atual</b>, que muda na hora em que você dá baixa numa conta. Logo abaixo vem o <b>livre para gastar</b>, que muitas vezes não muda junto: ele já contava com as contas do mês. {celular ? <>Em <b>Próximos 30 dias</b> fica o gráfico do saldo: toque nele, ou deslize o dedo para os lados, para ver cada dia.</> : <>O gráfico mostra o saldo dos próximos 30 dias: passe o mouse para ver cada um.</>} O botão <b>Posso comprar?</b> testa uma compra sem gravar nada. Os números com uma setinha mostram os detalhes ao {celular ? '' : 'passar o mouse ou '}tocar, e o <b>ⓘ</b> explica cada coisa. O saldo do banco está diferente? Toque na soma das contas, embaixo do painel, e use <b>Conferir</b>.</p>
        <p><b>6. Memórias.</b> Cada ano fica guardado {celular ? 'em' : 'na aba'} <b>Memórias</b>. Em janeiro, o Trifena avisa para encerrar o ano anterior (se você não fizer, ele encerra sozinho depois de 31 de janeiro). Ano encerrado não muda mais, mas dá para rever tudo, tirar o extrato e gerar o relatório do ano ou de um semestre em PDF, com um plano para o próximo período.</p>
        {MODO_APARELHO && (
          <p><b>7. No {APARELHO}.</b> A planilha fica guardada dentro do app, {NESTE}, e é salva sozinha a cada mudança. O Trifena abre pela tela inicial; para entrar direto na última planilha, mude em <b>Configurações › Geral</b>. Para levar ao computador ou ter uma cópia guardada, use <b>{ondeArquivo()} › Enviar cópia</b>: ela vai pelo menu de compartilhar (Google Drive, WhatsApp, Arquivos). Para trazer uma planilha do computador, use <b>{ondeArquivo()} › Importar{celular ? '' : ' planilha'}</b>. Apagar o ícone do Trifena apaga os dados junto, então envie uma cópia de vez em quando.</p>
        )}
        <p><b>{MODO_APARELHO ? '8. No computador.' : '7. Salve o arquivo.'}</b> Tudo fica num arquivo <b>.tena</b>. No Chrome e no Edge, ele é salvo sozinho no mesmo arquivo. Para usar em outro computador, leve no pendrive ou guarde numa pasta do <b>Google Drive</b>: abra o <b>Trifena.html</b> e depois o arquivo. Se a planilha mudar no outro computador enquanto está aberta aqui, o Trifena avisa. Arquivos antigos (.compasso) também abrem.</p>
        <p><b>Busca rápida.</b> {celular ? 'A lupa, no alto,' : 'Ctrl+K (ou a lupa no topo)'} acha qualquer conta ou compra pelo nome, leva a qualquer tela e faz as ações mais usadas.</p>
        {!MODO_APARELHO && !celular && <p><b>Atalhos:</b> N novo lançamento · Ctrl+K buscar · Ctrl+S salvar · Ctrl+Shift+S salvar como · Ctrl+O abrir · Ctrl+Z desfazer · Ctrl+Y refazer · Alt+← / Alt+→ mês anterior / próximo.</p>}
        <p className="muted">Seus dados não saem do seu {MODO_APARELHO ? 'aparelho' : 'computador'}: o Trifena não usa internet. Para proteger o arquivo, defina uma senha em Configurações › Senha e arquivo. O olho na barra de cima esconde todos os valores quando alguém está olhando.</p>
        <p className="muted" style={{ textAlign: 'center' }}>Trifena, versão {VERSAO} · O nome é uma homenagem à Trifena, a Tena.</p>
      </div>
    </Modal>
  );
}

function SaveState() {
  useStore();
  if (store.file.isExample) return <span className="save-state"><Sparkles size={13} />Exemplo (não é salvo)</span>;
  if (store.saving) return <span className="save-state"><span className="dot" />Salvando…</span>;
  if (store.saveError) return <span className="save-state erro" title={store.saveError}><span className="dot" />{store.saveError.length > 48 ? 'Não salvo' : store.saveError}</span>;
  if (MODO_APARELHO) return <span className="save-state"><span className="dot" style={{ color: 'var(--good)' }} />Guardado {NESTE}</span>;
  if (!store.file.handle && store.dirty) return <span className="save-state dirty"><span className="dot" />Ainda não salvo em arquivo</span>;
  if (store.dirty) return <span className="save-state dirty"><span className="dot" />Alterações não salvas</span>;
  return <span className="save-state"><span className="dot" style={{ color: 'var(--good)' }} />Salvo{store.lastSavedAt ? ` às ${fmtTime(store.lastSavedAt)}` : ''}</span>;
}

/** Desfaz a última mudança; o aviso oferece voltar atrás (no celular, ele é o "Refazer"). */
function desfazer() {
  if (store.undo()) toast('Desfeito.', 'ok', { rotulo: 'Refazer', fn: () => store.redo() && toast('Refeito.') });
}

/** Seção onde um lançamento rápido cai por padrão: a de gastos do dia a dia. */
function secaoDeGastoPadrao(): number | undefined {
  const v = store.value(
    `SELECT id FROM secoes WHERE tipo = 'saida' AND ativa = 1 AND COALESCE(sistema, '') = ''
     ORDER BY (lower(nome) LIKE '%extra%' OR lower(nome) LIKE '%variáve%' OR lower(nome) LIKE '%dia a dia%') DESC, ordem, id LIMIT 1`,
  );
  return v === undefined || v === null ? undefined : Number(v);
}

function Shell() {
  useStore();
  const celular = useCelular();
  const temVolta = useTemVolta();
  const telaInicial = (store.meta('tela_inicial') as Tela) || 'inicio';
  const [retorno] = useState(() => {
    esquecerVisitas(); // planilha nova na tela: o que foi visitado na outra não vale mais
    return lugarARetomar();
  });
  const [painel, setPainel] = useState(false);
  const [busca, setBusca] = useState(false);
  const [novoRapido, setNovoRapido] = useState(false);
  const [tela, setTela] = useState<Tela>(retorno?.tela ?? telaInicial);
  const inicioPlanilha = store.meta('data_inicio').slice(0, 7);
  const [ym, setYm] = useState(() => retorno?.ym ?? (inicioPlanilha && inicioPlanilha > currentYm() ? inicioPlanilha : currentYm()));
  const [ano, setAno] = useState(() => retorno?.ano ?? Number(ym.slice(0, 4)));
  useEffect(() => limparRetomada(), []);
  useEffect(() => {
    lugarAtual.tela = tela;
    lugarAtual.ym = ym;
    lugarAtual.ano = ano;
  }, [tela, ym, ano]);
  const onde = useRef({ tela, ym, ano });
  onde.current = { tela, ym, ano };
  /** Como a próxima tela chega: em cascata (pelo menu), empurrando a anterior (por um botão da página) ou parada (na volta). */
  const chegada = useRef<'cascata' | 'empurra' | 'volta'>('cascata');
  /** Vai para uma tela (e, se for o caso, para um mês), guardando a volta para onde a pessoa está. */
  const abrir = useCallback((t: Tela, mes?: string, peloMenu = false) => {
    const de = onde.current;
    if (t !== de.tela) {
      sairDaTela(() => {
        chegada.current = 'volta';
        setTela(de.tela);
        setYm(de.ym);
        setAno(de.ano);
      });
      chegada.current = peloMenu || !ehCelular() ? 'cascata' : 'empurra';
      setTela(t);
    }
    if (mes) setYm(mes);
    window.scrollTo?.(0, 0);
  }, []);
  // Conta as vezes em que se pediu a tela onde já se está (ex.: "Ver cartão" dentro de Cartões): ela abre de novo.
  const [vez, setVez] = useState(0);
  const [ajuda, setAjuda] = useState(false);
  const privado = usePrivado();
  const [tutorial, setTutorial] = useState<PassoId | null>(() => (store.meta('tutorial', '') === 'pendente' && !store.file.isExample ? 'inicio' : null));

  useEffect(() => {
    // Anos que terminaram há mais de um mês são encerrados sozinhos ao abrir.
    const anos = encerrarAutomaticamente();
    if (anos.length) toast(`${anos.join(', ')} ${anos.length === 1 ? 'foi encerrado' : 'foram encerrados'}. As memórias estão na aba Memórias.`, 'info');
  }, []);

  useEffect(() => {
    const abrir = (e: Event) => {
      setAjuda(false);
      setTutorial(((e as CustomEvent<string>).detail as PassoId) || 'inicio');
    };
    window.addEventListener('tena:tutorial', abrir);
    return () => {
      window.removeEventListener('tena:tutorial', abrir);
    };
  }, []);
  const simples = store.meta('modo') === 'simples';

  // Na primeira vez em que há para onde voltar, conta do gesto (uma vez só por aparelho).
  useEffect(() => {
    if (!celular || !temVolta || !ehToque()) return;
    const timer = window.setTimeout(() => {
      if (document.querySelector('.overlay, .painel-fundo') || !lembrarUmaVez('tena:dica-voltar')) return;
      toast('Para voltar, arraste da borda esquerda para o meio.', 'info', undefined, 5000);
    }, 900);
    return () => window.clearTimeout(timer);
  }, [celular, temVolta]);

  useEffect(() => {
    const ir = (e: Event) => {
      const t = (e as CustomEvent<Tela>).detail;
      if (!t) return;
      if (t === onde.current.tela) {
        esquecerDaTela();
        setVez((v) => v + 1);
      }
      abrir(t);
    };
    window.addEventListener('tena:ir', ir);
    return () => window.removeEventListener('tena:ir', ir);
  }, [abrir]);

  const irMes = useCallback((m?: string) => abrir('mes', m), [abrir]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const alvo = e.target as HTMLElement;
      const digitando = alvo && (alvo.tagName === 'INPUT' || alvo.tagName === 'TEXTAREA' || alvo.tagName === 'SELECT' || alvo.isContentEditable);
      const ctrl = e.ctrlKey || e.metaKey;
      if (ctrl && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setBusca((v) => !v);
      } else if (!digitando && !ctrl && !e.altKey && e.key === '/') {
        e.preventDefault();
        setBusca(true);
      } else if (!digitando && !ctrl && !e.altKey && (e.key === 'n' || e.key === 'N') && !document.querySelector('.overlay')) {
        e.preventDefault();
        setNovoRapido(true);
      } else if (ctrl && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void (e.shiftKey ? salvarComo() : salvar());
      } else if (ctrl && e.key.toLowerCase() === 'o') {
        e.preventDefault();
        void (async () => {
          if (await podeSair()) await abrirArquivo().catch((err) => toast(String(err?.message ?? err), 'erro'));
        })();
      } else if (!digitando && ctrl && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        desfazer();
      } else if (!digitando && ctrl && (e.key.toLowerCase() === 'y' || (e.shiftKey && e.key.toLowerCase() === 'z'))) {
        e.preventDefault();
        if (store.redo()) toast('Refeito.');
      } else if (!digitando && e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight') && (tela === 'mes' || tela === 'extrato')) {
        e.preventDefault();
        setYm((m) => addMonths(m, e.key === 'ArrowLeft' ? -1 : 1));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [tela]);

  // Celular: quando o título da página passa por baixo da barra de cima, ele aparece nela.
  const topo = useRef<HTMLDivElement>(null);
  const tituloNoTopo = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!celular) return;
    const raiz = document.documentElement;
    let quadro = 0;
    const ver = () => {
      quadro = 0;
      const pagina = document.querySelector('.main > .content');
      const t = pagina?.querySelector<HTMLElement>('.mes-titulo') ?? pagina?.querySelector<HTMLElement>('h1');
      const passou = t ? t.getBoundingClientRect().bottom < (topo.current?.getBoundingClientRect().bottom ?? 60) - 6 : window.scrollY > 90;
      // Nas telas de um mês ou de um ano, o título grande é a data: a barra diz de que tela se trata.
      const nome = t?.classList.contains('mes-titulo') ? { mes: 'Mês', extrato: 'Extrato', ano: 'Ano' }[tela as string] : undefined;
      const completo = pagina?.querySelector<HTMLElement>('[data-titulo]')?.dataset.titulo || t?.textContent || '';
      if (tituloNoTopo.current && (passou || nome)) tituloNoTopo.current.textContent = passou ? completo : nome!;
      raiz.classList.toggle('rolou', passou || !!nome);
    };
    const agendar = () => {
      if (!quadro) quadro = requestAnimationFrame(ver);
    };
    ver();
    window.addEventListener('scroll', agendar, { passive: true });
    return () => {
      cancelAnimationFrame(quadro);
      window.removeEventListener('scroll', agendar);
      raiz.classList.remove('rolou');
    };
  }, [celular, tela]);

  const nav: { id: Tela; rotulo: string; icone: JSX.Element; simples?: boolean }[] = [
    { id: 'inicio', rotulo: 'Início', icone: <Home size={19} />, simples: true },
    { id: 'assistente', rotulo: 'Tena AI', icone: <Sparkles size={19} />, simples: true },
    { id: 'mes', rotulo: 'Mês', icone: <CalendarDays size={19} />, simples: true },
    { id: 'extrato', rotulo: 'Extrato do mês', icone: <Receipt size={19} />, simples: true },
    { id: 'cartoes', rotulo: 'Cartões', icone: <CreditCard size={19} />, simples: true },
    { id: 'financiamentos', rotulo: 'Financiamentos', icone: <Landmark size={19} /> },
    { id: 'metas', rotulo: 'Metas', icone: <Target size={19} /> },
    { id: 'memorias', rotulo: 'Memórias', icone: <BookHeart size={19} />, simples: true },
    { id: 'ano', rotulo: 'Ano', icone: <BarChart3 size={19} /> },
    { id: 'lancamentos', rotulo: 'Lançamentos', icone: <LayoutList size={19} /> },
    { id: 'fixas', rotulo: 'Fixas e parcelas', icone: <Repeat size={19} /> },
  ];

  const telas = nav.filter((n) => !simples || n.simples);

  const novo = async () => {
    if (await podeSair()) fechar();
  };
  const abrirOutra = () => void abrirArquivo().catch((e) => toast(String(e?.message ?? e), 'erro'));

  // O que dá para fazer com a planilha: no computador, no menu "Arquivo"; no celular, dentro do botão "Menu".
  const acoes: MenuItem[] = [
    { titulo: 'Planilha' },
    ...(MODO_APARELHO
      ? [
          { label: 'Enviar cópia (.tena)…', curto: 'Enviar cópia', icon: <Share size={16} />, onClick: () => pedirEnvio() },
          { label: 'Importar planilha…', curto: 'Importar', icon: <FolderOpen size={16} />, onClick: abrirOutra },
          { label: 'Trocar de planilha…', curto: 'Trocar planilha', icon: <FilePlus2 size={16} />, onClick: novo },
        ]
      : [
          { label: 'Nova planilha…', curto: 'Nova planilha', icon: <FilePlus2 size={16} />, onClick: novo },
          { label: 'Abrir…  (Ctrl+O)', curto: 'Abrir', icon: <FolderOpen size={16} />, onClick: async () => { if (await podeSair()) abrirOutra(); } },
          { label: 'Salvar  (Ctrl+S)', curto: 'Salvar', icon: <Save size={16} />, onClick: () => void salvar() },
          { label: 'Salvar como…', curto: 'Salvar como', icon: <FileDown size={16} />, onClick: () => void salvarComo() },
        ]),
    { separador: true },
    { titulo: 'Exportar' },
    { label: 'Excel (.xlsx)…', curto: 'Excel', icon: <FileSpreadsheet size={16} />, onClick: () => void exportarExcel(Number(ym.slice(0, 4))) },
    {
      label: 'CSV (todos os lançamentos)', curto: 'CSV', icon: <Download size={16} />,
      onClick: () => void salvarExportacao(new Blob([montarCsv()], { type: 'text/csv;charset=utf-8' }), `${safeFileName(store.meta('nome'))}.csv`, 'Planilha CSV', 'text/csv', '.csv'),
    },
    montaPdf()
      ? { label: 'Extrato do mês em PDF', curto: 'Extrato em PDF', icon: <FileText size={16} />, onClick: () => enviarPdf(() => pdfExtrato(ym)) }
      : { label: 'Imprimir extrato / PDF', curto: 'Extrato em PDF', icon: <Printer size={16} />, onClick: () => { abrir('extrato'); setTimeout(() => window.print(), 350); } },
    { label: 'Lembretes na agenda (.ics)…', curto: 'Lembretes', icon: <BellRing size={16} />, onClick: () => void exportarAgenda() },
    ...(MODO_APARELHO
      ? []
      : [
          { separador: true },
          { label: 'Fazer cópia de segurança agora', curto: 'Cópia de segurança', icon: <ShieldCheck size={16} />, onClick: () => void fazerCopiaAgora() },
          { separador: true },
          { label: 'Fechar planilha', curto: 'Fechar planilha', icon: <LogOut size={16} />, onClick: novo },
        ]),
  ];

  // Destaque do menu: uma "pílula" elástica que vai até o item ativo. Cada borda anda sozinha:
  // a da frente chega primeiro e a de trás alcança depois, então a pílula estica e volta.
  const lateral = useRef<HTMLElement>(null);
  const [pilula, setPilula] = useState({ l: 0, t: 0, r: 0, b: 0, on: false, pronto: false, trans: '' });
  useLayoutEffect(() => {
    const aside = lateral.current;
    if (!aside) return;
    const medir = () => {
      const el = aside.querySelector<HTMLElement>('.nav-item.active');
      if (!el) {
        setPilula((p) => ({ ...p, on: false }));
        return;
      }
      const n = {
        l: el.offsetLeft,
        t: el.offsetTop,
        r: aside.clientWidth - el.offsetLeft - el.offsetWidth,
        b: aside.clientHeight - el.offsetTop - el.offsetHeight,
      };
      setPilula((p) => {
        if (p.on && p.l === n.l && p.t === n.t && p.r === n.r && p.b === n.b) return p;
        const curva = 'cubic-bezier(0.22, 1, 0.36, 1)';
        const tempo = (frente: boolean) => (frente ? '0.26s' : '0.52s');
        const desce = n.t > p.t;
        const direita = n.l > p.l;
        const trans = !p.on
          ? 'opacity 0.2s'
          : [
              `top ${tempo(!desce)} ${curva}`,
              `bottom ${tempo(desce)} ${curva}`,
              `left ${tempo(!direita)} ${curva}`,
              `right ${tempo(direita)} ${curva}`,
              'opacity 0.2s',
            ].join(', ');
        return { ...n, on: true, pronto: p.pronto, trans };
      });
    };
    medir();
    // Mede de novo quando qualquer parte da barra muda de tamanho (ex.: as fontes terminam de carregar).
    const ro = new ResizeObserver(medir);
    ro.observe(aside);
    aside.querySelectorAll(':scope > *').forEach((filho) => ro.observe(filho));
    void document.fonts?.ready.then(medir);
    window.addEventListener('resize', medir);
    const raf = requestAnimationFrame(() => setPilula((p) => (p.pronto ? p : { ...p, pronto: true })));
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', medir);
      cancelAnimationFrame(raf);
    };
  }, [tela, simples, celular]);
  // Cascata: ao trocar de tela, os blocos chegam um logo depois do outro (rápido e sem desfoque).
  // Quem já tem a própria animação de entrada fica de fora, para nada animar duas vezes.
  useLayoutEffect(() => {
    const conteudo = document.querySelector<HTMLElement>('.main > .content');
    const modo = chegada.current;
    chegada.current = 'cascata';
    if (!conteudo || modo === 'volta' || (modo === 'empurra' && entrarDeslizando())) return;
    const blocos: HTMLElement[] = [];
    for (const filho of Array.from(conteudo.children) as HTMLElement[]) {
      if (filho.matches('.ia-entrada, .ia-fim, .overlay')) continue;
      if (filho.classList.contains('grid')) blocos.push(...(Array.from(filho.children) as HTMLElement[]));
      else blocos.push(filho);
    }
    blocos
      .filter((el) => getComputedStyle(el).animationName === 'none')
      .slice(0, 12)
      .forEach((el, i) => {
        el.style.setProperty('--i', String(Math.min(i, 6)));
        el.classList.add('cascata');
      });
    const fim = (e: AnimationEvent) => {
      if (e.animationName !== 'cascata') return;
      const el = e.target as HTMLElement;
      el.classList.remove('cascata');
      el.style.removeProperty('--i');
    };
    conteudo.addEventListener('animationend', fim);
    return () => conteudo.removeEventListener('animationend', fim);
  }, [tela]);

  useEffect(() => {
    // Telas baixas: leva o item ativo para a vista no menu do lado.
    lateral.current?.querySelector('.nav-item.active')?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [tela]);

  return (
    <div className="app">
      {!celular && <aside className="sidebar" ref={lateral}>
        <span
          className="nav-pill"
          aria-hidden="true"
          style={{ left: pilula.l, top: pilula.t, right: pilula.r, bottom: pilula.b, opacity: pilula.on ? 1 : 0, transition: pilula.pronto ? pilula.trans : 'none' }}
        />
        <div className="brand">
          <div className="brand-logo">
            <Logo size={36} />
          </div>
          <div className="brand-text">
            <div className="brand-name"><PalavraTrifena altura={20} /></div>
            <div className="brand-file ellipsis" title={store.file.fileName}>{store.meta('nome')}</div>
          </div>
        </div>
        <button className="novo-rapido" onClick={() => setNovoRapido(true)} title="Novo lançamento (tecla N)" aria-label="Novo lançamento">
          <Plus size={19} strokeWidth={2.4} />
          <span className="nav-label">Novo lançamento</span>
        </button>
        {telas.map((n) => (
          <button key={n.id} className={`nav-item ${tela === n.id ? 'active' : ''}`} onClick={() => abrir(n.id, undefined, true)} title={n.rotulo}>
            {n.icone}
            <span className="nav-label">{n.rotulo}</span>
          </button>
        ))}
        <div className="nav-sep" />
        <button className={`nav-item ${tela === 'config' ? 'active' : ''}`} onClick={() => abrir('config', undefined, true)} title="Configurações">
          <Settings size={19} />
          <span className="nav-label">Configurações</span>
        </button>
        <button className="nav-item" onClick={() => setAjuda(true)} title="Como usar">
          <CircleHelp size={19} />
          <span className="nav-label">Como usar</span>
        </button>
        <div className="sidebar-foot">Privado por natureza. Simples por escolha.</div>
      </aside>}

      <main className="main">
        {celular && <div className="borda-topo no-print" aria-hidden="true" />}
        <div className="topbar" ref={topo}>
          <div className="grow row" style={{ minWidth: 0 }}>
            {celular && (temVolta
              ? <button className="icon-btn topbar-volta" onClick={voltarAgora} aria-label="Voltar"><ChevronLeft size={27} strokeWidth={2.3} /></button>
              : <span className="topbar-marca" aria-hidden="true"><Logo size={32} /></span>)}
            {celular && <span className="topbar-titulo" aria-hidden="true" ref={tituloNoTopo} />}
            <span className="bold ellipsis" title={store.file.fileName}>{store.file.fileName}</span>
            <SaveState />
          </div>
          <button className="busca-botao" onClick={() => setBusca(true)} title="Busca rápida (Ctrl+K)" aria-label="Busca rápida">
            <Search size={16} /><span className="busca-botao-txt">Buscar</span><kbd>Ctrl K</kbd>
          </button>
          <button className="icon-btn" onClick={alternarPrivado} title={privado ? 'Mostrar os valores' : 'Esconder os valores (para quando alguém estiver olhando)'} aria-label={privado ? 'Mostrar valores' : 'Esconder valores'} aria-pressed={privado}>
            {privado ? <EyeOff size={18} /> : <Eye size={18} />}
          </button>
          {(!celular || store.canUndo) && (
            <button className="icon-btn topbar-desfazer" onClick={desfazer} disabled={!store.canUndo} title="Desfazer (Ctrl+Z)" aria-label="Desfazer">
              <Undo2 size={18} />
            </button>
          )}
          {!celular && (
            <button className="icon-btn" onClick={() => store.redo() && toast('Refeito.')} disabled={!store.canRedo} title="Refazer (Ctrl+Y)" aria-label="Refazer">
              <Redo2 size={18} />
            </button>
          )}
          {!MODO_APARELHO && (
            <button className="btn primary sm" onClick={() => void salvar()} title="Salvar (Ctrl+S)">
              <Save size={16} /> Salvar
            </button>
          )}
          {!celular && (
            <Menu
              trigger={(abrirMenu) => (
                <button className="btn sm" onClick={abrirMenu}>
                  Arquivo <ChevronDown size={15} />
                </button>
              )}
              itens={acoes}
            />
          )}
        </div>

        {store.file.isExample && (
          <div className="alerta info no-print" style={{ margin: '1rem 1.5rem 0' }}>
            <Sparkles size={18} />
            <span className="grow">{celular ? <><b>Exemplo</b> com dados fictícios. Nada aqui é salvo.</> : <>Este é um <b>exemplo com dados fictícios</b>. Mexa à vontade: nada aqui é salvo.</>}</span>
            <button className="btn primary sm" onClick={novo}>{celular ? 'Criar a minha' : 'Criar minha planilha'}</button>
          </div>
        )}
        {!store.file.isExample && !store.file.handle && !MODO_APARELHO && (
          <div className="alerta no-print" style={{ margin: '1rem 1.5rem 0' }}>
            <Save size={18} />
            <span className="grow">Esta planilha ainda não foi salva num arquivo. Salve agora para não perder nada.</span>
            <button className="btn primary sm" onClick={() => void salvarComo()}>Salvar agora</button>
          </div>
        )}

        {tela === 'inicio' && <InicioScreen irMes={irMes} irExtrato={() => abrir('extrato', currentYm())} />}
        {tela === 'assistente' && <AssistenteScreen />}
        {tela === 'mes' && <MesScreen ym={ym} setYm={setYm} irExtrato={() => abrir('extrato')} />}
        {tela === 'extrato' && <ExtratoScreen ym={ym} setYm={setYm} />}
        {tela === 'cartoes' && <CartoesScreen key={vez} />}
        {tela === 'financiamentos' && <FinanciamentosScreen />}
        {tela === 'metas' && <MetasScreen />}
        {tela === 'memorias' && <MemoriasScreen key={vez} />}
        {tela === 'ano' && <AnoScreen ano={ano} setAno={setAno} irMes={irMes} />}
        {tela === 'lancamentos' && <LancamentosScreen />}
        {tela === 'fixas' && <FixasScreen />}
        {tela === 'config' && <ConfigScreen />}
      </main>
      {celular && (
        <>
          <div className="borda-baixo no-print" aria-hidden="true" />
          <div id="tena-fixos" />
          <Doca aberto={painel} compacta={tela === 'assistente'} onMenu={() => setPainel((v) => !v)} onNovo={() => { setPainel(false); setNovoRapido(true); }} />
        </>
      )}
      {celular && painel && (
        <Painel
          nome={store.meta('nome')}
          situacao={<SaveState />}
          telas={[...telas, { id: 'config', rotulo: 'Configurações', icone: <Settings size={19} /> }]}
          atual={tela}
          onTela={(t) => { setPainel(false); abrir(t as Tela, undefined, true); }}
          acoes={[
            ...acoes.filter((a) => a.onClick).map((a) => ({ rotulo: a.curto ?? String(a.label), icone: a.icon, fn: a.onClick! })),
            { rotulo: 'Como usar', icone: <CircleHelp size={16} />, fn: () => setAjuda(true) },
          ]}
          onClose={() => setPainel(false)}
        />
      )}
      {ajuda && <Ajuda onClose={() => setAjuda(false)} />}
      {busca && <Busca onClose={() => setBusca(false)} />}
      {novoRapido && (
        <LancamentoDialog
          ym={(tela === 'mes' || tela === 'extrato') && !mesFechado(ym) ? ym : currentYm()}
          secaoId={secaoDeGastoPadrao()}
          onClose={() => setNovoRapido(false)}
        />
      )}
      {tutorial && <Tutorial inicial={tutorial} onClose={() => { setTutorial(null); abrir('inicio'); }} />}
    </div>
  );
}

store.avisarAnoFechado = () =>
  toast('Esse item é de um ano encerrado e não pode mais ser alterado. Dá para consultar tudo na aba Memórias.', 'erro');

/** Depois deste tempo fora da tela, voltar ao app é como abrir de novo. */
const TEMPO_FORA = 15 * 60_000;

/** Guarda a planilha e volta para a tela inicial, se nada estiver sendo preenchido. */
async function voltarParaATelaInicial() {
  if (!store.isOpen || document.querySelector('.overlay') || /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName ?? '')) return;
  if (await podeSair()) fechar();
}

export function App() {
  useStore();
  useEffect(() => {
    aplicarAparencia();
  });
  // O iPhone às vezes mantém o app vivo por horas e às vezes recarrega: para quem escolheu começar pela
  // tela inicial, os dois casos ficam iguais.
  useEffect(() => {
    if (!MODO_APARELHO) return;
    let saiu = 0;
    const mudou = () => {
      if (document.visibilityState === 'hidden') saiu = Date.now();
      else if (saiu && Date.now() - saiu > TEMPO_FORA && abertura() === 'inicial') void voltarParaATelaInicial();
    };
    document.addEventListener('visibilitychange', mudou);
    return () => document.removeEventListener('visibilitychange', mudou);
  }, []);
  useEffect(() => {
    const antes = (e: BeforeUnloadEvent) => {
      if (store.isOpen && store.dirty && !store.file.isExample) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', antes);
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
    const tema = () => aplicarAparencia();
    mq?.addEventListener?.('change', tema);
    return () => {
      window.removeEventListener('beforeunload', antes);
      mq?.removeEventListener?.('change', tema);
    };
  }, []);
  return (
    <>
      {store.isOpen ? <Shell key={store.sessao} /> : <Boasvindas />}
      <BorraoDosGraficos />
      {MODO_APARELHO && <EnvioHost />}
      <DialogHost />
      <Toasts />
    </>
  );
}

