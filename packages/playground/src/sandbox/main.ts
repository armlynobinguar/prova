import { startPlayground, whenReady } from '../page.ts';
import { sandboxAnchor } from './anchor.ts';

// useprova.dev has no anchor behind it: run one in this tab and walk against that.
whenReady(() => {
  const { send } = sandboxAnchor(location.origin);
  const tag = document.querySelector('.tag');
  if (tag) tag.textContent = 'Playground · a private Prova anchor running in this tab';
  startPlayground(send);
});
