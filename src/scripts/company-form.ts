import { businessConfirm, closeBusinessDialog } from './business-dialog';
import { beginWrite } from './business-write';
import { readableOperationError, saveResultUnknownMessage } from '../db/business-messages';

export function companyForm(
  id: string,
  submit: () => Promise<{ url: string; body: unknown; afterSave?: () => void } | undefined>,
) {
  const dialog = document.getElementById(id) as HTMLDialogElement;
  const form = dialog.querySelector('form')!;
  const output = form.querySelector('output')!;
  const save = form.querySelector<HTMLButtonElement>('button[type=submit]')!;
  dialog.dataset.dialogCancelManaged = 'true';
  let busy = false;
  let original = '';
  const snapshot = () => JSON.stringify([...new FormData(form).entries()]);
  function check() {
    const dirty = dialog.open && original !== snapshot();
    form.dataset.dirty = String(dirty);
    document.documentElement.dataset.unsaved = String(dirty);
    output.textContent = '';
    return dirty;
  }
  async function close() {
    if (busy || (check() && !(await businessConfirm('有尚未保存的修改，是否放弃？')))) return;
    document.documentElement.dataset.unsaved = 'false';
    form.dataset.dirty = 'false';
    await closeBusinessDialog(dialog);
    form.reset();
  }
  form.addEventListener('input', check);
  form.addEventListener('change', check);
  form.querySelectorAll('[data-dismiss]').forEach((button) => button.addEventListener('click', close));
  dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    void close();
  });
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (busy) return;
    busy = true;
    try {
      const result = await submit();
      if (!result) return;
      const write = beginWrite(save);
      form.inert = true;
      try {
        const response = await fetch(result.url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(result.body),
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.message);
        document.documentElement.dataset.unsaved = 'false';
        form.dataset.dirty = 'false';
        write.saved();
        await closeBusinessDialog(dialog);
        result.afterSave?.();
        location.reload();
      } finally {
        write.finish();
        form.inert = false;
      }
    } catch (error) {
      output.textContent = readableOperationError(error, saveResultUnknownMessage);
    } finally {
      busy = false;
    }
  });
  return {
    form,
    open() {
      original = snapshot();
      output.textContent = '';
      dialog.showModal();
      form.querySelector('.sheet-body')?.scrollTo(0, 0);
      form
        .querySelector<HTMLElement>(
          'input:not(:disabled):not([type=checkbox]),select:not(:disabled),[data-dept][aria-pressed=true],textarea',
        )
        ?.focus({ preventScroll: true });
    },
  };
}
