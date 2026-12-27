// workerSource is bundled by tools/build-wasm. File contents never enter
// executable code, markup, URLs or network requests.
const byId = id => document.getElementById(id);
const a = byId('a'), b = byId('b'), tower = byId('tower');
const start = byId('start'), cancel = byId('cancel'), save = byId('save');
const output = byId('output'), empty = [...output.children], status = byId('status');
let running, receiptURL;

function add(parent, tag, text = '', className = '') {
  const element = document.createElement(tag);
  element.textContent = text;
  element.className = className;
  parent.append(element);
  return element;
}

function field(parent, label, value, unit = '', scale = 1) {
  add(parent, 'dt', label);
  add(parent, 'dd', value == null ? 'Unknown'
    : !Number.isSafeInteger(value) ? 'See JSON' : String(value / scale) + unit);
}

function display({ result, memoryBytes, download }) {
  output.replaceChildren();
  for (const [index, job] of result.jobs.entries()) {
    const article = add(output, 'article');
    add(article, 'h3', 'File ' + 'AB'[index] + ' · ' + job.state, job.state);
    if (job.state !== 'invalid') {
      const fields = add(article, 'dl');
      field(fields, 'Source lines', job.lines);
      field(fields, 'Layer records', job.layers);
      field(fields, 'Tool changes', job.changes);
      field(fields, 'Derived advance', job.advance, ' mm', 1e6);
      field(fields, 'Declared time', job.seconds, ' s');
      field(fields, 'Declared mass', job.declaredMass, ' g', 1e6);
      add(fields, 'dt', 'Estimated mass');
      add(fields, 'dd', job.mass == null ? 'Unknown' : job.mass.toFixed(3) + ' g');
      add(fields, 'dt', 'Tower basis');
      add(fields, 'dd', job.tower);
    }
    if (job.issue) {
      const line = job.issue.line ? 'line ' + job.issue.line : 'input';
      const count = job.issueCount + (job.issueCount === 1 ? ' issue' : ' issues');
      add(article, 'p', job.issue.code + ' · ' + line + ' · ' + count, 'warning');
    }
    add(article, 'code', job.bytes + ' bytes · SHA-256 ' + job.hash);
  }
  if (result.delta) {
    const d = result.delta;
    const article = add(output, 'article');
    add(article, 'h3', 'B − A · ' + d.profiles);
    const fields = add(article, 'dl');
    field(fields, 'Tool changes', d.changes);
    field(fields, 'Derived advance', d.advance, ' mm', 1e6);
    field(fields, 'Declared time', d.seconds, ' s');
    add(article, 'p', d.verdict);
  }
  add(output, 'code', result.rules + ' · ' + download.size + ' JSON bytes · ' +
    (memoryBytes / 1048576).toFixed(1) + ' MiB Wasm memory');
  receiptURL = URL.createObjectURL(download);
  save.href = receiptURL;
  save.hidden = false;
}

function setStatus(message, error = false) {
  status.textContent = message;
  status.className = error ? 'error' : '';
}

function stop() {
  if (running) {
    clearTimeout(running.timer);
    running.worker.terminate();
    URL.revokeObjectURL(running.source);
    running = null;
  }
  byId('options').disabled = false;
  start.disabled = !a.files.length;
  if (document.activeElement === cancel) start.focus({ preventScroll: true });
  cancel.hidden = true;
}

function reset() {
  stop();
  if (receiptURL) URL.revokeObjectURL(receiptURL);
  receiptURL = null;
  save.removeAttribute('href');
  save.hidden = true;
  output.replaceChildren(...empty);
  setStatus(start.disabled ? 'Choose file A to begin.' : 'Ready to analyze.');
}

start.onclick = () => {
  reset();
  const files = [...a.files, ...b.files];
  const source = URL.createObjectURL(new Blob([workerSource], { type: 'text/javascript' }));
  let worker;
  try {
    worker = new Worker(source, { name: 'Kessho reader' });
  } catch {
    URL.revokeObjectURL(source);
    setStatus('Unable to start a local worker. Open the generated file in Chromium.', true);
    return;
  }
  function fail(message) {
    if (running?.worker !== worker) return;
    stop();
    setStatus(message, true);
  }
  running = { worker, source, timer: setTimeout(() => fail('Stopped after 15 seconds. Try the native reader.'), 15000) };
  worker.onerror = () => fail('Worker stopped before returning a receipt. Try the native reader.');
  worker.onmessageerror = () => fail('Unable to transfer a complete receipt.');
  worker.onmessage = ({ data }) => {
    if (running?.worker !== worker) return;
    if (data.error) return fail(data.error);
    stop();
    display(data);
    setStatus('Receipt ready. Review the evidence before sharing the JSON.');
  };
  start.disabled = byId('options').disabled = true;
  cancel.hidden = false;
  cancel.focus({ preventScroll: true });
  setStatus('Reading in a local worker…');
  worker.postMessage({ files, tower: tower.value });
};

byId('options').onchange = reset;
byId('clear').onclick = () => {
  a.value = b.value = '';
  tower.value = 'profile';
  reset();
};
cancel.onclick = () => {
  stop();
  setStatus('Canceled. No receipt kept.');
};
window.addEventListener('pagehide', reset);
