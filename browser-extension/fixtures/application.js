let count = 0;
document.querySelector('#application').addEventListener('submit', event => { event.preventDefault(); document.querySelector('#submit-status').textContent = `Submission count: ${++count}`; });
document.querySelector('#add-question').addEventListener('click', () => {
  if (document.querySelector('#availability')) return;
  const label = document.createElement('label'); label.textContent = 'When are you available to start?';
  const input = document.createElement('input'); input.id = 'availability'; label.append(input); document.querySelector('#extra').append(label);
});

// Accessible synthetic widgets expose their options only when opened.
function choiceWidget(controlId, listId, choices, multiple = false) {
  const control = document.getElementById(controlId); const list = document.getElementById(listId);
  control.addEventListener('click', () => {
    if (!list.children.length) for (const [value, label, unavailable] of choices) {
      const option = document.createElement('div'); option.setAttribute('role', 'option'); option.dataset.value = value;
      option.textContent = label; option.setAttribute('aria-selected', 'false');
      if (unavailable) option.setAttribute('aria-disabled', 'true');
      option.addEventListener('click', () => {
        if (unavailable) return;
        if (!multiple) [...list.children].forEach(item => item.setAttribute('aria-selected', 'false'));
        option.setAttribute('aria-selected', 'true');
        const selected = [...list.children].filter(item => item.getAttribute('aria-selected') === 'true').map(item => item.textContent);
        control.textContent = selected.join(', '); control.setAttribute('aria-valuetext', selected.join(', '));
        if (!multiple) { list.hidden = true; control.setAttribute('aria-expanded', 'false'); }
      }); list.append(option);
    }
    list.hidden = false; control.setAttribute('aria-expanded', 'true');
  });
}
choiceWidget('office', 'office-options', [['dub', 'Dublin'], ['gal', 'Galway'], ['old', 'Closed office', true]]);
choiceWidget('teams', 'team-options', [['platform', 'Platform'], ['data', 'Data'], ['product', 'Product']], true);
