import { weekOf } from '../db/monthly-plan-types';
import { beginWrite, nextReceipt } from './business-write';
import { businessPermissions } from './business-permissions';
import { bindBusinessBackdrop, businessConfirm, closeBusinessDialog } from './business-dialog';
import { saveResultUnknownMessage } from '../db/business-messages';

type Entry = {
  id: string;
  title: string;
  revision: number;
  publishOn: string;
  subjectId: string;
  categoryId: string;
  annualPlanId: string | null;
};
type OptionRow = { id: string; subjectId: string; name: string; categoryId?: string };
function initialize() {
  const sheet = document.querySelector<HTMLDialogElement>('#booking-dialog');
  if (!sheet || sheet.dataset.ready) return;
  sheet.dataset.ready = '1';
  const form = sheet.querySelector('form')!,
    confirmed = form.dataset.confirmed === 'true';
  const records: Entry[] = JSON.parse(form.dataset.records!);
  const permissions = businessPermissions();
  const categories: OptionRow[] = JSON.parse(
    document.querySelector('#schedule-page-config')!.textContent!,
  ).clientCategories;
  const input = (name: string) => form.elements.namedItem(name) as HTMLInputElement;
  const day = input('publishOn'),
    name = input('title'),
    subject = input('subjectId');
  const category = form.querySelector<HTMLSelectElement>('#booking-category')!,
    annual = form.querySelector<HTMLSelectElement>('#booking-annual')!;
  const submit = form.querySelector<HTMLButtonElement>('[type=submit]')!,
    cancel = form.querySelector<HTMLButtonElement>('[data-release]')!;
  const error = form.querySelector<HTMLElement>('[role=alert]')!,
    hint = form.querySelector<HTMLElement>('[data-book-hint]')!;
  const lifetime = new AbortController(),
    { signal } = lifetime;
  let entry: Entry | undefined,
    request = 0,
    saving = false,
    loaded = false,
    key = '',
    baseline = '';
  const values = () => JSON.stringify([name.value, day.value, subject.value, category.value, annual.value]);
  const updateDirty = () => {
    form.dataset.dirty = String(!confirmed && values() !== baseline);
    document.documentElement.dataset.unsaved = String(!!document.querySelector('form[data-dirty=true]'));
  };
  const showCategories = () => {
    category.replaceChildren(
      new Option('请选择帖子分类', ''),
      ...categories.filter((c) => c.subjectId === subject.value).map((c) => new Option(c.name, c.id)),
    );
    category.disabled = confirmed || !subject.value;
  };
  let groups: OptionRow[] = [];
  function match(preferred?: string | null) {
    const matches = groups.filter((r) => r.categoryId === category.value && r.subjectId === subject.value);
    annual.replaceChildren(
      new Option(matches.length ? '选择对应规划' : '暂无匹配规划，按学科和分类占位', ''),
      ...matches.map((g) => new Option(g.name, g.id)),
    );
    annual.value = matches.find((m) => m.id === preferred)?.id ?? (matches.length === 1 ? matches[0].id : '');
    annual.required = !!matches.length;
    annual.disabled = confirmed || !matches.length;
    form.querySelector<HTMLElement>('[data-annual-field]')!.hidden = !category.value || confirmed;
    form.querySelector<HTMLElement>('[data-book-week]')!.textContent = day.value
      ? day.value.slice(0, 7) + ' · Week ' + weekOf(day.value) + ' · 占 1 篇'
      : '请选择约定日期';
    hint.textContent = confirmed
      ? '已计入月会数量，补全时间和运营信息后转为正式排期。'
      : '月会会从本月总量中扣除这 1 篇。确认预排期后，再补全发布时间和运营信息。';
  }
  async function refresh() {
    const token = ++request;
    const preferred = annual.value || entry?.annualPlanId;
    match(preferred);
    loaded = confirmed;
    if (confirmed || !day.value) return;
    submit.disabled = true;
    try {
      const res = await fetch('/api/schedule-bookings?month=' + day.value.slice(0, 7), { signal });
      if (!res.ok) throw Error();
      const data = await res.json();
      if (request !== token) return;
      const clean = baseline === values();
      groups = data.groups;
      match(preferred);
      loaded = true;
      if (clean) baseline = values();
      updateDirty();
      submit.disabled = entry
        ? permissions['schedule.edit'] === 'disabled'
        : permissions['schedule.create'] === 'disabled';
      error.textContent = '';
    } catch {
      if (request === token) {
        error.textContent = '年度规划读取失败，请重新选择日期重试。';
      }
    }
  }
  const close = async () => {
    if (saving || (form.dataset.dirty === 'true' && !(await businessConfirm('放弃本次占位修改？')))) return;
    request++;
    baseline = values();
    updateDirty();
    await closeBusinessDialog(sheet!);
  };
  bindBusinessBackdrop(sheet, () => void close(), signal);
  sheet.addEventListener('cancel', (e) => {
    e.preventDefault();
    void close();
  });
  form.querySelector('[data-dismiss]')!.addEventListener('click', close);
  form.addEventListener('input', updateDirty);
  subject.addEventListener('change', () => {
    showCategories();
    match();
    updateDirty();
  });
  category.addEventListener('change', () => {
    match();
    updateDirty();
  });
  day.addEventListener('change', () => void refresh());
  document.addEventListener(
    'click',
    (e) => {
      const trigger = (e.target as Element).closest<HTMLElement>('[data-book-day],[data-open-booking]');
      if (!trigger || sheet.open) return;
      entry = records.find((b) => b.id === trigger.dataset.openBooking);
      if (!entry && (confirmed || !trigger.dataset.bookDay || permissions['schedule.create'] === 'disabled'))
        return;
      if (confirmed && entry && permissions['schedule.create'] !== 'disabled') {
        key = entry.id;
        document.dispatchEvent(new CustomEvent('business:convert-booking', { detail: entry }));
        return;
      }
      form.reset();
      annual.replaceChildren();
      key = entry?.id ?? crypto.randomUUID();
      name.value = entry?.title ?? '';
      day.value = entry?.publishOn ?? trigger.dataset.bookDay!;
      subject.value = entry?.subjectId ?? '';
      showCategories();
      category.value = entry?.categoryId ?? '';
      error.textContent = '';
      cancel.hidden = !entry || permissions['schedule.edit'] === 'disabled';
      submit.disabled = permissions[confirmed || !entry ? 'schedule.create' : 'schedule.edit'] === 'disabled';
      for (const el of [name, day, subject, category])
        el.disabled = confirmed || (!confirmed && submit.disabled);
      groups = [];
      void refresh();
      baseline = values();
      sheet.showModal();
      (confirmed ? submit : name).focus();
    },
    { signal },
  );
  const inline = document.querySelector<HTMLButtonElement>('[data-release-booked]')!;
  inline.addEventListener(
    'click',
    () => {
      if (entry && entry.id === inline.form?.querySelector<HTMLInputElement>('[name=bookingId]')?.value)
        void write(true, inline);
    },
    { signal },
  );
  async function write(release: boolean, action?: HTMLButtonElement) {
    if (saving) return;
    if (
      release &&
      !(await businessConfirm('取消「' + entry?.title + '」的约定日期并释放名额？', {
        title: '取消占位',
        confirmLabel: '取消占位',
        danger: true,
      }))
    )
      return;
    if (saving) return;
    request++;
    saving = true;
    const button = action ?? (release ? cancel : submit);
    const host = button.form!;
    const other = action
      ? host.querySelector<HTMLButtonElement>('[type=submit]')!
      : release
        ? submit
        : cancel;
    const disabled = other.disabled;
    let saved = false;
    error.textContent = '';
    const feedback = beginWrite(button, release ? '取消' : '保存');
    other.disabled = true;
    host.querySelector<HTMLElement>('.sheet-body')!.inert = true;
    const body = {
      id: key,
      revision: entry?.revision ?? -1,
      ...(release
        ? { action: 'cancel' }
        : {
            action: 'save',
            title: name.value.trim(),
            publishOn: day.value,
            subjectId: subject.value,
            categoryId: category.value,
            annualPlanId: annual.value || null,
          }),
    };
    try {
      const response = await fetch('/api/schedule-bookings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await response.json();
      if (!response.ok) {
        error.textContent = data.message || '占位未保存，请核对后重试。';
        return;
      }
      const target = new URL(location.href);
      target.searchParams.set('month', (release ? entry!.publishOn : day.value).slice(0, 7));
      target.searchParams.set('display', 'calendar');
      target.searchParams.delete('row');
      feedback.saved(response.status === 202 ? '已提交' : release ? '已取消' : '已保存');
      nextReceipt(
        response.status === 202 ? '已提交审核' : release ? '已取消占位' : '即时帖已占位',
        target.href,
      );
      saved = true;
      baseline = values();
      host.dataset.dirty = 'false';
      updateDirty();
      location.assign(target.href);
    } catch {
      error.textContent = saveResultUnknownMessage;
    } finally {
      if (!saved) {
        if (action) {
          const output = host.querySelector<HTMLElement>('[data-monthly-source-description]')!;
          output.textContent = error.textContent;
          output.setAttribute('role', 'alert');
        }
        saving = false;
        feedback.finish();
        other.disabled = disabled;
        host.querySelector<HTMLElement>('.sheet-body')!.inert = false;
      }
    }
  }
  cancel.addEventListener('click', () => void write(true));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!loaded || saving || submit.disabled) return;
    error.textContent = '';
    if (!name.value.trim()) {
      name.focus();
      error.textContent = '请填写内容名称。';
    } else await write(false);
  });
  document.addEventListener('astro:before-swap', () => lifetime.abort(), { once: true });
}
initialize();
document.addEventListener('astro:page-load', initialize);
