// Identidade do Trifena: o "T" feito de duas folhas (verde em cima, a haste embaixo)
// e o nome em letras geométricas, com uma folha brotando do "i". Tudo desenhado em SVG, sem imagens nem
// fontes externas.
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
const PALAVRA_VB = '-6 -796 3622 811';
export const PALAVRA = 'M241 0V-603H4V-700H589V-603H352V0ZM654 0V-532H756V-388L746 -429Q769 -482 820 -510Q872 -538 948 -538V-433Q941 -434 935 -434Q929 -435 923 -435Q849 -435 805 -391Q761 -347 761 -261V0ZM1094 0V-532H1201V0ZM1424 0V-571Q1424 -652 1471 -700Q1518 -748 1606 -748Q1638 -748 1666 -741Q1695 -734 1715 -719L1683 -637Q1669 -648 1651 -654Q1632 -660 1612 -660Q1571 -660 1549 -637Q1528 -614 1528 -570V-503L1531 -454V0ZM1334 -443V-532H1680V-443ZM2035 6Q1948 6 1883 -29Q1817 -64 1781 -125Q1745 -187 1745 -266Q1745 -345 1780 -406Q1815 -468 1876 -503Q1938 -538 2016 -538Q2093 -538 2153 -503Q2213 -469 2247 -407Q2281 -345 2281 -262Q2281 -255 2280 -246Q2280 -237 2279 -229H1830V-306H2222L2179 -281Q2180 -329 2159 -367Q2138 -404 2101 -425Q2064 -446 2016 -446Q1967 -446 1930 -425Q1892 -404 1872 -366Q1851 -328 1851 -278V-260Q1851 -209 1874 -170Q1897 -132 1940 -110Q1982 -88 2037 -88Q2084 -88 2121 -103Q2159 -118 2187 -150L2246 -80Q2210 -38 2156 -16Q2102 6 2035 6ZM2447 0V-532H2549V-389L2532 -432Q2559 -483 2612 -510Q2666 -538 2736 -538Q2801 -538 2851 -513Q2901 -488 2930 -436Q2959 -385 2959 -305V0H2851V-292Q2851 -367 2815 -404Q2780 -442 2714 -442Q2666 -442 2630 -422Q2594 -403 2574 -366Q2554 -329 2554 -272V0ZM3496 0V-110L3491 -132V-322Q3491 -380 3456 -412Q3422 -445 3352 -445Q3306 -445 3262 -430Q3218 -415 3187 -390L3142 -470Q3184 -503 3243 -520Q3301 -538 3365 -538Q3476 -538 3537 -483Q3599 -429 3599 -317V0ZM3326 6Q3266 6 3221 -14Q3176 -34 3152 -70Q3127 -106 3127 -152Q3127 -196 3148 -231Q3169 -266 3217 -288Q3265 -309 3345 -309H3507V-232H3349Q3281 -232 3257 -210Q3234 -187 3234 -156Q3234 -119 3263 -98Q3293 -76 3345 -76Q3395 -76 3434 -99Q3474 -121 3491 -165L3511 -90Q3492 -45 3444 -19Q3397 6 3326 6Z';
/** O pingo do "i": uma folha, como as do ícone. */
export const FOLHINHA = 'M1068 -612C1068 -719 1133 -784 1240 -784C1240 -677 1174 -612 1068 -612Z';

/** Ícone do app: o T de folhas num quadrado arredondado petróleo. */
export function IconeTrifena({ size = 32, className }: { size?: number; className?: string }) {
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

/** O nome "Trifena" desenhado (não depende das fontes do computador). */
export function PalavraTrifena({ altura = 20, className }: { altura?: number; className?: string }) {
  const [, , w, h] = PALAVRA_VB.split(' ').map(Number);
  return (
    <svg className={className} height={altura} width={(altura * w) / h} viewBox={PALAVRA_VB} role="img" aria-label="Trifena">
      <path d={PALAVRA} fill="var(--marca-tinta)" stroke="var(--marca-tinta)" strokeWidth="16" strokeLinejoin="round" />
      <path d={FOLHINHA} fill="var(--marca-folha)" />
    </svg>
  );
}

/** Assinatura completa: T de folhas + nome. */
export function AssinaturaTrifena({ altura = 40 }: { altura?: number }) {
  return (
    <span className="assinatura" style={{ gap: altura * 0.18 }}>
      <MarcaT size={altura * 1.12} />
      <PalavraTrifena altura={altura * 0.8} />
    </span>
  );
}

/** Ícone que "nasce" na tela de boas-vindas: o fundo aparece, a folha entra e a haste cresce. */
export function IconeTrifenaAnimado({ size = 88 }: { size?: number }) {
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
