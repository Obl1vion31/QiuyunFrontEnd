import { configuredOperationType, type OperationType, type OperationCategory } from '../db/operation-types';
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
  deletedPlanName?: string;
  operationType: OperationType | null;
};
type OptionRow = { id: string; subjectId: string; name: string; categoryId?: string };
function initialize() {
  const host = document.querySelector<HTMLFormElement>('#booking-form');
  if (!host || host.dataset.ready) return;
  const form = host;
  form.dataset.ready = '1';
  const sheet = form.closest<HTMLDialogElement>('#booking-dialog');
  const confirmed = form.dataset.confirmed === 'true';
  const options = document.querySelector<HTMLElement>('[data-create-options]');
  const current = document.querySelector<HTMLFormElement>('#schedule-form')!;
  const monthLabel = options?.querySelector<HTMLElement>('[data-create-month]');
  const currentLabel = monthLabel?.textContent ?? '';
  const records: Entry[] = JSON.parse(form.dataset.records!);
  const permissions = businessPermissions();
  const categories: (OptionRow & OperationCategory)[] = JSON.parse(
    document.querySelector('#schedule-page-config')!.textContent!,
  ).clientCategories;
  const input = (name: string) => form.elements.namedItem(name) as HTMLInputElement;
  const day = input('publishOn'),
    name = input('title'),
    subject = input('subjectId');
  const category = form.querySelector<HTMLSelectElement>('#booking-category')!,
    annual = form.querySelector<HTMLSelectElement>('#booking-annual')!;
  const type = form.querySelector<HTMLSelectElement>('#booking-type')!;
  let chosenType = false;
  function syncType() {
    type.disabled = confirmed || category.disabled || !category.value;
    if (!chosenType)
      type.value = category.value ? configuredOperationType(categories, subject.value, category.value) : '';
  }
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
  const values = () => JSON.stringify([name.value, day.value, subject.value, category.value, type.value, annual.value, reason.value]);
  const reason=input('reason'),reasonField=form.querySelector<HTMLElement>('[data-book-reason]')!;
  const updateDirty = () => {
    if(!entry)reasonField.hidden=true;else if(entry.publishOn!==day.value)reasonField.hidden=false;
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
    const deleted = entry?.subjectId === subject.value && entry.categoryId === category.value && entry.deletedPlanName;
    annual.replaceChildren(
      new Option(deleted ? deleted + '（原规划已删除）' : matches.length ? '选择对应规划' : '暂无匹配规划，按学科和分类排期', ''),
      ...matches.map((g) => new Option(g.name, g.id)),
    );
    annual.value = matches.find((m) => m.id === preferred)?.id ?? (!deleted && matches.length === 1 ? matches[0].id : '');
    annual.required = !deleted && !!matches.length;
    annual.disabled = confirmed || !matches.length;
    form.querySelector<HTMLElement>('[data-annual-field]')!.hidden = !category.value || confirmed;
    if (monthLabel && !form.hidden)
      monthLabel.textContent = day.value
        ? day.value.slice(0, 4) + ' 年 ' + Number(day.value.slice(5, 7)) + ' 月'
        : '选择未来月份';
    form.querySelector<HTMLElement>('[data-book-week]')!.textContent = day.value
      ? day.value.slice(0, 7) + ' · Week ' + weekOf(day.value) + ' · 占 1 篇'
      : '请选择约定日期';
    hint.textContent = confirmed
      ? '已计入月会数量，补全时间和运营信息后转为正式排期。'
      : '本篇计入当周月会名额。确认预排期后补全发布时间，运营类型仍可修改。';
  }
  async function refresh() {
    const token = ++request;
    const preferred = annual.value || entry?.annualPlanId;
    match(preferred);
    loaded = confirmed;
    if (confirmed) return;
    submit.disabled = true;
    error.textContent = '';
    if (!day.value || !day.validity.valid) {
      if (day.validity.rangeUnderflow)
        error.textContent = '请选择下月或更晚的日期。本月发帖请选「加到本月」。';
      groups = [];
      match();
      return;
    }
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
  // 月历直接提前排期使用独立表单，跨月入口和本月排期共用新做帖面板。
  if (sheet) {
    const close = async () => {
      if (saving || (form.dataset.dirty === 'true' && !(await businessConfirm('放弃本次提前排期修改？')))) return;
      request++;
      baseline = values();
      updateDirty();
      await closeBusinessDialog(sheet);
    };
    bindBusinessBackdrop(sheet, () => void close(), signal);
    sheet.addEventListener('cancel', (e) => {
      e.preventDefault();
      void close();
    });
    form.querySelector('[data-dismiss]')!.addEventListener('click', close);
  }
  if (options && monthLabel) {
    form.closest('dialog')!.addEventListener('close', () => {
      request++;
    });
    const currentChoice = options.querySelector<HTMLInputElement>('input[value=current]')!;
    const futureChoice = options.querySelector<HTMLInputElement>('input[value=booking]')!;
    const version = document.querySelector<HTMLElement>('#schedule-dialog .dialog-version')!;
    document.addEventListener(
      'business:schedule-form-opened',
      (event) => {
        const { mode, selectedDate, booking } = (event as CustomEvent).detail;
        options.hidden = mode !== 'new' || !!selectedDate || !!booking;
        currentChoice.checked = true;
        monthLabel.textContent = currentLabel;
        current.hidden = false;
        form.hidden = true;
        version.hidden = false;
        request++;
        entry = booking;
        loaded = false;
        form.reset();reasonField.hidden=true;
        chosenType = false;
        annual.replaceChildren();
        showCategories();
        groups = [];
        error.textContent = '';
        cancel.hidden = true;
        submit.disabled = true;
        baseline = values();
        form.dataset.dirty = 'false';
        if (!options.hidden) key = crypto.randomUUID();
      },
      { signal },
    );
    options.addEventListener('change', () => {
      if (saving || current.querySelector('[data-write-state=busy]')) {
        futureChoice.checked = !form.hidden;
        currentChoice.checked = form.hidden;
        return;
      }
      const future = futureChoice.checked;
      current.hidden = future;
      form.hidden = !future;
      version.hidden = future;
      const active = future ? form : current;
      active.querySelector<HTMLElement>('.sheet-body')!.scrollTop = 0;
      if (future) {
        const data = new FormData(current);
        name.value = String(data.get('contentName') ?? '');
        const changed =
          subject.value !== data.get('subjectId') || category.value !== (data.get('categoryId') ?? '');
        subject.value = String(data.get('subjectId') ?? '');
        showCategories();
        category.value = String(data.get('categoryId') ?? '');
        chosenType = current.dataset.operationTouched === 'true';
        if (chosenType) type.value = String(data.get('operationType') ?? '');
        syncType();
        match(changed ? null : annual.value);
        updateDirty();
      } else {
        monthLabel.textContent = currentLabel;
        for (const [key, control] of [
          ['contentName', name],
          ['subjectId', subject],
          ['categoryId', category],
        ] as const) {
          const target = current.elements.namedItem(key) as HTMLInputElement | HTMLSelectElement;
          if (target.value === control.value) continue;
          target.value = control.value;
          target.dispatchEvent(
            new Event(target.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }),
          );
        }
        if (chosenType) {
          const target = current.elements.namedItem('operationType') as HTMLSelectElement;
          if (target.value !== type.value || current.dataset.operationTouched !== 'true') {
            target.value = type.value;
            target.dispatchEvent(new Event('change', { bubbles: true }));
          }
        }
      }
      if (!matchMedia('(prefers-reduced-motion:reduce)').matches)
        active.animate([{ opacity: 0.55 }, { opacity: 1 }], { duration: 130, easing: 'ease-out' });
    });
  }
  form.addEventListener('input', updateDirty);
  subject.addEventListener('change', () => {
    showCategories();
    syncType();
    match();
    updateDirty();
  });
  type.addEventListener('change', () => {
    chosenType = true;
    updateDirty();
  });
  category.addEventListener('change', () => {
    syncType();
    match();
    updateDirty();
  });
  day.addEventListener('change', () => void refresh());
  document.addEventListener(
    'click',
    (e) => {
      const trigger = (e.target as Element).closest<HTMLElement>('[data-book-day],[data-open-booking]');
      if (!trigger || sheet?.open) return;
      entry = records.find((b) => b.id === trigger.dataset.openBooking);
      if (!entry && (confirmed || !trigger.dataset.bookDay || permissions['schedule.create'] === 'disabled'))
        return;
      if (!sheet && entry && permissions['schedule.create'] !== 'disabled') {
        key = entry.id;
        document.dispatchEvent(new CustomEvent('business:convert-booking', { detail: entry }));
        return;
      }
      if (!sheet) return;
      form.reset();reasonField.hidden=true;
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
      chosenType = !!entry?.operationType;
      type.value = entry?.operationType ?? '';
      syncType();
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
    const reasonInput=action?current.querySelector<HTMLTextAreaElement>('[name=monthlyPlanReason]')!:reason;
    if(entry&&(release||day.value!==entry.publishOn)&&!reasonInput.value.trim()){
      if(action){
        reasonInput.closest<HTMLElement>('.field')!.hidden=false;
        reasonInput.placeholder='请先说明为什么取消这次提前排期。';
        reasonInput.focus();return;
      }
      reasonField.hidden=false;reason.focus();error.textContent='请填写原因后再'+(release?'取消提前排期。':'保存。');return
    }
    if (
      release &&
      !(await businessConfirm('取消「' + entry?.title + '」的约定日期并释放名额？', {
        title: '取消提前排期',
        confirmLabel: '取消提前排期',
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
      revision: entry?.revision ?? -1, reason:reasonInput.value.trim(),
      ...(release
        ? { action: 'cancel' }
        : {
            action: 'save',
            title: name.value.trim(),
            publishOn: day.value,
            subjectId: subject.value,
            categoryId: category.value,
            operationType: type.value,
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
        error.textContent = data.message || '提前排期未保存，请核对后重试。';
        return;
      }
      const target = new URL(location.href);
      target.searchParams.set('month', (release ? entry!.publishOn : day.value).slice(0, 7));
      target.searchParams.set('display', 'calendar');
      if (!sheet) {
        target.searchParams.set('view', 'schedule');
        for (const filter of ['status', 'promotion', 'editReview']) target.searchParams.delete(filter);
        target.hash = '';
        current.dataset.dirty = 'false';
      }
      target.searchParams.delete('row');
      feedback.saved(response.status === 202 ? '已提交' : release ? '已取消' : '已保存');
      nextReceipt(
        response.status === 202 ? '已提交审核' : release ? '已取消提前排期' : '已提前排期',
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
    if (form.hidden || !loaded || saving || submit.disabled) return;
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
