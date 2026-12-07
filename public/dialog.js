// In-page popups, used instead of the browser's confirm() and alert().
// Styled by settings.css.

const VeryWikiDialog = (() => {
  // Resolves to true if the confirm button was chosen, and false if the popup
  // was cancelled or closed with Escape. A null cancelText leaves out Cancel.
  function show({ title, message, confirmText, cancelText = 'Cancel', danger = false }) {
    const dialog = document.createElement('dialog');
    dialog.className = 'dialog';
    dialog.setAttribute('aria-labelledby', 'dialogTitle');
    dialog.setAttribute('aria-describedby', 'dialogMessage');

    const heading = document.createElement('h2');
    heading.id = 'dialogTitle';
    heading.textContent = title;
    const text = document.createElement('p');
    text.id = 'dialogMessage';
    text.textContent = message;

    // Buttons in a "dialog" form close the dialog and pass on their value
    const form = document.createElement('form');
    form.method = 'dialog';
    function addButton(label, value, className) {
      const button = document.createElement('button');
      button.value = value;
      button.className = className;
      button.textContent = label;
      form.appendChild(button);
      return button;
    }
    const cancel = cancelText === null ? null : addButton(cancelText, 'cancel', 'dialog-cancel');
    const confirm = addButton(confirmText, 'confirm', danger ? 'dialog-confirm dialog-danger' : 'dialog-confirm');
    // Pressing Enter straight away must not carry out something destructive
    (danger && cancel ? cancel : confirm).autofocus = true;

    dialog.append(heading, text, form);
    document.body.appendChild(dialog);

    return new Promise(resolve => {
      dialog.addEventListener('close', () => {
        dialog.remove();
        resolve(dialog.returnValue === 'confirm');
      });
      dialog.showModal();
    });
  }

  function confirm(options) {
    return show(options);
  }

  function notice(title, message) {
    return show({ title, message, confirmText: 'OK', cancelText: null });
  }

  return { confirm, notice };
})();
