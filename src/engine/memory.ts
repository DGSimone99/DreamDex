/**
 * Le memorie di appoggio del motore (colpi, scontri e team già calcolati) velocizzano i calcoli che si ripetono e hanno
 * limiti adatti a un browser. Il server ha 128 MB e vota un team ogni tanto: dopo ogni voto le svuota con `forgetWork`.
 * I risultati non dipendono da loro: vuote, si ricalcola.
 */
const resets: (() => void)[] = [];
export const onForget = (reset: () => void): void => { resets.push(reset); };
export const forgetWork = (): void => { for (const reset of resets) reset(); };
