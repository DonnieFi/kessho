// tools/build-wasm prepends the embedded binary and reader.mjs to this module.
// Send a small projection and an immutable Blob. Neither the full trace nor
// JSON parsing needs to visit the page's event loop.
function summary({ rules, jobs, comparison }) {
  return {
    rules,
    jobs: jobs.map(job => ({
      state: job.state, bytes: job.byte_count, lines: job.lines, hash: job.sha256,
      tower: job.tower_basis, layers: job.layers.length,
      changes: job.changes_known ? job.changes : null,
      advance: job.advances_known ? job.advance_nm : null,
      seconds: job.declared_s, declaredMass: job.declared_micro_g, mass: job.estimated_g,
      issue: job.issues.find(issue => issue.severity === 'error') || job.issues[0],
      issueCount: job.issues.length + job.suppressed,
    })),
    delta: comparison && {
      profiles: comparison.profiles, changes: comparison.changes,
      advance: comparison.advance_nm, seconds: comparison.declared_s,
      verdict: comparison.verdict,
    },
  };
}

self.onmessage = async ({ data: { files, tower } }) => {
  try {
    checkSizes(files.map(file => file.size));
    const bytes = await Promise.all(files.map(async file => {
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (bytes.byteLength !== file.size) throw Error('File changed while reading. Select it again.');
      return bytes;
    }));
    const module = await WebAssembly.compile(Uint8Array.fromBase64(binary));
    const { receipt, memoryBytes } = read(module, bytes, tower);
    const result = summary(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(receipt)));
    const download = new Blob([receipt], { type: 'application/json' });
    self.postMessage({ result, memoryBytes, download });
  } catch (e) {
    const error = e instanceof WebAssembly.RuntimeError
      ? 'Wasm stopped before a complete receipt. Dense input may exhaust memory. Try the native reader.'
      : e instanceof DOMException ? 'Unable to read local file. Select it again.' : e.message;
    self.postMessage({ error });
  }
};
