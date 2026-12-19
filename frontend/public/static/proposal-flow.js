(() => {
  const form = document.querySelector('#proposal-form');
  if (!form) return;
  const steps = [...form.querySelectorAll('[data-proposal-step]')];
  const progress = [...form.querySelectorAll('[data-proposal-progress]')];
  let current = 0;
  function show(index) {
    current = Math.max(0, Math.min(steps.length - 1, index));
    steps.forEach((step, i) => { step.hidden = i !== current; });
    progress.forEach((item, i) => { if (i === current) item.setAttribute('aria-current', 'step'); else item.removeAttribute('aria-current'); });
    steps[current].querySelector('h2')?.focus({ preventScroll: true });
    steps[current].scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth', block: 'start' });
  }
  form.addEventListener('click', event => {
    const next = event.target.closest('[data-proposal-next]');
    const back = event.target.closest('[data-proposal-back]');
    if (back) { event.preventDefault(); show(current - 1); return; }
    if (!next) return;
    event.preventDefault();
    for (const control of steps[current].querySelectorAll('input,select,textarea')) {
      if (!control.checkValidity()) { control.reportValidity(); control.focus(); return; }
    }
    show(current + 1);
  });
  for (const title of form.querySelectorAll('.section-title h2')) title.tabIndex = -1;
})();
