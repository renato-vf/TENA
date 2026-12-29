# Como o Trifena funciona por dentro

## Um app num arquivo só

O Trifena é um app React + TypeScript montado pelo Vite com o `vite-plugin-singlefile`: JavaScript, CSS, as
fontes (Bricolage Grotesque e Instrument Sans) e o SQLite compilado para WebAssembly (`sql.js`) vão todos
para dentro de um único `index.html`. Por isso ele abre direto do disco ou do pendrive, sem servidor.

Cada planilha é um banco SQLite. No computador, ela vive num arquivo `.tena` que o Trifena lê e grava pela
File System Access API do Chrome e do Edge (nos outros navegadores, salvar baixa uma cópia). No iPhone, ela
fica guardada dentro do app (veja [No iPhone](#no-iphone)). Valores de dinheiro são guardados em
**centavos** (inteiros), para as somas serem exatas.

## O nome

O app já se chamou Compasso (1.x) e Tena (até a 5.4). Por dentro, `tena` continua onde mudar quebraria algo de quem já
usa: a extensão dos arquivos, o banco do navegador (IndexedDB), as preferências (localStorage) e a marca `tena-app` do
site do iPhone. "Tena AI" é o nome do assistente.

## Onde está cada coisa

| Arquivo | O que tem |
| --- | --- |
| `src/db/schema.ts` | Tabelas do SQLite, migrações (1 → 2 → 3), travas de ano encerrado e os modelos para criar uma planilha do zero |
| `src/db/store.ts` | Banco aberto na memória, consultas guardadas até a próxima mudança, desfazer/refazer, aviso para as telas |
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
| `src/db/aparelho.ts` | iPhone: quando o modo "guardada no aparelho" liga, onde fica a planilha, nomes das cópias, por onde o app abre |
| `src/db/crypto.ts` | Senha: AES-GCM 256 com chave derivada por PBKDF2 (310 mil iterações) |
| `src/db/exemplo.ts` | O exemplo com dados fictícios |
| `src/lib/codigos.ts` | Leitura de boleto, conta de consumo e Pix copia e cola |
| `src/lib/ics.ts` | Arquivo de agenda com os vencimentos |
| `src/xlsx/` | Gerador de .xlsx (sem dependências) e a exportação formatada com fórmulas |
| `src/ui/horizonte.tsx` | O painel do Início: valor grande, a paisagem do saldo dia a dia e a aba dela no celular |
| `src/ui/charts.tsx` | Os outros gráficos, em SVG |
| `src/ui/sonda.ts` | Ver um ponto do gráfico: mouse, toque ou dedo de lado, sem acender quando a página rola |
| `src/ui/privado.tsx` | O olho: esconde os valores e marca cada um deles nas frases e nos gráficos |
| `src/ui/cores.ts` | A cor de destaque vira uma paleta inteira, conferida por contraste nos dois temas |
| `src/ui/pop.tsx` | Balões de detalhe e o ⓘ |
| `src/ui/teclado.ts` | Telas de toque: teclado do celular, área visível, Enter leva ao próximo campo |
| `src/ui/celular.ts` | Quando a tela é de celular (600 px ou menos) e o que muda no texto e no toque |
| `src/ui/painel.tsx` | Celular: o botão Menu, o "+" e o pop-up com todas as telas e ações |
| `src/ui/voltar.ts` | A pilha de lugares para onde dá para voltar e o que cada tela lembra |
| `src/ui/gestos.ts` | Voltar arrastando da borda esquerda e puxar janelas para baixo |
| `src/ui/aparencia.ts` | Tema, tamanho da letra e cor de destaque na página inteira |
| `src/ui/desfazer.ts` | O aviso com "Desfazer", preso à mudança de que ele fala |
| `src/ui/pdf.ts`, `src/pdf/` | PDF no celular: quando montar e enviar; o arquivo, a folha e os dois documentos |
| `src/ui/envio.tsx` | iPhone: janela "Enviar uma cópia" (menu de compartilhar) |
| `src/ui/instalavel.ts` | iPhone: service worker, aviso de versão nova, margens do entalhe |
| `src/screens/` | Telas (o tutorial fica em `Tutorial.tsx`, o Tena AI em `Assistente.tsx`) |
| `src/fonts.css`, `src/styles.css`, `src/celular.css` | Fontes embutidas, todo o visual (cores, tipografia, animações) e o que só vale na tela de celular |
| `iphone/`, `scripts/iphone.mjs` | Manifest, service worker e ícones; o script monta o site em `dist-iphone/` ou `docs/` |
| `scripts/fontes-pdf.py` | Recorta as fontes para os PDFs (só precisa rodar de novo se as fontes mudarem) |

## Regra do saldo (`calc.ts`)

Para qualquer dia D: saldo = saldos iniciais das contas + tudo o que foi pago ou recebido até D + (se D é
hoje ou depois) tudo o que está em aberto com vencimento até D. Contas atrasadas entram na previsão como se
fossem pagas hoje. "Livre para gastar" = menor saldo previsto entre hoje e o fim do mês, menos a margem de
segurança, sem contar poupança e investimentos.

As somas por dia saem de séries acumuladas, feitas uma vez a cada mudança nos dados e guardadas em memória
até a próxima (`store.revisao` sobe a cada gravação, desfazer/refazer, erro no meio de uma alteração e
planilha aberta). Com 6 mil lançamentos, Início, Mês e Extrato abrem em cerca de 0,1 s.

O mesmo vale para toda consulta: `store.all` guarda o resultado por texto e parâmetros até `revisao` subir, porque
uma tela repete muitas delas e se redesenha várias vezes sem nada ter mudado. Por isso os resultados são somente
leitura (o tipo é `readonly`): quem precisar alterar, copia antes. Escrever no banco por fora de `store.run` exige subir
`revisao` à mão, como fazem as rotinas que desfazem uma transação.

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
o Trifena. O formato é o 3 desde a versão 2.2.

## Tena AI

Nada de modelo de linguagem nem internet: `assistente.ts` lê a frase com regras de português (valores, datas,
parcelas, cartão ou conta, crédito ou débito, verbos de pagar e receber) e completa com o que a planilha já
sabe: nomes de contas e cartões e o histórico, de onde sai a categoria de cada gasto. Quando falta algo ou há
dúvida (o mesmo nome num cartão e numa conta, duas contas parecidas), pergunta. Cada ação tem Desfazer e
Editar.

## No celular

Até 600 px de largura, o menu do lado dá lugar a dois botões que flutuam embaixo: **Menu** e **+**. Tudo o que
só existe nesse tamanho está em `celular.css`; do tablet para cima, nada disso vale.

**Voltar.** `voltar.ts` guarda uma pilha só com tudo de onde dá para sair: telas visitadas, telas dentro de telas
(um relatório, uma parte das Configurações), janelas e passos de uma janela. O gesto da borda, o botão "‹" e a seta
das janelas tiram sempre o que está por cima. O Trifena não usa o histórico do navegador: sem entradas nele, o gesto do
próprio iPhone não começa, e os dois nunca disputam o mesmo dedo.

Ao sair de uma tela, a pilha guarda uma foto dela (uma cópia do que estava à vista), a altura da página e o que ela
lembra (`useDaTela`: mês, filtro, busca, aba). Durante o gesto, a tela atual anda com o dedo sobre essa foto. Ao
soltar depois de um terço da largura, ou com um movimento rápido, a tela de verdade entra no lugar da foto no mesmo
quadro. Uma janela com algo escrito volta para o lugar e pergunta antes de sair.

**Gráficos.** Todos usam `touch-action: pan-y`: subir e descer é sempre da página. `sonda.ts` só acende um ponto com um
toque curto ou com o dedo andando para os lados; se o navegador assumiu o dedo para rolar, nada acende.

Nenhum movimento do dedo é segurado antes de 8 px: no iPhone, chamar `preventDefault` num `touchmove` cancela o
clique, e o dedo sempre escorrega um pouco num toque comum.

**Teclado.** No iPhone, o teclado cobre a página sem encolhê-la. `teclado.ts` acompanha a área visível
(`visualViewport`) e a publica em variáveis CSS; as janelas cabem exatamente acima do teclado, e os botões de baixo
saem de cena enquanto se digita.

**PDF.** Num app da tela de início, a impressão da página não é garantida. Em aparelhos de toque, `src/pdf/` monta o
arquivo: `escritor.ts` escreve o formato (texto com as fontes embutidas, caixas, desenhos), `folha.ts` cuida das
páginas, tabelas, barras e gráficos, e `documentos.ts` tem o extrato e o relatório. O arquivo sai pelo menu de
compartilhar. No computador, o PDF continua sendo o da impressão do navegador.

## Esconder valores

O olho põe `data-privado` na página, e o CSS borra tudo o que está marcado como valor: `.num`, `.vlr` (um valor dentro
de uma frase: `<Vlr>` ou `comValores`) e `text.v` nos gráficos. O raio acompanha o tamanho da letra, porque um raio fixo
deixa ler os números grandes. Nos gráficos, o borrão é um filtro do próprio SVG: o Safari ignora o `blur()` do CSS em
textos dentro de um SVG. Datas e quantidades usam `.num.dia` e continuam legíveis. `testes/privado.py` percorre o app
inteiro e falha se um valor novo aparecer sem marca.

## No iPhone

O site em `docs/` é o mesmo `index.html` com o manifest, os ícones, o service worker e a marca
`<meta name="tena-app">`. Com essa marca, num navegador que não grava em arquivos escolhidos (o Safari do
iPhone), liga o **modo aparelho** (`src/db/aparelho.ts`):

- A planilha fica no IndexedDB do app, exatamente como iria para um `.tena` (criptografada, se houver senha).
- Cada mudança é guardada 0,4 s depois, numa fila (uma gravação nunca passa por cima de outra), e de novo na
  hora em que o app sai da tela, porque o iOS pode fechá-lo a qualquer momento.
- O app abre pela tela inicial, com a planilha guardada pronta para abrir. A escolha de entrar direto nela
  (`tena:abertura`) fica no aparelho, e não na planilha, porque é lida antes de qualquer uma abrir. O iOS às vezes mantém
  o app vivo por horas e às vezes o recarrega: depois de 15 minutos fora da tela, os dois casos dão na tela inicial, a
  menos que haja uma janela aberta. Ao recarregar para trocar de versão, a planilha volta sozinha, na mesma tela.
- **Enviar cópia** monta o arquivo assim que a janela abre, para o toque em Compartilhar chamar
  `navigator.share` na hora (o iOS só abre o menu logo depois de um toque). O nome leva a data.
- **Importar** (e criar outra planilha) pergunta antes e guarda a planilha substituída como "anterior", que dá
  para restaurar em Configurações › Senha e arquivo.
- O Excel, o CSV e os PDFs também saem pelo menu de compartilhar.

O service worker (`iphone/sw.js`) guarda o app para abrir sem internet. A versão dele leva um resumo do
`index.html`, então cada build novo vira uma versão nova: o iPhone baixa em segundo plano e o Trifena avisa.

No Chrome do computador, o mesmo site continua no modo arquivo, igual ao `Trifena.html`.
