// What the landing page and the guides do beyond HTML: copy a command, and fold the list of guides on a phone.
// Both pages work without it.

/** The commands in a block: without the comments beside them, which a shell wouldn't mind but a reader would. */
function commandIn(el) {
  const text = el.textContent.trimEnd();
  if (!['bash', 'sh'].includes(el.closest('.code')?.dataset.lang ?? 'bash')) return text;
  return text
    .split('\n')
    .map((line) => line.replace(/\s+# .*$/, ''))
    .join('\n');
}

function addCopy(place, source) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'copy';
  button.textContent = 'Copy';
  const said = document.createElement('span');
  said.className = 'copy-said';
  said.setAttribute('role', 'status');
  let timer;
  button.addEventListener('click', async () => {
    let word = 'Copied';
    try {
      await navigator.clipboard.writeText(commandIn(source));
    } catch {
      word = 'Select it to copy';
    }
    button.textContent = word;
    said.textContent = word;
    clearTimeout(timer);
    timer = setTimeout(() => {
      button.textContent = 'Copy';
      said.textContent = '';
    }, 1600);
  });
  place.append(button, said);
}

for (const block of document.querySelectorAll('.code')) addCopy(block, block.querySelector('code'));
for (const row of document.querySelectorAll('.copyable')) addCopy(row, row.querySelector('code'));

const guides = document.querySelector('.doc-list');
if (guides) {
  // Beside the guide on a wide screen it is always open; above it on a phone it would be in the way.
  const narrow = matchMedia('(max-width: 760px)');
  const fit = () => (guides.open = !narrow.matches);
  narrow.addEventListener('change', fit);
  fit();
}
