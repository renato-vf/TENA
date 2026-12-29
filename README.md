# Trifena

Planilha financeira pessoal que roda inteira no navegador: no computador, como um arquivo que você
abre e salva, e no iPhone, como um app na tela de início. Sem conta, sem servidor e sem internet.
Os dados não saem do seu aparelho.

O nome é uma homenagem à Trifena, e o assistente, Tena AI, leva o apelido dela. Até a versão 5.4, o app se
chamava Tena: por isso as planilhas são arquivos `.tena`.

<p>
  <img src="imagens/computador.jpg" alt="O Trifena no computador: menu à esquerda e o painel do Início com o saldo atual e o livre para gastar" width="62%">
  <img src="imagens/iphone-boas-vindas.jpg" alt="A tela de boas-vindas do Trifena no iPhone" width="17%">
  <img src="imagens/iphone.jpg" alt="A tela Início no iPhone, com o saldo atual em destaque e o livre para gastar logo abaixo" width="17%">
</p>
<p>
  <img src="imagens/iphone-menu.jpg" alt="O botão Menu aberto no iPhone, com todas as telas e as ações da planilha" width="24%">
  <img src="imagens/iphone-mes.jpg" alt="A tela do Mês no iPhone, com as contas e os recebimentos" width="24%">
  <img src="imagens/iphone-tena-ai.jpg" alt="O Tena AI no iPhone lançando um gasto escrito em português" width="24%">
  <img src="imagens/iphone-voltar.jpg" alt="Voltando de Cartões para o Mês com o dedo arrastando da borda esquerda" width="24%">
</p>

<sub>Imagens com os dados fictícios do exemplo que vem no app.</sub>

## Usar

### No iPhone

1. Abra **https://renato-vf.github.io/TENA/** no Safari (o endereço ainda tem o nome antigo).
2. Toque em Compartilhar (se não aparecer, toque antes em •••) e em **Adicionar à Tela de Início**.
3. Abra o Trifena pelo ícone novo e crie a planilha, ou importe uma do computador.

A planilha fica guardada dentro do app, no próprio iPhone, e é salva sozinha a cada mudança. O app abre pela tela
inicial, com ela pronta para abrir; em **Configurações › Geral** dá para entrar direto na última planilha.
O botão **Menu** abre todas as telas, e arrastar da borda esquerda para o meio volta, como nos outros apps.
**Enviar cópia** manda o arquivo `.tena` pelo menu de compartilhar (Google Drive, WhatsApp, Arquivos) e
**Importar** traz uma planilha de volta. Apagar o ícone apaga a planilha junto, por isso o Trifena lembra de
enviar uma cópia quando passa uma semana sem nenhuma. Passo a passo completo:
[`pacotes/iphone/COMO INSTALAR NO IPHONE.txt`](pacotes/iphone/COMO%20INSTALAR%20NO%20IPHONE.txt).

### No computador

Use o `Trifena.html` (gerado por `npm run build`, veja abaixo) ou abra o mesmo endereço do iPhone no Chrome ou
no Edge. Cada planilha é um arquivo `.tena` que você salva onde quiser: no computador, num pendrive ou numa
pasta do Google Drive. No Chrome e no Edge, o Trifena salva sozinho no mesmo arquivo e avisa se ele mudou em
outro computador. O pacote para o Windows (LEIA-ME e atalho na área de trabalho) está em
[`pacotes/computador`](pacotes/computador).

Um arquivo `.tena` abre nos dois lugares. O que você lança num deles não aparece sozinho no outro: para
trocar, leve o arquivo de um para o outro.

## O que ele faz

- **Mês**: entradas e saídas por seção, contas fixas e parcelas, pago com um toque, em lista ou calendário.
- **Início**: o saldo atual, quanto dá para gastar até o fim do mês sem ficar no negativo, o saldo dos próximos 30
  dias desenhado como paisagem, saúde financeira e o "Posso comprar?", que testa uma compra sem gravar nada.
- **Tena AI**: entende frases como "abasteci o carro, 150 no crédito do Nubank" ou "paguei a fatura", lança,
  dá baixa e responde perguntas. Funciona sem internet: são regras de português e o histórico da planilha.
- **Cartões**: compras à vista, parceladas ou mensais caem sozinhas nas faturas certas.
- **Financiamentos**, **metas** (com a reserva de emergência), **extrato** e **busca rápida** (Ctrl+K).
- **Memórias**: cada ano fica guardado e encerrado, com relatório do ano ou do semestre em PDF.
- **PDF** do extrato e dos relatórios: pela impressão do navegador no computador; no celular, montado pelo próprio
  Trifena e enviado pelo menu de compartilhar.
- **Colar código** de boleto ou Pix, lembretes na agenda (.ics) e exportação para o Excel com fórmulas.
- **Esconder valores**: o olho no alto da tela borra todos os valores do app quando alguém está por perto.
- **Senha**: a planilha inteira criptografada (AES-GCM 256), no arquivo, no iPhone e nas cópias enviadas.
- **Cópias de segurança**: versões automáticas e cópia diária numa pasta (no computador) ou enviada (no iPhone).

## Privacidade

O Trifena não tem servidor. Este repositório e o GitHub Pages guardam só o app. A planilha de cada pessoa fica
no arquivo `.tena` ou dentro do app no iPhone, e só sai de lá quando a própria pessoa envia uma cópia.
Planilhas `.tena` nunca entram neste repositório (estão no `.gitignore`).

## Desenvolver

Requisitos: Node.js 18 ou mais novo.

| Comando | O que faz |
| --- | --- |
| `npm install` | Instala as dependências |
| `npm run dev` | Abre em modo de desenvolvimento (http://localhost:5173) |
| `npm run build` | Gera `dist/index.html`: o app inteiro num arquivo só, para usar como `Trifena.html` |
| `npm run build:iphone` | Gera também `dist-iphone/`, o site para instalar no iPhone, para conferir |
| `npm run site` | Gera o site direto em `docs/`, a pasta que o GitHub Pages publica |
| `npm run typecheck` | Confere os tipos do TypeScript |

### Publicar uma versão nova

1. Suba a versão em `package.json` e escreva o que mudou em [`HISTORICO.md`](HISTORICO.md).
2. `npm run site` e faça o commit, com a pasta `docs/`.
3. No iPhone, o app baixa a versão nova sozinho na próxima vez que abrir com internet e avisa.

O GitHub Pages publica a pasta `docs/` da branch `main` (Settings › Pages).

## Estrutura

```
├── src/                 código do app (React + TypeScript)
│   ├── db/              dados: SQLite, cálculos, arquivo, cópias, iPhone, Tena AI
│   ├── screens/         telas (Início, Mês, Cartões, Tena AI, Configurações…)
│   ├── ui/              componentes, diálogos, cores, marca, gestos e menu do celular
│   ├── lib/             formatação, leitura de boleto e Pix, agenda (.ics)
│   ├── pdf/             extrato e relatórios em PDF, sem dependências
│   └── xlsx/            exportação para o Excel, sem dependências
├── iphone/              manifest, service worker e ícones do app do iPhone
├── scripts/             iphone.mjs monta o site do iPhone; fontes-pdf.py prepara as letras dos PDFs
├── docs/                o site publicado pelo GitHub Pages (gerado: não edite à mão)
├── pacotes/
│   ├── computador/      LEIA-ME e atalho do Windows que acompanham o Trifena.html
│   └── iphone/          passo a passo para instalar no iPhone
├── testes/              testes de ponta a ponta (Playwright, em Python)
├── marca/               ícone do Trifena em SVG
└── imagens/             imagens deste README
```

Como as partes se encaixam, as regras de saldo, cartões e anos encerrados e o funcionamento no iPhone
estão em [`ARQUITETURA.md`](ARQUITETURA.md). O que mudou em cada versão está em [`HISTORICO.md`](HISTORICO.md).

## Testes

Os testes abrem o app de verdade no Chrome e conferem telas, cálculos e fluxos inteiros. `gestos.py` usa um
iPhone simulado (`fone.py`) com toques de verdade: arrastar da borda, puxar janelas, menu, teclado e PDF.
`inicio.py` confere o painel do Início, os gráficos com o dedo rolando a página e por onde o app abre, e `privado.py`
procura, em todas as telas e janelas, algum valor à mostra com o olho fechado.
`auditoria.py` passa por todas as telas e janelas atrás de letra pequena, contraste fraco e botão difícil de tocar.

```bash
pip install playwright pillow
npm run build:iphone     # gera dist/ e dist-iphone/
python testes/final.py   # ou qualquer outro arquivo de testes/
python testes/auditoria.py dark 402
```

Eles usam o Chrome em `/usr/bin/google-chrome`. Em outro lugar, informe o caminho na variável `CHROME`.
As imagens que alguns testes tiram ficam em `testes/saida/`.
