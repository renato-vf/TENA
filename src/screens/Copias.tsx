// Cópias de segurança: pasta de backup (Chrome/Edge) ou download, versões
// guardadas no navegador para restaurar, e o lembrete no Início.
import { useEffect, useState } from 'react';
import { DownloadCloud, FolderCheck, History, Share, ShieldAlert, ShieldCheck } from 'lucide-react';
import { store, useStore } from '../db/store';
import {
  baixarCopia, copiarParaPasta, diasSemCopia, escolherPasta, listarVersoes, pastaBackup, restaurarVersao, suportaPasta, ultimoBackup,
  type ResultadoBackup, type Versao,
} from '../db/backup';
import { confirmar, pedirEnvio, toast } from '../ui/servicos';
import { APARELHO, MODO_APARELHO, NESTE } from '../db/aparelho';
import { Grupo, Linha } from '../ui/kit';

function quando(ms: number): string {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()} às ${p(d.getHours())}:${p(d.getMinutes())}`;
}

function tamanho(bytes: number): string {
  return bytes > 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function avisarResultado(r: ResultadoBackup | 'cancelado') {
  if (r === 'ok') toast('Cópia de segurança feita.');
  else if (r === 'sem-permissao') toast('O navegador não deu permissão para gravar na pasta. Tente de novo.', 'erro');
  else if (r === 'erro') toast('Não foi possível gravar a cópia. Escolha a pasta de novo.', 'erro');
}

/** Faz uma cópia agora do jeito que este navegador permite. */
export async function fazerCopiaAgora() {
  if (MODO_APARELHO) {
    pedirEnvio();
    return;
  }
  if (!suportaPasta) {
    await baixarCopia();
    toast('Cópia baixada (pasta Downloads). Guarde-a num pendrive ou em outro lugar.');
    return;
  }
  const pasta = await pastaBackup();
  avisarResultado(pasta ? await copiarParaPasta(true) : await escolherPasta());
}

export function CopiasSeguranca() {
  useStore();
  const [pasta, setPasta] = useState<string | null>(null);
  const [ultimo, setUltimo] = useState<number | undefined>();
  const [versoes, setVersoes] = useState<Versao[]>([]);
  const versao = store.version;
  useEffect(() => {
    void pastaBackup().then((p) => setPasta(p?.name ?? null));
    void ultimoBackup().then(setUltimo);
    void listarVersoes().then(setVersoes);
  }, [versao]);

  const restaurar = async (v: Versao) => {
    const ok = await confirmar({
      titulo: `Voltar para a versão de ${quando(v.quando)}?`,
      mensagem: 'A planilha volta a ficar como estava nesse momento. O estado atual é guardado como uma versão antes, então dá para voltar atrás.',
      confirmar: 'Restaurar esta versão',
    });
    if (!ok) return;
    if (await restaurarVersao(v)) toast(MODO_APARELHO ? 'Versão restaurada.' : 'Versão restaurada. Confira e salve.');
  };

  return (
    <>
      <Grupo
        titulo="Cópias de segurança"
        icone={<ShieldCheck size={17} />}
        descricao={
          MODO_APARELHO
            ? `Celular quebra e é roubado, e apagar o ícone do Trifena apaga a planilha junto. Guarde cópias fora do ${APARELHO}: no Google Drive, no WhatsApp ou no computador.`
            : 'Pendrive estraga e computador quebra. Guarde cópias da planilha num lugar diferente do arquivo principal: outra pasta, outro pendrive, um HD externo.'
        }
      >
        {MODO_APARELHO ? (
          <Linha
            rotulo="Enviar uma cópia"
            dica={`A cópia vai pelo menu de compartilhar, com a data no nome. ${ultimo ? `Última cópia enviada: ${quando(ultimo)}.` : 'Nenhuma cópia enviada ainda.'}`}
          >
            <button className="btn primary sm" onClick={() => pedirEnvio()}><Share size={15} />Enviar cópia agora</button>
          </Linha>
        ) : suportaPasta ? (
          <Linha
            rotulo={pasta ? <span className="row" style={{ gap: '0.375rem' }}><FolderCheck size={16} className="pos" aria-hidden /> Pasta de cópias: <b>{pasta}</b></span> : 'Cópia diária numa pasta'}
            dica={`${pasta ? '' : 'Escolha uma pasta e o Trifena grava ali uma cópia por dia, com a data no nome, guardando as 30 mais recentes. '}${ultimo ? `Última cópia: ${quando(ultimo)}.` : 'Nenhuma cópia feita ainda.'}`}
          >
            <button className="btn primary sm" onClick={() => void fazerCopiaAgora()}>{pasta ? 'Fazer cópia agora' : 'Escolher pasta e fazer cópia'}</button>
            {pasta && <button className="btn sm" onClick={async () => avisarResultado(await escolherPasta())}>Trocar pasta</button>}
          </Linha>
        ) : (
          <Linha
            rotulo="Baixar uma cópia"
            dica={`Este navegador não grava em pastas. Baixe uma cópia de vez em quando e guarde num lugar seguro. ${ultimo ? `Última cópia: ${quando(ultimo)}.` : 'Nenhuma cópia feita ainda.'}`}
          >
            <button className="btn primary sm" onClick={() => void fazerCopiaAgora()}><DownloadCloud size={15} />Baixar cópia agora</button>
          </Linha>
        )}
      </Grupo>
      <Grupo
        titulo={`Versões guardadas ${MODO_APARELHO ? NESTE : 'neste computador'}`}
        icone={<History size={17} />}
        descricao={`O Trifena guarda sozinho, dentro ${MODO_APARELHO ? 'do app' : 'do navegador'}, a planilha como estava ao abrir e a cada 4 horas de uso (as 20 últimas). Servem para desfazer um engano grande.`}
      >
        {versoes.length ? (
          versoes.map((v) => (
            <Linha key={v.quando} rotulo={quando(v.quando)} dica={`${v.motivo} · ${tamanho(v.tamanho)}`} className="versao">
              <button className="btn sm" onClick={() => void restaurar(v)}>Restaurar</button>
            </Linha>
          ))
        ) : (
          <Linha rotulo="Nenhuma versão ainda" dica="Elas aparecem aqui depois que você abre e usa a planilha." />
        )}
      </Grupo>
    </>
  );
}

/** Lembrete no Início quando faz tempo que não há cópia de segurança. */
export function LembreteCopia() {
  useStore();
  const [dias, setDias] = useState<number | null>(null);
  const [fechado, setFechado] = useState(false);
  const versao = store.version;
  useEffect(() => {
    void diasSemCopia().then(setDias);
  }, [versao]);
  if (fechado || dias === null || dias < 7) return null;
  return (
    <div className="alerta">
      <ShieldAlert size={18} />
      {MODO_APARELHO ? (
        <span className="grow">
          {dias >= 3650 ? `Esta planilha ainda não tem cópia fora do ${APARELHO}.` : `Faz ${dias} dias que nenhuma cópia sai do ${APARELHO}.`} Se ele quebrar
          ou o ícone do Trifena for apagado, a planilha vai junto.
        </span>
      ) : (
        <span className="grow">
          {dias >= 3650 ? 'Esta planilha ainda não tem cópia de segurança.' : `Faz ${dias} dias que esta planilha não tem uma cópia de segurança.`}{' '}
          {suportaPasta ? 'Escolha uma pasta (outro pendrive ou HD) e o Trifena passa a fazer uma cópia por dia.' : 'Baixe uma cópia e guarde num lugar diferente do arquivo principal.'}
        </span>
      )}
      <button className="btn sm" onClick={() => setFechado(true)}>Depois</button>
      <button className="btn primary sm" onClick={() => void fazerCopiaAgora()}>{MODO_APARELHO ? 'Enviar cópia' : suportaPasta ? 'Fazer cópia' : 'Baixar cópia'}</button>
    </div>
  );
}
