// Grade do dashboard: 12 colunas, blocos que não se sobrepõem e "gravidade" para cima.
export type Box = { x: number; y: number; w: number; h: number };
type Item = { id: string; type: string; layout?: Box };

export const COLS = 12;
export const MIN_W = 2, MAX_H = 8, MIN_H = 2;

const overlap = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));

export function clampBox(b: Box): Box {
  const w = clamp(Math.round(b.w), MIN_W, COLS);
  const h = clamp(Math.round(b.h), MIN_H, MAX_H);
  return { w, h, x: clamp(Math.round(b.x), 0, COLS - w), y: Math.max(0, Math.round(b.y)) };
}

/** Primeira vaga (de cima para baixo, da esquerda para a direita) que cabe o bloco. */
function firstFree(placed: Box[], w: number, h: number): Box {
  for (let y = 0; ; y++) {
    for (let x = 0; x + w <= COLS; x++) {
      const box = { x, y, w, h };
      if (!placed.some((p) => overlap(p, box))) return box;
    }
  }
}

/** Dá lugar aos blocos sem posição e resolve sobreposições. */
export function autoPlace<T extends Item>(items: T[], size: (type: any) => { w: number; h: number }): (T & { layout: Box })[] {
  const placed: Box[] = [];
  const fixed = items.map((it) => (it.layout ? { ...it, layout: clampBox(it.layout) } : it));
  const out = fixed.map((it) => {
    if (!it.layout || placed.some((p) => overlap(p, it.layout!))) return it;
    placed.push(it.layout);
    return it;
  });
  return out.map((it, i) => {
    if (it.layout && placed.includes(it.layout)) return it as T & { layout: Box };
    const s = fixed[i].layout ?? size(it.type);
    const box = firstFree(placed, Math.min(COLS, s.w), s.h);
    placed.push(box);
    return { ...it, layout: box };
  });
}

/**
 * Sem sobreposição e sem buracos: quem está preso (o bloco sendo arrastado) fica onde está,
 * os outros descem o necessário e depois todos sobem até encostar.
 */
export function compact<T extends Item & { layout: Box }>(items: T[], pinned?: string): T[] {
  const byPos = (a: T, b: T) => a.layout.y - b.layout.y || a.layout.x - b.layout.x;
  const place = (list: T[], pin?: string) => {
    const placed: Box[] = [];
    const result = new Map<string, Box>();
    const pinItem = pin ? list.find((i) => i.id === pin) : undefined;
    if (pinItem) { placed.push(pinItem.layout); result.set(pinItem.id, pinItem.layout); }
    for (const it of [...list].sort(byPos)) {
      if (it.id === pin) continue;
      let y = 0;
      let box = { ...it.layout, y };
      while (placed.some((p) => overlap(p, box))) box = { ...box, y: ++y };
      placed.push(box);
      result.set(it.id, box);
    }
    return list.map((it) => ({ ...it, layout: result.get(it.id)! }));
  };
  // Primeiro abre espaço em volta do preso; depois a gravidade vale para todos.
  return place(place(items, pinned));
}

export function moveTo<T extends Item & { layout: Box }>(items: T[], id: string, x: number, y: number): T[] {
  return compact(items.map((it) => (it.id === id ? { ...it, layout: clampBox({ ...it.layout, x, y }) } : it)), id);
}

export function resizeTo<T extends Item & { layout: Box }>(items: T[], id: string, w: number, h: number): T[] {
  return compact(items.map((it) => (it.id === id ? { ...it, layout: clampBox({ ...it.layout, w, h }) } : it)), id);
}
