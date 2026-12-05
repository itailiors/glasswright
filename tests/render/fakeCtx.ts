export type RecordedState = {
  fillStyle: string | CanvasGradient | CanvasPattern;
  strokeStyle: string | CanvasGradient | CanvasPattern;
  globalAlpha: number;
  globalCompositeOperation: GlobalCompositeOperation;
  lineWidth: number;
  lineJoin: CanvasLineJoin;
  lineCap: CanvasLineCap;
  shadowBlur: number;
  shadowColor: string;
};

export type RecordedCall = {
  name: string;
  args: unknown[];
  state: RecordedState;
};

export type FakeGradient = {
  kind: 'linear' | 'radial';
  stops: Array<{ offset: number; color: string }>;
  addColorStop: (offset: number, color: string) => void;
};

export type RecordingContextBundle = {
  ctx: CanvasRenderingContext2D;
  calls: RecordedCall[];
  gradients: FakeGradient[];
};

/**
 * Creates a Proxy-based recording fake `CanvasRenderingContext2D` for Node Vitest tests.
 * Maintains a full `save()`/`restore()` state stack and captures every draw call + state snapshot.
 */
export function createFakeCanvasContext(): RecordingContextBundle {
  const calls: RecordedCall[] = [];
  const gradients: FakeGradient[] = [];
  const stack: RecordedState[] = [];

  const state: RecordedState = {
    fillStyle: '#000000',
    strokeStyle: '#000000',
    globalAlpha: 1,
    globalCompositeOperation: 'source-over',
    lineWidth: 1,
    lineJoin: 'miter',
    lineCap: 'butt',
    shadowBlur: 0,
    shadowColor: 'rgba(0, 0, 0, 0)',
  };

  const snapshot = (): RecordedState => ({ ...state });

  const makeGrad = (kind: 'linear' | 'radial'): FakeGradient => {
    const stops: Array<{ offset: number; color: string }> = [];
    const grad: FakeGradient = {
      kind,
      stops,
      addColorStop: (offset: number, color: string) => {
        stops.push({ offset, color });
      },
    };
    gradients.push(grad);
    return grad;
  };

  const methods: Record<string, (...args: unknown[]) => unknown> = {
    save: () => {
      stack.push(snapshot());
    },
    restore: () => {
      const prev = stack.pop();
      if (prev) Object.assign(state, prev);
    },
    createLinearGradient: () => makeGrad('linear'),
    createRadialGradient: () => makeGrad('radial'),
    createPattern: () => ({}),
    setTransform: () => undefined,
    translate: () => undefined,
    rotate: () => undefined,
    scale: () => undefined,
    beginPath: () => undefined,
    closePath: () => undefined,
    moveTo: () => undefined,
    lineTo: () => undefined,
    quadraticCurveTo: () => undefined,
    arc: () => undefined,
    ellipse: () => undefined,
    rect: () => undefined,
    clip: () => undefined,
    fill: () => undefined,
    stroke: () => undefined,
    fillRect: () => undefined,
    strokeRect: () => undefined,
    clearRect: () => undefined,
    setLineDash: () => undefined,
    getLineDash: () => [],
  };

  const target: Record<string, unknown> = {
    canvas: { width: 0, height: 0 },
  };

  const ctx = new Proxy(target, {
    get(_t, prop) {
      if (typeof prop !== 'string') return undefined;
      if (prop in state) {
        return state[prop as keyof RecordedState];
      }
      if (prop in methods) {
        return (...args: unknown[]) => {
          calls.push({ name: prop, args, state: snapshot() });
          return methods[prop](...args);
        };
      }
      return (...args: unknown[]) => {
        calls.push({ name: prop, args, state: snapshot() });
        return undefined;
      };
    },
    set(_t, prop, value) {
      if (typeof prop === 'string' && prop in state) {
        (state as Record<string, unknown>)[prop] = value;
        return true;
      }
      if (typeof prop === 'string') {
        target[prop] = value;
      }
      return true;
    },
  });

  return {
    ctx: ctx as unknown as CanvasRenderingContext2D,
    calls,
    gradients,
  };
}
