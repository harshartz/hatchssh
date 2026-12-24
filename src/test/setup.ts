import "@testing-library/jest-dom";

// jsdom has no canvas or WebGL. Report "no context" so the home screen's 3D background
// skips itself quietly, as it does on a machine without WebGL.
HTMLCanvasElement.prototype.getContext = (() => null) as typeof HTMLCanvasElement.prototype.getContext;

// jsdom has no IntersectionObserver (the settings page uses one to follow scrolling).
globalThis.IntersectionObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
  takeRecords() {
    return [];
  }
} as unknown as typeof IntersectionObserver;
