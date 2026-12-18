import { createOptimizedPicture } from '../../scripts/aem.js';

export default function decorate(block) {
  /* change to ul, li */
  const ul = document.createElement('ul');
  [...block.children].forEach((row) => {
    const li = document.createElement('li');
    while (row.firstElementChild) li.append(row.firstElementChild);
    [...li.children].forEach((div) => {
      if (div.children.length === 1 && div.querySelector('picture, img')) div.className = 'cards-card-image';
      else div.className = 'cards-card-body';
    });
    ul.append(li);
  });
  // Swap every image for an optimized <picture>. On aem.page the image arrives wrapped in a
  // <picture>; preview.da.live (where Preflight's crawler looks) serves a bare <img>.
  // closest('picture') || img replaces whichever is there. Before this, replacing
  // img.closest('picture') threw on preview.da.live (null) and the block rendered no cards.
  ul.querySelectorAll('img').forEach((img) => (img.closest('picture') || img).replaceWith(createOptimizedPicture(img.src, img.alt, false, [{ width: '750' }])));
  block.textContent = '';
  block.append(ul);
}
