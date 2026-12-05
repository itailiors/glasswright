import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { progressionHintFor } from '../content';
import '../styles.css';
import type { Commission } from '../types';
import { Editor } from './Editor';

const SAMPLE_COMMISSION: Commission = {
  date: '2026-12-05',
  title: 'Winter Rose',
  blurb: 'Cold light through six frozen petals.',
  scale: 'dorian',
  root: 62,
  maxPanes: 10,
  allowedColorIds: ['c0', 'c1', 'c2', 'c4', 'c6', 'c7'],
  shareCaption: 'Winter Rose in Glasswright',
};

const SAMPLE_HINT = progressionHintFor(
  SAMPLE_COMMISSION.scale,
  SAMPLE_COMMISSION.allowedColorIds.slice(0, 4),
);

const params = new URLSearchParams(window.location.search);
const useCommission = params.get('commission') !== '0';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Editor
      commission={useCommission ? SAMPLE_COMMISSION : null}
      hint={useCommission ? SAMPLE_HINT : undefined}
    />
  </StrictMode>,
);
