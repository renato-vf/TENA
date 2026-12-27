// Identidade do Tena: o "T" feito de duas folhas (verde em cima, a haste embaixo)
// e o nome em letras geométricas. Tudo desenhado em SVG, sem imagens nem fontes externas.
import { useId } from 'react';

export const MARCA = {
  petroleo: '#02505b',
  petroleoClaro: '#015359',
  petroleoEscuro: '#01394c',
  tinta: '#003d50',
  verde: '#1cc671',
  verdeClaro: '#5ee67c',
};

export const FOLHA = 'M13.6 26C15.5 19 20.2 14.2 27 14.2H50.9C49 21.2 44.4 26 37.5 26Z';
export const HASTE = 'M37.3 28.3V40.4C37.3 46.6 32 50.6 25.3 50.6V37.6C25.3 31.6 30.4 28.3 37.3 28.3Z';
const PALAVRA_VB = '-6 -710 2480 725';
export const PALAVRA = 'M241 0V-603H4V-700H589V-603H352V0ZM901 6Q814 6 749 -29Q683 -64 647 -125Q611 -187 611 -266Q611 -345 646 -406Q681 -468 742 -503Q804 -538 882 -538Q959 -538 1019 -503Q1079 -469 1113 -407Q1147 -345 1147 -262Q1147 -255 1146 -246Q1146 -237 1145 -229H696V-306H1088L1045 -281Q1046 -329 1025 -367Q1004 -404 967 -425Q930 -446 882 -446Q833 -446 796 -425Q758 -404 738 -366Q717 -328 717 -278V-260Q717 -209 740 -170Q763 -132 806 -110Q848 -88 903 -88Q950 -88 987 -103Q1025 -118 1053 -150L1112 -80Q1076 -38 1022 -16Q968 6 901 6ZM1313 0V-532H1415V-389L1398 -432Q1425 -483 1478 -510Q1532 -538 1602 -538Q1667 -538 1717 -513Q1767 -488 1796 -436Q1825 -385 1825 -305V0H1717V-292Q1717 -367 1681 -404Q1646 -442 1580 -442Q1532 -442 1496 -422Q1460 -403 1440 -366Q1420 -329 1420 -272V0ZM2362 0V-110L2357 -132V-322Q2357 -380 2322 -412Q2288 -445 2218 -445Q2172 -445 2128 -430Q2084 -415 2053 -390L2008 -470Q2050 -503 2109 -520Q2167 -538 2231 -538Q2342 -538 2403 -483Q2465 -429 2465 -317V0ZM2192 6Q2132 6 2087 -14Q2042 -34 2018 -70Q1993 -106 1993 -152Q1993 -196 2014 -231Q2035 -266 2083 -288Q2131 -309 2211 -309H2373V-232H2215Q2147 -232 2123 -210Q2100 -187 2100 -156Q2100 -119 2129 -98Q2159 -76 2211 -76Q2261 -76 2300 -99Q2340 -121 2357 -165L2377 -90Q2358 -45 2310 -19Q2263 6 2192 6Z';

/** Ícone do app: o T de folhas num quadrado arredondado petróleo. */
export function IconeTena({ size = 32, className }: { size?: number; className?: string }) {
  const id = useId().replace(/:/g, '');
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <defs>
        <linearGradient id={`f${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={MARCA.petroleoClaro} />
          <stop offset="1" stopColor={MARCA.petroleoEscuro} />
        </linearGradient>
        <linearGradient id={`v${id}`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#4fe07a" />
          <stop offset="1" stopColor="#72ea86" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="14" fill={`url(#f${id})`} />
      <path d={FOLHA} fill={`url(#v${id})`} />
      <path d={HASTE} fill="#ffffff" />
    </svg>
  );
}

/** Só o T de folhas (para usar sobre fundo claro ou escuro: a haste usa a cor da tinta do tema). */
export function MarcaT({ size = 32 }: { size?: number }) {
  const id = useId().replace(/:/g, '');
  return (
    <svg width={size} height={size} viewBox="12 12 41 41" aria-hidden="true">
      <defs>
        <linearGradient id={`g${id}`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor={MARCA.verde} />
          <stop offset="1" stopColor="#0cbd73" />
        </linearGradient>
      </defs>
      <path d={FOLHA} fill={`url(#g${id})`} />
      <path d={HASTE} fill="var(--marca-tinta)" />
    </svg>
  );
}

/** O nome "Tena" desenhado (não depende das fontes do computador). */
export function PalavraTena({ altura = 20, className }: { altura?: number; className?: string }) {
  const [, , w, h] = PALAVRA_VB.split(' ').map(Number);
  return (
    <svg className={className} height={altura} width={(altura * w) / h} viewBox={PALAVRA_VB} role="img" aria-label="Tena">
      <path d={PALAVRA} fill="var(--marca-tinta)" stroke="var(--marca-tinta)" strokeWidth="16" strokeLinejoin="round" />
    </svg>
  );
}

/** Assinatura completa: T de folhas + nome. */
export function AssinaturaTena({ altura = 40 }: { altura?: number }) {
  return (
    <span className="assinatura" style={{ gap: altura * 0.18 }}>
      <MarcaT size={altura * 1.12} />
      <PalavraTena altura={altura * 0.72} />
    </span>
  );
}

/** Ícone que "nasce" na tela de boas-vindas: o fundo aparece, a folha entra e a haste cresce. */
export function IconeTenaAnimado({ size = 88 }: { size?: number }) {
  const id = useId().replace(/:/g, '');
  return (
    <svg className="marca-viva" width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <defs>
        <linearGradient id={`f${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={MARCA.petroleoClaro} />
          <stop offset="1" stopColor={MARCA.petroleoEscuro} />
        </linearGradient>
        <linearGradient id={`v${id}`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#4fe07a" />
          <stop offset="1" stopColor="#72ea86" />
        </linearGradient>
      </defs>
      <rect className="mv-fundo" width="64" height="64" rx="15" fill={`url(#f${id})`} />
      <path className="mv-haste" d={HASTE} fill="#ffffff" />
      <path className="mv-folha" d={FOLHA} fill={`url(#v${id})`} />
    </svg>
  );
}
