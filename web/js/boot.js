import { start } from './main.js';
import { t } from './i18n.js';

start().catch((e) => {
  console.error(e);
  const p = document.createElement('p');
  p.style.padding = '24px';
  p.textContent = t('boot.error');
  document.getElementById('app').replaceChildren(p);
});
