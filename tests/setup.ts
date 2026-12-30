import { configure } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { initLearnsets } from '../src/engine/learnsets';

// Un secondo (il valore di partenza) non basta quando i test girano tutti insieme
configure({ asyncUtilTimeout: 5000 });

await initLearnsets();
