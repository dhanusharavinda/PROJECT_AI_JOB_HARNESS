(() => {
  const form = document.querySelector('#wizard');
  const button = document.querySelector('#next-step');
  const steps = [...form.querySelectorAll('ol > li')];
  const panels = steps.map(step => document.getElementById(step.getAttribute('aria-controls')));
  window.wizardState = { clicks: 0, submits: 0, step: 1 };
  form.addEventListener('submit', event => { event.preventDefault(); window.wizardState.submits++; });
  button.addEventListener('click', () => {
    window.wizardState.clicks++;
    if (new URL(location.href).searchParams.get('mode') === 'deceptive') { form.requestSubmit(); return; }
    const index = steps.findIndex(step => step.getAttribute('aria-current') === 'step');
    if (index < 0 || index >= steps.length - 1) return;
    steps[index].removeAttribute('aria-current'); panels[index].hidden = true;
    steps[index + 1].setAttribute('aria-current', 'step'); panels[index + 1].hidden = false;
    if (index + 1 < steps.length - 1) panels[index + 1].append(button);
    else button.remove();
    window.wizardState.step = index + 2;
    document.querySelector('#fixture-status').textContent = `Step ${index + 2} of ${steps.length}`;
  });
})();
