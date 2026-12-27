// The worker and the parity tests use exactly the same byte transport.
export const maxInput = 1024 * 1024;
export const maxReceipt = 32 * 1024 * 1024;
export const towers = ['profile', 'include', 'skip', 'unknown'];

export function checkSizes(sizes) {
  if (sizes.length < 1 || sizes.length > 2) throw Error('Choose one or two files.');
  for (const [i, size] of sizes.entries()) {
    if (!Number.isSafeInteger(size) || size < 0 || size > maxInput) {
      throw Error('File ' + 'AB'[i] + ' exceeds the 1 MiB browser limit. Use the native reader for larger exports.');
    }
  }
}

// One instance per run. The caller disposes of the entire worker after copying
// the receipt. There is no persistent heap, shared memory or host callback.
export function read(module, inputs, tower) {
  checkSizes(inputs.map(bytes => bytes.byteLength));
  const policy = towers.indexOf(tower);
  if (policy === -1) throw Error('Unknown tower policy.');
  if (WebAssembly.Module.imports(module).length) throw Error('Unexpected Wasm imports.');
  const e = new WebAssembly.Instance(module).exports;
  e.__wasm_call_ctors();
  function allocate(length) {
    if (!length) return 0;
    const address = e.blood_alloc(length, 16) >>> 0;
    if (!address) throw Error('Wasm memory limit reached. Try a smaller export.');
    return address;
  }
  function input(bytes) {
    if (!bytes) return [0, 0];
    const address = allocate(bytes.byteLength);
    new Uint8Array(e.memory.buffer, address, bytes.byteLength).set(bytes);
    return [address, bytes.byteLength];
  }
  const a = input(inputs[0]), b = input(inputs[1]);
  const address = allocate(maxReceipt);
  const n = e.kessho_report(...a, ...b, inputs.length, policy, address, maxReceipt);
  if (n === -2) throw Error('Receipt exceeds the 32 MiB browser limit. Use the native reader.');
  if (n <= 0 || n > maxReceipt) throw Error('No complete receipt returned.');
  // Memory may have grown during the call. Preserve raw bytes, including LF.
  const receipt = new Uint8Array(e.memory.buffer, address, n).slice();
  return { receipt, memoryBytes: e.memory.buffer.byteLength };
}
