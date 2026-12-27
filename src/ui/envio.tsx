// Janela "Enviar uma cópia" do celular: a planilha sai do aparelho pelo menu de compartilhar
// do sistema (Google Drive, WhatsApp, Salvar em Arquivos). O arquivo é montado assim que a
// janela abre, para o toque em "Compartilhar" abrir o menu na hora.
import { useEffect, useState, useSyncExternalStore } from 'react';
import { Download, Lock, Share } from 'lucide-react';
import { Modal } from './kit';
import { IconeTrifena } from './marca';
import { envioPedido, fecharEnvio, ouvirEnvio, toast } from './servicos';
import { baixar, copiaParaEnviar } from '../db/file';
import { isEncrypted } from '../db/crypto';
import { registrarCopiaFeita, ultimoBackup } from '../db/backup';
import { APARELHO } from '../db/aparelho';
import { ondeArquivo } from './celular';
import { fmtTime } from '../lib/format';

export function EnvioHost() {
  const aberto = useSyncExternalStore(ouvirEnvio, envioPedido);
  return aberto ? <EnviarCopia onClose={fecharEnvio} /> : null;
}

interface Pronta {
  arquivo: File;
  base: string;
  protegida: boolean;
}

function tamanho(bytes: number): string {
  return bytes > 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function quando(ms: number): string {
  const d = new Date(ms);
  const hoje = new Date();
  const ontem = new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate() - 1);
  if (d.toDateString() === hoje.toDateString()) return `hoje às ${fmtTime(d)}`;
  if (d.toDateString() === ontem.toDateString()) return `ontem às ${fmtTime(d)}`;
  const dias = Math.floor((hoje.getTime() - ms) / 86400000);
  const p = (n: number) => String(n).padStart(2, '0');
  return `em ${p(d.getDate())}/${p(d.getMonth() + 1)} (há ${dias} dias)`;
}

function EnviarCopia({ onClose }: { onClose: () => void }) {
  const [pronta, setPronta] = useState<Pronta | 'nada' | 'erro' | null>(null);
  const [ultima, setUltima] = useState<number | undefined>();

  useEffect(() => {
    let vivo = true;
    copiaParaEnviar()
      .then((c) => {
        if (!vivo) return;
        if (!c) setPronta('nada');
        else setPronta({ arquivo: new File([c.bytes as BlobPart], c.nome, { type: 'application/octet-stream' }), base: c.base, protegida: isEncrypted(c.bytes) });
      })
      .catch(() => vivo && setPronta('erro'));
    void ultimoBackup().then((u) => vivo && setUltima(u));
    return () => {
      vivo = false;
    };
  }, []);

  const p = pronta && typeof pronta === 'object' ? pronta : null;
  const compartilha = !!p && !!navigator.canShare?.({ files: [p.arquivo] });

  const feito = async (texto: string) => {
    if (!p) return;
    await registrarCopiaFeita(p.base);
    toast(texto);
    onClose();
  };

  // Sem nenhum "await" antes do share: o sistema só abre o menu logo depois de um toque.
  const compartilhar = () => {
    if (!p) return;
    navigator.share({ files: [p.arquivo] }).then(
      () => void feito('Cópia enviada.'),
      (e: unknown) => {
        if (e instanceof DOMException && e.name === 'AbortError') return;
        toast('O menu de compartilhar não abriu. Toque em Compartilhar de novo.', 'erro');
      },
    );
  };

  const salvarArquivo = () => {
    if (!p) return;
    baixar(p.arquivo, p.arquivo.name);
    void feito(`${p.arquivo.name} salvo em Downloads.`);
  };

  return (
    <Modal
      titulo="Enviar uma cópia"
      onClose={onClose}
      rodape={
        <>
          <button className="btn" onClick={onClose}>{p ? 'Cancelar' : 'Fechar'}</button>
          {p && compartilha && (
            <button className="btn primary" onClick={compartilhar}><Share size={16} /> Compartilhar…</button>
          )}
          {p && !compartilha && (
            <button className="btn primary" onClick={salvarArquivo}><Download size={16} /> Baixar o arquivo</button>
          )}
          {pronta === null && <button className="btn primary" disabled>Preparando…</button>}
        </>
      }
    >
      {pronta === 'nada' && <p>Ainda não há planilha guardada neste {APARELHO}.</p>}
      {pronta === 'erro' && <p>Não foi possível montar a cópia agora. Feche esta janela e tente de novo.</p>}
      {pronta !== 'nada' && pronta !== 'erro' && (
        <div className="envio">
          <p>
            {compartilha || !p
              ? <>No menu de compartilhar, escolha para onde ela vai: Google Drive, WhatsApp ou Salvar em Arquivos. No computador, é só abrir o arquivo com o Trifena.</>
              : <>Este navegador não abre o menu de compartilhar. O arquivo vai para a pasta Downloads.</>}
          </p>
          <div className="envio-arquivo">
            <IconeTrifena size={40} />
            <div className="grow">
              <b className="ellipsis">{p ? p.arquivo.name : 'Preparando a cópia…'}</b>
              <span className="small muted">
                {p ? tamanho(p.arquivo.size) : '\u00a0'}
                {p?.protegida && <> · <Lock size={12} aria-hidden /> protegida com a sua senha</>}
              </span>
            </div>
          </div>
          <p className="small muted">
            {ultima ? `Última cópia enviada ${quando(ultima)}.` : 'Nenhuma cópia enviada ainda.'} É uma cópia: o que mudar nela fora daqui não volta
            sozinho para o {APARELHO}. Para trazer de volta, use {ondeArquivo()} › Importar{ondeArquivo() === 'Menu' ? '' : ' planilha'}.
          </p>
        </div>
      )}
    </Modal>
  );
}
