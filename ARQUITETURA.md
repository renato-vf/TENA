# Como o Tena funciona por dentro

## Um app num arquivo só

O Tena é um app React + TypeScript montado pelo Vite com o `vite-plugin-singlefile`: JavaScript, CSS, as
fontes (Bricolage Grotesque e Instrument Sans) e o SQLite compilado para WebAssembly (`sql.js`) vão todos
para dentro de um único `index.html`. Por isso ele abre direto do disco ou do pendrive, sem servidor.

Cada planilha é um banco SQLite. No computador, ela vive num arquivo `.tena` que o Tena lê e grava pela
File System Access API do Chrome e do Edge (nos outros navegadores, salvar baixa uma cópia). No iPhone, ela
fica guardada dentro do app (veja [No iPhone](#no-iphone)). Valores de dinheiro são guardados em
**centavos** (inteiros), para as somas serem exatas.

## Onde está cada coisa

| Arquivo | O que tem |
| --- | --- |
| `src/db/schema.ts` | Tabelas do SQLite, migrações (1 → 2 → 3), travas de ano encerrado e os modelos para criar uma planilha do zero |
| `src/db/store.ts` | Banco aberto na memória, desfazer/refazer, aviso de mudanças para as telas |
| `src/db/ops.ts` | Lançamentos, contas fixas, parcelas, seções, categorias, contas |
| `src/db/cartoes.ts` | Cartões, compras, itens de fatura e faturas automáticas |
| `src/db/financiamentos.ts` | Financiamentos, taxa implícita, saldo devedor, antecipação |
| `src/db/metas.ts` | Metas, reserva de emergência, custo de vida médio |
| `src/db/anos.ts` | Encerrar e reabrir anos, encerramento automático, anotações |
| `src/db/relatorio.ts` | Relatório do ano ou semestre: números, destaques, recomendações e plano |
| `src/db/analise.ts` | "Posso comprar?" (simulação numa transação desfeita) e saúde financeira |
| `src/db/calc.ts` | Saldo dia a dia, situação do mês, projeção, "quanto posso gastar", extrato |
| `src/db/assistente.ts` | Tena AI: entende a frase, decide o que fazer, executa e desfaz |
| `src/db/file.ts` | Novo, abrir, salvar, salvar como, salvamento automático, recentes, recuperação; no iPhone, guardar, importar e enviar |
| `src/db/backup.ts` | Versões guardadas no navegador ou no app, cópias diárias numa pasta, restaurar |
| `src/db/aparelho.ts` | iPhone: quando o modo "guardada no aparelho" liga, onde fica a planilha, nomes das cópias |
| `src/db/crypto.ts` | Senha: AES-GCM 256 com chave derivada por PBKDF2 (310 mil iterações) |
| `src/db/exemplo.ts` | O exemplo com dados fictícios |
| `src/lib/codigos.ts` | Leitura de boleto, conta de consumo e Pix copia e cola |
| `src/lib/ics.ts` | Arquivo de agenda com os vencimentos |
| `src/xlsx/` | Gerador de .xlsx (sem dependências) e a exportação formatada com fórmulas |
| `src/ui/horizonte.tsx` | O painel do Início: valor grande e a paisagem do saldo dia a dia |
| `src/ui/cores.ts` | A cor de destaque vira uma paleta inteira, conferida por contraste nos dois temas |
| `src/ui/pop.tsx` | Balões de detalhe e o ⓘ |
| `src/ui/teclado.ts` | Telas de toque: teclado do celular, área visível, Enter leva ao próximo campo |
| `src/ui/envio.tsx` | iPhone: janela "Enviar uma cópia" (menu de compartilhar) |
| `src/ui/instalavel.ts` | iPhone: service worker, aviso de versão nova, margens do entalhe |
| `src/screens/` | Telas (o tutorial fica em `Tutorial.tsx`, o Tena AI em `Assistente.tsx`) |
| `src/fonts.css`, `src/styles.css` | Fontes embutidas e todo o visual (cores, tipografia, animações) |
| `iphone/`, `scripts/iphone.mjs` | Manifest, service worker e ícones; o script monta o site em `dist-iphone/` ou `docs/` |

## Regra do saldo (`calc.ts`)

Para qualquer dia D: saldo = saldos iniciais das contas + tudo o que foi pago ou recebido até D + (se D é
hoje ou depois) tudo o que está em aberto com vencimento até D. Contas atrasadas entram na previsão como se
fossem pagas hoje. "Livre para gastar" = menor saldo previsto entre hoje e o fim do mês, menos a margem de
segurança, sem contar poupança e investimentos.

As somas por dia saem de séries acumuladas, feitas uma vez a cada mudança nos dados e guardadas em memória
até a próxima (`store.revisao` sobe a cada gravação, desfazer/refazer, erro no meio de uma alteração e
planilha aberta). Com 6 mil lançamentos, Início, Mês e Extrato abrem em cerca de 0,1 s.

## Cartões

Cada compra guarda o mês da fatura da 1ª parcela (calculado pelo dia de fechamento). As parcelas viram
linhas em `itens_fatura`; a soma de cada mês vira um lançamento com `cartao_id`, que o app mantém
atualizado. Faturas que venceram antes de hoje e só apareceram depois (uma compra antiga lançada agora) já
entram como pagas. Nos gráficos por categoria, a fatura é aberta nas compras.

## Anos encerrados

`meta.ano_fechado` guarda o último ano encerrado. Gatilhos do SQLite (`schema.ts`, versão 3) recusam criar,
apagar ou mudar lançamentos, saldos iniciais, compras de cartão e anotações até 31/12 desse ano (erro
`ANO_FECHADO`, que a tela transforma num aviso). A única exceção é pagar depois uma conta que ficou em aberto,
com data de pagamento posterior ao ano. As rotinas que geram contas fixas, faturas, parcelas e metas pulam os
meses encerrados, então mudar uma conta fixa hoje não mexe no passado.

## Arquivos antigos

`SCHEMA_VERSION` fica na tabela `meta`. Ao abrir, `migrate()` atualiza arquivos de versões anteriores
(inclusive os `.compasso`, do nome antigo do app) e recusa os de uma versão mais nova, pedindo para atualizar
o Tena. O formato é o 3 desde a versão 2.2.

## Tena AI

Nada de modelo de linguagem nem internet: `assistente.ts` lê a frase com regras de português (valores, datas,
parcelas, cartão ou conta, crédito ou débito, verbos de pagar e receber) e completa com o que a planilha já
sabe: nomes de contas e cartões e o histórico, de onde sai a categoria de cada gasto. Quando falta algo ou há
dúvida (o mesmo nome num cartão e numa conta, duas contas parecidas), pergunta. Cada ação tem Desfazer e
Editar.

## No iPhone

O site em `docs/` é o mesmo `index.html` com o manifest, os ícones, o service worker e a marca
`<meta name="tena-app">`. Com essa marca, num navegador que não grava em arquivos escolhidos (o Safari do
iPhone), liga o **modo aparelho** (`src/db/aparelho.ts`):

- A planilha fica no IndexedDB do app, exatamente como iria para um `.tena` (criptografada, se houver senha).
- Cada mudança é guardada 0,4 s depois, numa fila (uma gravação nunca passa por cima de outra), e de novo na
  hora em que o app sai da tela, porque o iOS pode fechá-lo a qualquer momento.
- Ao abrir o app, a planilha guardada abre sozinha.
- **Enviar cópia** monta o arquivo assim que a janela abre, para o toque em Compartilhar chamar
  `navigator.share` na hora (o iOS só abre o menu logo depois de um toque). O nome leva a data.
- **Importar** (e criar outra planilha) pergunta antes e guarda a planilha substituída como "anterior", que dá
  para restaurar em Configurações › Senha e arquivo.
- O Excel e o CSV também saem pelo menu de compartilhar.

O service worker (`iphone/sw.js`) guarda o app para abrir sem internet. A versão dele leva um resumo do
`index.html`, então cada build novo vira uma versão nova: o iPhone baixa em segundo plano e o Tena avisa.

No Chrome do computador, o mesmo site continua no modo arquivo, igual ao `Tena.html`.
