// Estrutura do app: menu lateral, barra de cima (arquivo, salvar, desfazer) e telas.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  BarChart3, BellRing, BookHeart, CalendarDays, ChevronDown, CircleHelp, CreditCard, Download, Eye, EyeOff, FileDown, FilePlus2, FileSpreadsheet, FolderOpen, Home, Landmark, LayoutList, LogOut, Plus, Printer, Receipt, Redo2, Repeat, Save, Search, Settings, Share, ShieldCheck, Sparkles, Target, Undo2,
} from 'lucide-react';
import { store, useStore } from './db/store';
import { abrirArquivo, fechar, guardarNoAparelho, salvar, salvarComo, salvarExportacao } from './db/file';
import { APARELHO, MODO_APARELHO, NESTE } from './db/aparelho';
import { EnvioHost } from './ui/envio';
import { montarCsv, montarExcel } from './xlsx/exportar';
import { DialogHost, Toasts } from './ui/host';
import { Logo, Menu, Modal } from './ui/kit';
import { PalavraTena } from './ui/marca';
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
import { aplicarPaleta, limparPaleta, PALETA_MARCA, paletaDestaque } from './ui/cores';
import { Tutorial, type PassoId } from './screens/Tutorial';
import { Busca } from './screens/Busca';
import { LancamentoDialog } from './screens/LancamentoDialog';
import { mesFechado } from './db/ops';
import { addMonths, currentYm, fmtTime, safeFileName } from './lib/format';

function lerPrivado(): boolean {
  try {
    return localStorage.getItem('tena:privado') === '1';
  } catch {
    return false;
  }
}

function aplicarAparencia() {
  const root = document.documentElement;
  if (!store.isOpen) {
    root.dataset.theme = window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    root.dataset.fonte = 'normal';
    limparPaleta();
    return;
  }
  const tema = store.meta('tema');
  const escuro = tema === 'escuro' || (tema === 'sistema' && window.matchMedia?.('(prefers-color-scheme: dark)').matches);
  root.dataset.theme = escuro ? 'dark' : 'light';
  root.dataset.fonte = store.meta('fonte');
  // Cor da marca (petróleo; no escuro, o verde da folha) ou a paleta montada a partir da cor escolhida.
  // Cores padrão de versões antigas (azul e verde-água) só valem como escolha se a pessoa escolheu de fato.
  const d = (store.meta('destaque') || '').toLowerCase();
  const escolhida = store.meta('destaque_escolhido') === '1';
  const marca = !d || d === '#02505b' || (!escolhida && ['#0f766e', '#2563eb'].includes(d));
  aplicarPaleta(marca ? PALETA_MARCA[escuro ? 'escuro' : 'claro'] : paletaDestaque(d, escuro));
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
  return (
    <Modal titulo="Como usar o Tena" onClose={onClose} largo rodape={<>
      <button className="btn" onClick={() => abrirTutorial()}>Abrir o tutorial de primeiros passos</button>
      <span className="spacer" />
      <button className="btn primary" onClick={onClose}>Entendi</button>
    </>}>
      <div className="col small" style={{ gap: '0.75rem', lineHeight: 1.6 }}>
        <p><b>1. Lance o que entra e o que sai.</b> O botão <b>+ Novo lançamento</b> (ou a tecla <b>N</b>) funciona em qualquer tela. Ao escrever a descrição, o Tena sugere os lançamentos que você já fez: escolha um e ele preenche o resto. Na tela <b>Mês</b>, cada seção também tem o botão <b>Adicionar</b>. Marque <b>todo mês</b> para contas que se repetem. Prefere ver por dia? Use <b>Calendário</b>, no alto do Mês. Tem o código do boleto ou do Pix? Em <b>Novo lançamento</b>, use <b>Colar código</b>: o valor e o vencimento são preenchidos sozinhos.</p>
        <p><b>Tena AI.</b> Prefere escrever do seu jeito? Na aba <b>Tena AI</b>, conte o que aconteceu: "abasteci o carro, 150 no crédito do Nubank", "recebi 800 do cachê", "luz 230 vence dia 10". Ele lança, dá baixa ("paguei a fatura") e responde perguntas como "quanto posso gastar?" ou "o que vence esta semana?". Cada resposta mostra o que foi feito, com <b>Desfazer</b> e <b>Editar</b>. Ele funciona sem internet e aprende com os seus lançamentos a categoria de cada gasto.</p>
        <p><b>2. Cartões.</b> Cadastre o cartão com o dia do fechamento e do vencimento e lance cada compra uma vez (à vista, parcelada ou todo mês). As parcelas vão para as faturas certas e cada fatura entra sozinha no mês, no extrato e no ano.</p>
        <p><b>3. Financiamentos.</b> Informe a parcela, o total de parcelas, quantas já pagou e quanto falta pagar hoje (o valor de quitação que o banco mostra). As parcelas entram sozinhas nos meses e o Tena simula quanto você economiza adiantando.</p>
        <p><b>4. Metas.</b> Crie a reserva de emergência e outros objetivos. O valor mensal entra como "Guardar dinheiro" e já sai do quanto você pode gastar.</p>
        <p><b>5. Veja quanto pode gastar.</b> O <b>Início</b> mostra o livre para gastar e o Horizonte (passe o mouse ou o dedo para ver o saldo de cada dia), a saúde financeira e o botão <b>Posso comprar?</b>, que testa uma compra sem gravar nada. Os números com uma setinha mostram os detalhes ao passar o mouse ou tocar, e o <b>ⓘ</b> explica cada coisa. Logo abaixo do número grande fica o <b>Em conta hoje</b>, que muda quando você dá baixa numa conta. O livre para gastar muitas vezes não muda: ele já contava com as contas do mês. Em <b>Saldo hoje</b>, o botão <b>Conferir</b> iguala o saldo ao do banco.</p>
        <p><b>6. Memórias.</b> Cada ano fica guardado na aba <b>Memórias</b>. Em janeiro, o Tena avisa para encerrar o ano anterior (se você não fizer, ele encerra sozinho depois de 31 de janeiro). Ano encerrado não muda mais, mas dá para rever tudo, tirar o extrato e gerar o relatório do ano ou de um semestre em PDF, com um plano para o próximo período.</p>
        {MODO_APARELHO && (
          <p><b>7. No {APARELHO}.</b> A planilha fica guardada dentro do app, {NESTE}, e é salva sozinha a cada mudança. Para levar ao computador ou ter uma cópia guardada, use <b>Arquivo › Enviar cópia</b>: ela vai pelo menu de compartilhar (Google Drive, WhatsApp, Arquivos). Para trazer uma planilha do computador, use <b>Arquivo › Importar planilha</b>. Apagar o ícone do Tena apaga os dados junto, então envie uma cópia de vez em quando.</p>
        )}
        <p><b>{MODO_APARELHO ? '8. No computador.' : '7. Salve o arquivo.'}</b> Tudo fica num arquivo <b>.tena</b>. No Chrome e no Edge, ele é salvo sozinho no mesmo arquivo. Para usar em outro computador, leve no pendrive ou guarde numa pasta do <b>Google Drive</b>: abra o <b>Tena.html</b> e depois o arquivo. Se a planilha mudar no outro computador enquanto está aberta aqui, o Tena avisa. Arquivos antigos (.compasso) também abrem.</p>
        <p><b>Busca rápida:</b> Ctrl+K (ou a lupa no topo) acha qualquer conta ou compra pelo nome, leva a qualquer tela e faz as ações mais usadas.</p>
        {!MODO_APARELHO && <p><b>Atalhos:</b> N novo lançamento · Ctrl+K buscar · Ctrl+S salvar · Ctrl+Shift+S salvar como · Ctrl+O abrir · Ctrl+Z desfazer · Ctrl+Y refazer · Alt+← / Alt+→ mês anterior / próximo.</p>}
        <p className="muted">Seus dados não saem do seu {MODO_APARELHO ? 'aparelho' : 'computador'}: o Tena não usa internet. Para proteger o arquivo, defina uma senha em Configurações › Senha e arquivo. O olho na barra de cima esconde os valores quando alguém está olhando.</p>
        <p className="muted" style={{ textAlign: 'center' }}>Tena, versão 5.3 · O nome é uma homenagem à Tena.</p>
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
  const telaInicial = (store.meta('tela_inicial') as Tela) || 'inicio';
  const [retorno] = useState(lugarARetomar);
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
  const [ajuda, setAjuda] = useState(false);
  const [privado, setPrivado] = useState(lerPrivado);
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
    const abrirBusca = () => setBusca(true);
    window.addEventListener('tena:tutorial', abrir);
    window.addEventListener('tena:busca', abrirBusca);
    return () => {
      window.removeEventListener('tena:tutorial', abrir);
      window.removeEventListener('tena:busca', abrirBusca);
    };
  }, []);
  const simples = store.meta('modo') === 'simples';

  useEffect(() => {
    document.documentElement.dataset.privado = privado ? '1' : '';
    try {
      localStorage.setItem('tena:privado', privado ? '1' : '0');
    } catch {
      /* preferência só desta sessão */
    }
  }, [privado]);

  useEffect(() => {
    const ir = (e: Event) => {
      const t = (e as CustomEvent<Tela>).detail;
      if (t) setTela(t);
      window.scrollTo?.(0, 0);
    };
    window.addEventListener('tena:ir', ir);
    return () => window.removeEventListener('tena:ir', ir);
  }, []);

  const irMes = useCallback((m?: string) => {
    if (m) setYm(m);
    setTela('mes');
  }, []);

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
        if (store.undo()) toast('Desfeito.');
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

  const novo = async () => {
    if (await podeSair()) fechar();
  };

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
  }, [tela, simples]);
  // Cascata: ao trocar de tela, os blocos chegam um logo depois do outro (rápido e sem desfoque).
  // Quem já tem a própria animação de entrada fica de fora, para nada animar duas vezes.
  useLayoutEffect(() => {
    const conteudo = document.querySelector<HTMLElement>('.main > .content');
    if (!conteudo) return;
    const blocos: HTMLElement[] = [];
    for (const filho of Array.from(conteudo.children) as HTMLElement[]) {
      if (filho.matches('.ia-entrada, .ia-fim, .overlay, .modal')) continue;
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
    // Leva o item ativo para a vista na barra de baixo do celular.
    lateral.current?.querySelector('.nav-item.active')?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [tela]);

  return (
    <div className="app">
      <aside className="sidebar" ref={lateral}>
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
            <div className="brand-name"><PalavraTena altura={17} /></div>
            <div className="brand-file ellipsis" title={store.file.fileName}>{store.meta('nome')}</div>
          </div>
        </div>
        <button className="novo-rapido" onClick={() => setNovoRapido(true)} title="Novo lançamento (tecla N)" aria-label="Novo lançamento">
          <Plus size={19} strokeWidth={2.4} />
          <span className="nav-label">Novo lançamento</span>
        </button>
        {nav.filter((n) => !simples || n.simples).map((n) => (
          <button key={n.id} className={`nav-item ${tela === n.id ? 'active' : ''}`} onClick={() => setTela(n.id)} title={n.rotulo}>
            {n.icone}
            <span className="nav-label">{n.rotulo}</span>
          </button>
        ))}
        <div className="nav-sep" />
        <button className={`nav-item ${tela === 'config' ? 'active' : ''}`} onClick={() => setTela('config')} title="Configurações">
          <Settings size={19} />
          <span className="nav-label">Configurações</span>
        </button>
        <button className="nav-item" onClick={() => setAjuda(true)} title="Como usar">
          <CircleHelp size={19} />
          <span className="nav-label">Como usar</span>
        </button>
        <div className="sidebar-foot">Privado por natureza. Simples por escolha.</div>
      </aside>

      <main className="main">
        <div className="topbar">
          <div className="grow row" style={{ minWidth: 0 }}>
            <span className="topbar-marca" aria-hidden="true"><Logo size={30} /></span>
            <span className="bold ellipsis" title={store.file.fileName}>{store.file.fileName}</span>
            <SaveState />
          </div>
          <button className="busca-botao" onClick={() => setBusca(true)} title="Busca rápida (Ctrl+K)" aria-label="Busca rápida">
            <Search size={16} /><span className="busca-botao-txt">Buscar</span><kbd>Ctrl K</kbd>
          </button>
          <button className="icon-btn" onClick={() => setPrivado((v) => !v)} title={privado ? 'Mostrar os valores' : 'Esconder os valores (para quando alguém estiver olhando)'} aria-label={privado ? 'Mostrar valores' : 'Esconder valores'} aria-pressed={privado}>
            {privado ? <EyeOff size={18} /> : <Eye size={18} />}
          </button>
          <button className="icon-btn" onClick={() => store.undo() && toast('Desfeito.')} disabled={!store.canUndo} title="Desfazer (Ctrl+Z)" aria-label="Desfazer">
            <Undo2 size={18} />
          </button>
          <button className="icon-btn" onClick={() => store.redo() && toast('Refeito.')} disabled={!store.canRedo} title="Refazer (Ctrl+Y)" aria-label="Refazer">
            <Redo2 size={18} />
          </button>
          {!MODO_APARELHO && (
            <button className="btn primary sm" onClick={() => void salvar()} title="Salvar (Ctrl+S)">
              <Save size={16} /> Salvar
            </button>
          )}
          <Menu
            trigger={(abrir) => (
              <button className="btn sm" onClick={abrir}>
                Arquivo <ChevronDown size={15} />
              </button>
            )}
            itens={[
              { titulo: 'Planilha' },
              ...(MODO_APARELHO
                ? [
                    { label: 'Enviar cópia (.tena)…', icon: <Share size={16} />, onClick: () => pedirEnvio() },
                    { label: 'Importar planilha…', icon: <FolderOpen size={16} />, onClick: () => void abrirArquivo().catch((e) => toast(String(e?.message ?? e), 'erro')) },
                    { label: 'Trocar de planilha…', icon: <FilePlus2 size={16} />, onClick: novo },
                  ]
                : [
                    { label: 'Nova planilha…', icon: <FilePlus2 size={16} />, onClick: novo },
                    { label: 'Abrir…  (Ctrl+O)', icon: <FolderOpen size={16} />, onClick: async () => { if (await podeSair()) await abrirArquivo().catch((e) => toast(String(e?.message ?? e), 'erro')); } },
                    { label: 'Salvar  (Ctrl+S)', icon: <Save size={16} />, onClick: () => void salvar() },
                    { label: 'Salvar como…', icon: <FileDown size={16} />, onClick: () => void salvarComo() },
                  ]),
              { separador: true },
              { titulo: 'Exportar' },
              { label: 'Excel (.xlsx)…', icon: <FileSpreadsheet size={16} />, onClick: () => void exportarExcel(Number(ym.slice(0, 4))) },
              {
                label: 'CSV (todos os lançamentos)', icon: <Download size={16} />,
                onClick: () => void salvarExportacao(new Blob([montarCsv()], { type: 'text/csv;charset=utf-8' }), `${safeFileName(store.meta('nome'))}.csv`, 'Planilha CSV', 'text/csv', '.csv'),
              },
              { label: 'Imprimir extrato / PDF', icon: <Printer size={16} />, onClick: () => { setTela('extrato'); setTimeout(() => window.print(), 350); } },
              { label: 'Lembretes na agenda (.ics)…', icon: <BellRing size={16} />, onClick: () => void exportarAgenda() },
              ...(MODO_APARELHO
                ? []
                : [
                    { separador: true },
                    { label: 'Fazer cópia de segurança agora', icon: <ShieldCheck size={16} />, onClick: () => void fazerCopiaAgora() },
                    { separador: true },
                    { label: 'Fechar planilha', icon: <LogOut size={16} />, onClick: novo },
                  ]),
            ]}
          />
        </div>

        {store.file.isExample && (
          <div className="alerta info no-print" style={{ margin: '1rem 1.5rem 0' }}>
            <Sparkles size={18} />
            <span className="grow">Este é um <b>exemplo com dados fictícios</b>. Mexa à vontade: nada aqui é salvo.</span>
            <button className="btn primary sm" onClick={novo}>Criar minha planilha</button>
          </div>
        )}
        {!store.file.isExample && !store.file.handle && !MODO_APARELHO && (
          <div className="alerta no-print" style={{ margin: '1rem 1.5rem 0' }}>
            <Save size={18} />
            <span className="grow">Esta planilha ainda não foi salva num arquivo. Salve agora para não perder nada.</span>
            <button className="btn primary sm" onClick={() => void salvarComo()}>Salvar agora</button>
          </div>
        )}

        {tela === 'inicio' && <InicioScreen irMes={irMes} irExtrato={() => { setYm(currentYm()); setTela('extrato'); }} />}
        {tela === 'assistente' && <AssistenteScreen />}
        {tela === 'mes' && <MesScreen ym={ym} setYm={setYm} irExtrato={() => setTela('extrato')} />}
        {tela === 'extrato' && <ExtratoScreen ym={ym} setYm={setYm} />}
        {tela === 'cartoes' && <CartoesScreen />}
        {tela === 'financiamentos' && <FinanciamentosScreen />}
        {tela === 'metas' && <MetasScreen />}
        {tela === 'memorias' && <MemoriasScreen />}
        {tela === 'ano' && <AnoScreen ano={ano} setAno={setAno} irMes={(m) => irMes(m)} />}
        {tela === 'lancamentos' && <LancamentosScreen />}
        {tela === 'fixas' && <FixasScreen />}
        {tela === 'config' && <ConfigScreen />}
      </main>
      {ajuda && <Ajuda onClose={() => setAjuda(false)} />}
      {busca && <Busca onClose={() => setBusca(false)} />}
      {novoRapido && (
        <LancamentoDialog
          ym={(tela === 'mes' || tela === 'extrato') && !mesFechado(ym) ? ym : currentYm()}
          secaoId={secaoDeGastoPadrao()}
          onClose={() => setNovoRapido(false)}
        />
      )}
      {tutorial && <Tutorial inicial={tutorial} onClose={() => { setTutorial(null); setTela('inicio'); }} />}
    </div>
  );
}

store.avisarAnoFechado = () =>
  toast('Esse item é de um ano encerrado e não pode mais ser alterado. Dá para consultar tudo na aba Memórias.', 'erro');

export function App() {
  useStore();
  useEffect(() => {
    aplicarAparencia();
  });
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
      {MODO_APARELHO && <EnvioHost />}
      <DialogHost />
      <Toasts />
    </>
  );
}

