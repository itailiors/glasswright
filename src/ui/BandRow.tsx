import { BPM_MAX, BPM_MIN, STYLES, STYLE_IDS } from '../groove';
import type { ChordStyleId, Groove, StyleId } from '../types';
import {
  CHORD_STYLE_OPTIONS,
  LAYER_IDS,
  LAYER_LABELS,
  barsAriaLabel,
  bpmAriaLabel,
  feelAriaLabel,
  feelName,
  layerAriaLabel,
  setBarsGroove,
  setBpmGroove,
  setChordStyleGroove,
  stepFeelGroove,
  styleChangeGroove,
  toggleLayerGroove,
} from './band';

export type BandRowProps = {
  groove: Groove;
  /** `coalesce` marks a continuous slider drag: one undo entry, committed via `onCommitGroove`. */
  onChangeGroove: (next: Groove, coalesce?: boolean) => void;
  onCommitGroove?: () => void;
  onDrop: () => void;
  pulseVariationAndDrop?: boolean;
};

const BAR_OPTIONS: readonly (2 | 4)[] = [2, 4];

export function BandRow(props: BandRowProps) {
  const { groove, onChangeGroove, onCommitGroove, onDrop, pulseVariationAndDrop = false } = props;
  const currentFeel = feelName(groove);

  return (
    <section className="gw-panel gw-band-panel" aria-label="Band controls">
      <div className="gw-band-row-top">
        <label className="gw-sr-only" htmlFor="gw-style-select">
          Band style
        </label>
        <select
          id="gw-style-select"
          className="gw-select gw-band-style-select"
          aria-label="Band style"
          value={groove.style}
          onChange={(e) => onChangeGroove(styleChangeGroove(groove, e.target.value as StyleId))}
        >
          {STYLE_IDS.map((id) => (
            <option key={id} value={id}>
              {STYLES[id].name}
            </option>
          ))}
        </select>

        <div className="gw-bpm-group" role="group" aria-label="Tempo BPM">
          <button
            type="button"
            className="gw-bpm-step"
            aria-label="Decrease BPM"
            disabled={groove.bpm <= BPM_MIN}
            onClick={() => onChangeGroove(setBpmGroove(groove, groove.bpm - 1))}
          >
            −
          </button>
          <div className="gw-bpm-slider-wrap">
            <span className="gw-bpm-readout" aria-hidden="true">
              {groove.bpm} BPM
            </span>
            <label className="gw-sr-only" htmlFor="gw-bpm-slider">
              Tempo in BPM
            </label>
            <input
              id="gw-bpm-slider"
              type="range"
              className="gw-range gw-bpm-range"
              min={BPM_MIN}
              max={BPM_MAX}
              step={1}
              value={groove.bpm}
              aria-label={bpmAriaLabel(groove.bpm)}
              onChange={(e) => onChangeGroove(setBpmGroove(groove, Number(e.target.value)), true)}
              onPointerUp={onCommitGroove}
              onKeyUp={onCommitGroove}
              onBlur={onCommitGroove}
            />
          </div>
          <button
            type="button"
            className="gw-bpm-step"
            aria-label="Increase BPM"
            disabled={groove.bpm >= BPM_MAX}
            onClick={() => onChangeGroove(setBpmGroove(groove, groove.bpm + 1))}
          >
            +
          </button>
        </div>

        <div className="gw-bars-group" role="group" aria-label="Loop length in bars">
          {BAR_OPTIONS.map((bars) => {
            const active = groove.bars === bars;
            return (
              <button
                key={bars}
                type="button"
                className={`gw-bars-btn ${active ? 'is-active' : ''}`}
                aria-pressed={active}
                aria-label={barsAriaLabel(bars, active)}
                onClick={() => onChangeGroove(setBarsGroove(groove, bars))}
              >
                {bars}b
              </button>
            );
          })}
        </div>
      </div>

      <div className="gw-band-row-bottom">
        <div className="gw-layer-group" role="group" aria-label="Band layers">
          {LAYER_IDS.map((layer) => {
            const active = groove.layers[layer];
            return (
              <button
                key={layer}
                type="button"
                className={`gw-layer-btn ${active ? 'is-active' : ''}`}
                aria-pressed={active}
                aria-label={layerAriaLabel(layer, active)}
                onClick={() => onChangeGroove(toggleLayerGroove(groove, layer))}
              >
                {LAYER_LABELS[layer]}
              </button>
            );
          })}
        </div>

        <label className="gw-sr-only" htmlFor="gw-chord-style-select">
          Chord style
        </label>
        <select
          id="gw-chord-style-select"
          className="gw-select gw-band-chord-select"
          aria-label="Chord style"
          value={groove.chordStyle}
          onChange={(e) =>
            onChangeGroove(setChordStyleGroove(groove, e.target.value as ChordStyleId))
          }
        >
          {CHORD_STYLE_OPTIONS.map((opt) => (
            <option key={opt.id} value={opt.id}>
              {opt.label}
            </option>
          ))}
        </select>

        <button
          type="button"
          className={`gw-band-var-btn ${pulseVariationAndDrop ? 'is-pulsing' : ''}`}
          aria-label={feelAriaLabel(groove)}
          title={`Variation feel: ${currentFeel}`}
          onClick={() => onChangeGroove(stepFeelGroove(groove))}
        >
          <span className="gw-band-var-kicker" aria-hidden="true">
            Feel
          </span>
          <span className="gw-band-var-name">{currentFeel}</span>
        </button>

        <button
          type="button"
          className={`gw-band-drop-btn ${pulseVariationAndDrop ? 'is-pulsing' : ''}`}
          aria-label="Queue one-bar drop"
          title="Cut the band for one bar, then slam back in"
          onClick={onDrop}
        >
          Drop
        </button>
      </div>
    </section>
  );
}
