let count = 0;
document.querySelector('#application').addEventListener('submit', event => { event.preventDefault(); document.querySelector('#submit-status').textContent = `Submission count: ${++count}`; });
document.querySelector('#add-question').addEventListener('click', () => {
  if (document.querySelector('#availability')) return;
  const label = document.createElement('label'); label.textContent = 'When are you available to start?';
  const input = document.createElement('input'); input.id = 'availability'; label.append(input); document.querySelector('#extra').append(label);
});
