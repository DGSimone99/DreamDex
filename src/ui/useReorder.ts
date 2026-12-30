import { useState, type DragEvent, type HTMLAttributes, type KeyboardEvent } from 'react';

/** Riordinare una fila trascinando o con Alt+frecce (Pokémon preferiti, ordine del team da pubblicare). `items` null = fermo. */
export function useReorder<T>(items: T[] | null, onChange: (items: T[]) => void) {
  const [dragging, setDragging] = useState<number | null>(null);
  const move = (from: number, to: number) => {
    if (!items || to < 0 || to >= items.length || from === to) return;
    const next = [...items];
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item);
    onChange(next);
  };
  const itemProps = (i: number): HTMLAttributes<HTMLElement> => ({
    tabIndex: items ? 0 : undefined,
    'aria-keyshortcuts': items ? 'Alt+ArrowLeft Alt+ArrowRight' : undefined,
    draggable: items !== null,
    onKeyDown: (e: KeyboardEvent) => {
      if (!e.altKey || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
      e.preventDefault();
      move(i, i + (e.key === 'ArrowLeft' ? -1 : 1));
    },
    onDragStart: (e: DragEvent) => { setDragging(i); e.dataTransfer.effectAllowed = 'move'; },
    onDragOver: (e: DragEvent) => { if (dragging !== null) e.preventDefault(); },
    onDrop: () => { if (dragging !== null) move(dragging, i); setDragging(null); },
    onDragEnd: () => setDragging(null),
  });
  return { dragging, itemProps, move };
}
