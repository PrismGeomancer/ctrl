import { Buffer } from 'buffer';
globalThis.Buffer = globalThis.Buffer || Buffer;
export { Buffer };
export const process = globalThis.process || { env: {}, browser: true, version: '', nextTick: f => queueMicrotask(f) };
