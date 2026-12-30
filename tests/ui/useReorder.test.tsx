import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { useReorder } from '../../src/ui/useReorder';

function List() {
  const [items, setItems] = useState(['a', 'b', 'c']);
  const { itemProps, dragging } = useReorder(items, setItems);
  return <ul data-drag={dragging ?? ''}>{items.map((x, i) => <li key={x} {...itemProps(i)}>{x}</li>)}</ul>;
}
const order = () => screen.getAllByRole('listitem').map(li => li.textContent).join('');
const transfer = { dataTransfer: { effectAllowed: '' } };

describe('useReorder', () => {
  it('trascinando il primo sul terzo va in fondo', () => {
    render(<List />);
    fireEvent.dragStart(screen.getByText('a'), transfer);
    expect(screen.getByRole('list').dataset.drag).toBe('0');
    fireEvent.drop(screen.getByText('c'), transfer);
    expect(order()).toBe('bca');
    expect(screen.getByRole('list').dataset.drag).toBe('');
  });
  it('Alt+freccia sposta di un posto; oltre il bordo o senza Alt niente', () => {
    render(<List />);
    fireEvent.keyDown(screen.getByText('a'), { key: 'ArrowRight', altKey: true });
    expect(order()).toBe('bac');
    fireEvent.keyDown(screen.getByText('b'), { key: 'ArrowLeft', altKey: true });
    fireEvent.keyDown(screen.getByText('b'), { key: 'ArrowRight' });
    expect(order()).toBe('bac');
  });
});
