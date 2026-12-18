import type { FloatWorld } from './float';

const normalize = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

function describe(target: HTMLElement, lines: string[], words: string[]) {
  // Keep the match in view even on a phone, where only a few words fit.
  for (const line of lines) {
    const lower = line.toLowerCase();
    const match = words.find((word) => lower.includes(word));
    if (!match) continue;
    const at = lower.indexOf(match);
    const start = at > 18 ? line.lastIndexOf(' ', at - 12) + 1 : 0;
    const mark = document.createElement('mark');
    mark.textContent = line.slice(at, at + match.length);
    target.replaceChildren((start ? '…' : '') + line.slice(start, at), mark, line.slice(at + match.length));
    return;
  }
  target.textContent = lines[0];
}

export function mountWorldFinder(root: HTMLElement, worlds: FloatWorld[], signal: AbortSignal) {
  const dialog = document.querySelector<HTMLDialogElement>('#world-finder')!;
  const input = dialog.querySelector('input')!;
  const results = dialog.querySelector<HTMLElement>('.finder-results')!;
  const empty = results.querySelector('p')!;
  const status = dialog.querySelector('[role="status"]')!;
  const links = new Map([...results.querySelectorAll('a')].map((link) => [link.hash.slice(1), link]));
  const entries = worlds.flatMap((world) => world.aspects.map((card) => {
    const link = links.get(card.id)!;
    const lines = [card.line, ...card.points];
    const heading = [world.name, world.place, card.title].join(' ');
    return { link, lines, description: link.querySelector('span')!, text: normalize([heading, ...lines].join(' ')) };
  }));

  let matches: HTMLAnchorElement[] = [];
  function filter() {
    const words = normalize(input.value).split(' ').filter(Boolean);
    matches = [];
    for (const entry of entries) {
      entry.link.hidden = !words.every((word) => entry.text.includes(word));
      if (entry.link.hidden) continue;
      describe(entry.description, entry.lines, words);
      matches.push(entry.link);
    }
    empty.hidden = matches.length > 0;
    status.textContent = `${matches.length} ${matches.length === 1 ? 'result' : 'results'}`;
    results.scrollTop = 0;
  }

  function open() {
    input.value = '';
    dialog.showModal();
    filter();
    input.focus({ preventScroll: true });
  }

  root.querySelectorAll('[data-find]').forEach((button) => button.addEventListener('click', open, { signal }));
  input.addEventListener('input', filter, { signal });
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog || (event.target instanceof Element && event.target.closest('button, a'))) {
      dialog.close();
    }
  }, { signal });

  window.addEventListener('keydown', (event) => {
    if (event.defaultPrevented || event.isComposing || event.altKey || event.metaKey || event.ctrlKey) return;
    if (!dialog.open) {
      if (event.key !== '/' || document.documentElement.classList.contains('is-nav-open')) return;
      if (event.target instanceof Element && event.target.closest('input, textarea, select, [contenteditable]')) return;
      event.preventDefault();
      open();
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      dialog.close();
      return;
    }
    if (event.key === 'Enter' && (event.target === input || event.target instanceof HTMLAnchorElement)) {
      event.preventDefault();
      const selected = event.target instanceof HTMLAnchorElement ? event.target : matches[0];
      selected?.click();
      return;
    }
    if (!matches.length || (event.key !== 'ArrowDown' && event.key !== 'ArrowUp')) return;
    event.preventDefault();
    const index = matches.findIndex((link) => link === event.target);
    const next = event.key === 'ArrowDown' ? index + 1 : index < 0 ? matches.length - 1 : index - 1;
    (matches[next] ?? input).focus();
  }, { signal });

  // Follow native hash links, including Back and Forward, through the existing scene router.
  window.addEventListener('hashchange', () => dialog.close(), { signal });
  return dialog;
}
