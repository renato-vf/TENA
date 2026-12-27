// Monta o site do Trifena para instalar no iPhone, a partir do dist/index.html: acrescenta o manifest,
// os ícones, o service worker e a marca "tena-app", que liga o modo em que a planilha fica guardada
// no próprio aparelho.
//   npm run build:iphone   → dist-iphone/ (para conferir ou hospedar em outro lugar)
//   npm run site           → docs/ (a pasta que o GitHub Pages publica)
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');
const saida = join(raiz, process.argv[2] ?? 'dist-iphone');
const versaoApp = JSON.parse(readFileSync(join(raiz, 'package.json'), 'utf8')).version;

let html = readFileSync(join(raiz, 'dist', 'index.html'), 'utf8');

const viewport = '<meta name="viewport" content="width=device-width, initial-scale=1.0, interactive-widget=resizes-content" />';
if (!html.includes(viewport)) throw new Error('viewport do index.html mudou: atualize scripts/iphone.mjs');
html = html.replace(viewport, '<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover, interactive-widget=resizes-content" />');

const cabecalho = [
  '<meta name="tena-app" content="1" />',
  '<link rel="manifest" href="manifest.webmanifest" />',
  '<link rel="apple-touch-icon" href="icones/icone-180.png" />',
  '<meta name="mobile-web-app-capable" content="yes" />',
  '<meta name="apple-mobile-web-app-capable" content="yes" />',
  '<meta name="apple-mobile-web-app-title" content="Trifena" />',
  // "default": a barra de status acompanha o modo claro/escuro do iPhone e o app começa logo abaixo dela.
  '<meta name="apple-mobile-web-app-status-bar-style" content="default" />',
  '<meta name="format-detection" content="telephone=no" />',
].join('\n    ');
const tema = '<meta name="theme-color" content="#02505b" />';
if (!html.includes(tema)) throw new Error('theme-color do index.html mudou: atualize scripts/iphone.mjs');
html = html.replace(tema, `${tema}\n    ${cabecalho}`);

// Enquanto o app carrega, o ícone no meio da tela (é o que aparece também enquanto a planilha guardada abre).
const vazio = '<div id="root"></div>';
if (!html.includes(vazio)) throw new Error('#root do index.html mudou: atualize scripts/iphone.mjs');
const marca = readFileSync(join(raiz, 'src', 'ui', 'marca.tsx'), 'utf8');
const traco = (nome) => marca.match(new RegExp(`export const ${nome} = '([^']+)'`))[1];
html = html.replace(vazio, `<div id="root"><div class="abertura" aria-hidden="true"><svg width="84" height="84" viewBox="0 0 64 64"><defs><linearGradient id="ab-f" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#015359"/><stop offset="1" stop-color="#01394c"/></linearGradient><linearGradient id="ab-v" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#4fe07a"/><stop offset="1" stop-color="#72ea86"/></linearGradient></defs><rect width="64" height="64" rx="14" fill="url(#ab-f)"/><path d="${traco('FOLHA')}" fill="url(#ab-v)"/><path d="${traco('HASTE')}" fill="#fff"/></svg></div></div>`);

const resumo = createHash('sha256').update(html).digest('hex').slice(0, 12);
const sw = readFileSync(join(raiz, 'iphone', 'sw.js'), 'utf8').replace('__VERSAO__', `${versaoApp}-${resumo}`);

rmSync(saida, { recursive: true, force: true });
mkdirSync(saida, { recursive: true });
writeFileSync(join(saida, 'index.html'), html);
writeFileSync(join(saida, 'sw.js'), sw);
cpSync(join(raiz, 'iphone', 'manifest.webmanifest'), join(saida, 'manifest.webmanifest'));
cpSync(join(raiz, 'iphone', 'icones'), join(saida, 'icones'), { recursive: true });
// Os arquivos vão para o ar como estão (o GitHub Pages não passa nada pelo Jekyll).
writeFileSync(join(saida, '.nojekyll'), '');
console.log(`${process.argv[2] ?? 'dist-iphone'} pronto (Trifena ${versaoApp}, ${resumo}).`);
