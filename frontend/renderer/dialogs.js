function askInput({
  title,
  message,
  label,
  value = '',
  placeholder = '',
  inputMode = 'text',
  confirmLabel = 'Save',
}) {
  return new Promise((resolve) => {
    const dialog = document.querySelector('#app-dialog');
    dialog.innerHTML = `<form class="dialog-content"><div class="dialog-kicker">Moneta · your money, in focus</div><h2>${esc(title)}</h2><p class="dialog-message">${esc(message)}</p><label class="dialog-field">${esc(label)}<input name="value" type="text" inputmode="${esc(inputMode)}" placeholder="${esc(placeholder)}" value="${esc(value)}" autocomplete="off"></label><small class="dialog-error" role="alert" hidden></small><div class="dialog-actions"><button class="btn secondary" type="button" data-cancel>Cancel</button><button class="btn" type="submit">${esc(confirmLabel)}</button></div></form>`;
    const form = dialog.querySelector('form'),
      input = form.querySelector('input');
    let settled = false;
    function finish(result) {
      if (settled) return;
      settled = true;
      dialog.close();
      dialog.removeEventListener('cancel', cancel);
      resolve(result);
    }
    function cancel(event) {
      event.preventDefault();
      finish(null);
    }
    dialog.addEventListener('cancel', cancel, { once: true });
    dialog.querySelector('[data-cancel]').onclick = () => finish(null);
    form.onsubmit = (event) => {
      event.preventDefault();
      if (!input.value.trim()) {
        const error = form.querySelector('.dialog-error');
        error.textContent = 'Enter a value to continue.';
        error.hidden = false;
        input.focus();
        return;
      }
      finish(input.value);
    };
    dialog.showModal();
    input.focus();
    input.select();
  });
}
function askConfirm({ title, message, confirmLabel = 'Confirm', danger = false }) {
  return new Promise((resolve) => {
    const dialog = document.querySelector('#app-dialog');
    dialog.innerHTML = `<form class="dialog-content"><div class="dialog-kicker">Moneta · please confirm</div><h2>${esc(title)}</h2><p class="dialog-message">${esc(message)}</p><div class="dialog-actions"><button class="btn secondary" type="button" data-cancel>Cancel</button><button class="btn ${danger ? 'dialog-danger' : ''}" type="submit">${esc(confirmLabel)}</button></div></form>`;
    const form = dialog.querySelector('form');
    let settled = false;
    function finish(result) {
      if (settled) return;
      settled = true;
      dialog.close();
      dialog.removeEventListener('cancel', cancel);
      resolve(result);
    }
    function cancel(event) {
      event.preventDefault();
      finish(false);
    }
    dialog.addEventListener('cancel', cancel, { once: true });
    dialog.querySelector('[data-cancel]').onclick = () => finish(false);
    form.onsubmit = (event) => {
      event.preventDefault();
      finish(true);
    };
    dialog.showModal();
    dialog.querySelector('[data-cancel]').focus();
  });
}
