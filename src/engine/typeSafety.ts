/**
 * Sicurezza di tipo del team: modulo foglia, così Difesa (defense.ts) e voto (rating.ts) la usano senza importarsi a vicenda.
 */

/** Punti di un membro contro un tipo: immunità +2, ×¼ +1,5, ×½ +1, neutro 0, ×2 −1, ×4 −2. */
function resistPoints(multiplier: number): number {
  if (multiplier === 0) return 2;
  if (multiplier <= 0.25) return 1.5;
  if (multiplier < 1) return 1;
  if (multiplier >= 4) return -2;
  return multiplier > 1 ? -1 : 0;
}

/** Punti di un membro contro un tipo contando solo chi: +1 se resiste o è immune, −1 se è debole, a qualunque moltiplicatore. */
function memberPoints(multiplier: number): number {
  return multiplier < 1 ? 1 : multiplier > 1 ? -1 : 0;
}

/**
 * Saldo del team contro un tipo: metà quanto pesano resistenze e debolezze (`resistPoints`, un ×4 vale doppio),
 * metà quanti membri resistono o sono deboli (`memberPoints`). Tre che resistono contro tre deboli, uno ×4, fa −0,5.
 */
export function typeBalance(multipliers: number[]): number {
  const weighted = multipliers.reduce((acc, m) => acc + resistPoints(m), 0);
  const members = multipliers.reduce((acc, m) => acc + memberPoints(m), 0);
  return (weighted + members) / 2;
}
