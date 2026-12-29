// Mostra na tela os diálogos e avisos pedidos por qualquer parte do app.
import { useState, useSyncExternalStore } from 'react';
import { AlertTriangle, Lock } from 'lucide-react';
import { Modal } from './kit';
import { comValores } from './privado';
import { avisosAtuais, dialogoAtual, dispensarAviso, fecharDialogo, ouvirAvisos, ouvirDialogos, type PedidoDialogo } from './servicos';

export function DialogHost() {
  const atual = useSyncExternalStore(ouvirDialogos, dialogoAtual);
  if (!atual) return null;
  return <Dialogo key={atual.id} d={atual} />;
}

function Dialogo({ d }: { d: PedidoDialogo }) {
  const [senha, setSenha] = useState('');
  const [senha2, setSenha2] = useState('');
  const [erroLocal, setErroLocal] = useState<string | undefined>(undefined);

  const fechar = (valor: unknown) => {
    fecharDialogo(d.id);
    (d.resolve as (v: unknown) => void)(valor);
  };

  if (d.tipo === 'confirmar') {
    return (
      <Modal
        titulo={d.titulo}
        onClose={() => fechar(false)}
        rodape={
          <>
            <button className="btn" onClick={() => fechar(false)}>{d.cancelar}</button>
            <button className={`btn ${d.perigo ? 'danger' : 'primary'}`} onClick={() => fechar(true)}>{d.confirmar}</button>
          </>
        }
      >
        <p style={{ whiteSpace: 'pre-line' }}>{comValores(d.mensagem)}</p>
      </Modal>
    );
  }
  if (d.tipo === 'alerta') {
    return (
      <Modal titulo={d.titulo} onClose={() => fechar(undefined)} rodape={<button className="btn primary" onClick={() => fechar(undefined)}>Entendi</button>}>
        <p style={{ whiteSpace: 'pre-line' }}>{comValores(d.mensagem)}</p>
      </Modal>
    );
  }
  if (d.tipo === 'escolha') {
    return (
      <Modal titulo={d.titulo} onClose={() => fechar(null)} rodape={<button className="btn" onClick={() => fechar(null)}>Cancelar</button>}>
        {d.mensagem && <p className="muted">{comValores(d.mensagem)}</p>}
        <div className="col">
          {d.opcoes.map((o, i) => (
            <button key={i} className={`escolha ${o.perigo ? 'perigo' : ''}`} onClick={() => fechar(o.valor)}>
              <span className={`bold ${o.perigo ? 'neg' : ''}`}>{comValores(o.rotulo)}</span>
              {o.descricao && <span className="small muted">{comValores(o.descricao)}</span>}
            </button>
          ))}
        </div>
      </Modal>
    );
  }
  // senha
  const confirmar = () => {
    if (!senha) {
      setErroLocal('Digite a senha.');
      return;
    }
    if (d.repetir && senha.length < 4) {
      setErroLocal('Use pelo menos 4 caracteres.');
      return;
    }
    if (d.repetir && senha !== senha2) {
      setErroLocal('As duas senhas não são iguais.');
      return;
    }
    fechar(senha);
  };
  const erro = erroLocal ?? d.erro;
  return (
    <Modal
      titulo={<span className="row"><Lock size={18} />{d.titulo}</span>}
      onClose={() => fechar(null)}
      semRascunho
      fecharNoFundo={false}
      rodape={
        <>
          <button className="btn" onClick={() => fechar(null)}>Cancelar</button>
          <button className="btn primary" onClick={confirmar}>{d.repetir ? 'Definir senha' : 'Abrir'}</button>
        </>
      }
    >
      {d.mensagem && <p className="muted">{d.mensagem}</p>}
      <input
        className={`input ${erro ? 'erro' : ''}`}
        type="password"
        autoFocus
        aria-label="Senha"
        placeholder="Senha"
        value={senha}
        onChange={(e) => {
          setSenha(e.target.value);
          setErroLocal(undefined);
        }}
        enterKeyHint={d.repetir ? 'next' : 'go'}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !d.repetir) {
            e.preventDefault();
            confirmar();
          }
        }}
      />
      {d.repetir && (
        <input
          className="input"
          type="password"
          aria-label="Repita a senha"
          placeholder="Repita a senha"
          value={senha2}
          onChange={(e) => {
            setSenha2(e.target.value);
            setErroLocal(undefined);
          }}
          enterKeyHint="go"
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              confirmar();
            }
          }}
        />
      )}
      {erro && (
        <div className="alerta erro small">
          <AlertTriangle size={16} />
          <span>{erro}</span>
        </div>
      )}
    </Modal>
  );
}

export function Toasts() {
  const lista = useSyncExternalStore(ouvirAvisos, avisosAtuais);
  return (
    <div className="toasts" aria-live="polite">
      {lista.map((a) => (
        // Um toque dispensa o aviso; o botão também (senão "Desfazer" ficaria ali para desfazer mais uma vez).
        <div key={a.id} className={`toast ${a.tipo === 'erro' ? 'erro' : ''}`} onClick={() => dispensarAviso(a.id)}>
          <span>{comValores(a.texto)}</span>
          {a.acao && <button onClick={a.acao.fn}>{a.acao.rotulo}</button>}
        </div>
      ))}
    </div>
  );
}
