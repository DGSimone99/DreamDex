import { fireEvent, render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { BackSprite, backSource } from '../../src/ui/BackSprite';

describe('BackSprite: il membro visto da dietro', () => {
  it('pixel col retro vero quando Showdown ce l\'ha', () => {
    expect(backSource('garchomp')).toEqual({ src: 'https://play.pokemonshowdown.com/sprites/gen5-back/garchomp.png', mirror: false, pixel: true });
  });
  it('3D fermo quando il retro pixel è solo una copia del fronte', () => {
    expect(backSource('greattusk')).toEqual({ src: '/sprites/back3d/greattusk.png', mirror: false, pixel: false });
    // Greninja-Bond e Rockruff-Dusk non hanno un retro loro: quello della forma base, uguale d'aspetto
    expect(backSource('greninja-bond').src).toBe('https://play.pokemonshowdown.com/sprites/gen5-back/greninja.png');
    expect(backSource('rockruff-dusk').src).toBe('https://play.pokemonshowdown.com/sprites/gen5-back/rockruff.png');
  });
  it('senza retro né 3D: il fronte pixel girato', () => {
    expect(backSource('ironvaliant')).toEqual({ src: 'https://play.pokemonshowdown.com/sprites/gen5/ironvaliant.png', mirror: true, pixel: true });
  });
  it('le forme usano l\'id di Showdown (la Mega con la sua pietra); il pixel ha la classe sprite, il 3D no', () => {
    const { container, rerender } = render(<BackSprite species="Charizard" item="Charizardite Y" />);
    const img = container.querySelector('img')!;
    expect(img.getAttribute('src')).toMatch(/charizard-megay\.png$/);
    expect(img.classList.contains('sprite')).toBe(backSource('charizard-megay').pixel);
    rerender(<BackSprite species="Great Tusk" />);
    expect(container.querySelector('img')!.classList.contains('sprite')).toBe(false);
  });
  it('se manca anche il fronte resta il segnaposto, come Sprite', () => {
    const { container } = render(<BackSprite species="Great Tusk" />);
    fireEvent.error(container.querySelector('img')!);
    // Secondo tentativo: il fronte girato
    expect(container.querySelector('img')!.getAttribute('src')).toMatch(/gen5\/greattusk\.png$/);
    fireEvent.error(container.querySelector('img')!);
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('.sprite.missing')).toBeTruthy();
  });
  it('il retro 3D segue la base del sito', () => {
    expect(backSource('greattusk').src).toBe(`${import.meta.env.BASE_URL}sprites/back3d/greattusk.png`);
  });
});

