import type { GlassColor } from './types';

/** The one v1 palette ("Cathedral"). Slots c0..c7 are fixed; degree/voice bindings are part of the contract. */
export const PALETTE: readonly GlassColor[] = [
  { id: 'c0', name: 'Chartres Cobalt', hex: '#2448a8', degree: 0, voice: 'pad' },
  { id: 'c1', name: 'Ruby Claret', hex: '#bf2647', degree: 1, voice: 'pluck' },
  { id: 'c2', name: 'Verdigris Emerald', hex: '#1a735e', degree: 2, voice: 'pad' },
  { id: 'c3', name: 'Bishop Amethyst', hex: '#7e38ad', degree: 3, voice: 'pluck' },
  { id: 'c4', name: 'Honey Amber', hex: '#e8a825', degree: 4, voice: 'bell' },
  { id: 'c5', name: 'Burnt Sienna', hex: '#d65a28', degree: 5, voice: 'pluck' },
  { id: 'c6', name: 'Peacock Teal', hex: '#34b8c9', degree: 6, voice: 'bell' },
  { id: 'c7', name: 'Pale Champagne', hex: '#f2e0a8', degree: 7, voice: 'bell' },
];

export const colorById = (id: string): GlassColor | undefined => PALETTE.find((c) => c.id === id);
