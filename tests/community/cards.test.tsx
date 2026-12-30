import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { cupEntries } from '../../src/community/entries';
import { HallScene } from '../../src/community/HallScene';
import { TeamCard } from '../../src/community/TeamCard';
import { TeamRow } from '../../src/community/TeamRow';
import { LangProvider } from '../../src/i18n/react';
import { cups, PUNTE, six } from '../helpers/community';

const [entry, sole] = cupEntries(cups, 'ou');
const show = (node: React.ReactNode) => render(<LangProvider lang="it"><ul>{node}</ul></LangProvider>);

describe('Community: carte', () => {
  it('la scena mette al centro chi si chiede e dice i nomi', () => {
    show(<HallScene team={PUNTE} centre={4} />);
    expect(screen.getByRole('img')).toHaveAccessibleName("Sala d'Onore: Garchomp, Zapdos, Gholdengo, Toxapex, Clefable, Corviknight");
    expect([...document.querySelectorAll('.hall-mon')].map(el => el.getAttribute('data-place'))).toEqual(['2', '3', '4', '5', '0', '1']);
  });

  it.each([[1, ['0']], [3, ['0', '1', '5']], [5, ['0', '1', '2', '4', '5']]])('con %i Pokémon restano vuoti i posti lontani', (n, places) => {
    show(<HallScene team={six(...PUNTE.map(set => set.species)).slice(0, n)} centre={0} />);
    expect([...document.querySelectorAll('.hall-mon')].map(el => el.getAttribute('data-place'))).toEqual(places);
  });

  it('carta grande: autore, tipo, voto; tutta la carta apre il team', () => {
    const onOpen = vi.fn();
    show(<TeamCard entry={entry} selected centre={0} onOpen={onOpen} />);
    const card = screen.getByRole('listitem');
    expect(card).toHaveTextContent('di Anna');
    expect(card).toHaveTextContent('Bulky Offense');
    fireEvent.click(screen.getByRole('button', { name: 'Punte' }));
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it('carta piccola: i sei nomi, la forma Mega; quelli cercati evidenziati; un clic vale per quel Pokémon', () => {
    const onPick = vi.fn();
    show(<TeamRow entry={sole} selected={false} found={['zapdos']} mon={set => ({ onClick: () => onPick(set.species) })} />);
    const mons = within(document.querySelector<HTMLElement>('.com-six')!).getAllByRole('button');
    expect(mons).toHaveLength(6);
    expect(mons[0]).toHaveTextContent('CharizardMega Y');
    expect(mons.map(el => el.className)).toEqual(['com-mon', 'com-mon', 'com-mon found', 'com-mon', 'com-mon', 'com-mon']);
    fireEvent.click(mons[4]);
    expect(onPick).toHaveBeenLastCalledWith('Torkoal');
  });
});
