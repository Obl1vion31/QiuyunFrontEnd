import { companyForm } from './company-form';
import { businessConfirm } from './business-dialog';
import {
  accessForJobs,
  accessLabels,
  currentAccess,
  departmentsOf,
  departmentKeys,
  departmentPositions,
  isDepartment,
  type Department,
  type Person,
  type Job,
} from '../data/company';

function boot() {
  const directory = document.querySelector<HTMLElement>('[data-directory]');
  if (!directory || directory.dataset.ready) return;
  directory.dataset.ready = 'true';
  initialize(directory);
}
document.addEventListener('astro:page-load', boot);
boot();

function initialize(root: HTMLElement) {
  const people: Person[] = JSON.parse(root.querySelector('[data-people]')!.textContent!);
  const accounts = root.dataset.view === 'accounts';
  const listed = accounts ? people.filter((p) => p.account) : people;
  const rows = [...root.querySelectorAll<HTMLTableRowElement>('[data-person]')];
  const search = root.querySelector<HTMLInputElement>('[data-search]')!;
  const department = root.querySelector<HTMLSelectElement>('[data-department-filter]')!;
  const job = root.querySelector<HTMLSelectElement>('[data-job-filter]')!;
  const status = root.querySelector<HTMLSelectElement>('[data-status-filter]')!;
  function filter() {
    let count = 0;
    const term = search.value.trim().toLowerCase();
    rows.forEach((row, index) => {
      const p = listed[index];
      const flags = [
        p.active ? 'active' : 'left',
        !p.account ? 'none' : p.account.enabled ? 'enabled' : 'disabled',
        p.confirmed ? '' : 'review',
      ];
      const visible =
        (!term || [p.name, p.account?.username].some((text) => text?.toLowerCase().includes(term))) &&
        (!department.value || departmentsOf(p.jobs).some((d) => d === department.value)) &&
        (!job?.value || (job.value === 'executive' ? p.executive : p.jobs.some((j) => j === job.value))) &&
        (!status.value || flags.includes(status.value));
      row.hidden = !visible;
      if (visible) count++;
    });
    root.querySelector('[data-count]')!.textContent = count + ' 人';
    root.querySelector<HTMLElement>('[data-empty]')!.hidden = count !== 0;
  }
  const controls = [search, department, ...(job ? [job] : []), status];
  const prior = history.state?.directoryFilters;
  controls.forEach((control, i) => {
    if (prior?.[i]) control.value = prior[i];
    control.oninput = () => {
      history.replaceState({ ...history.state, directoryFilters: controls.map((c) => c.value) }, '');
      filter();
    };
  });
  filter();
  root.addEventListener('company:account-updated', (event) => {
    const row = (event.target as HTMLElement).closest('tr')!;
    const account = listed[rows.indexOf(row)]?.account;
    if (!account) return;
    account.username = row.dataset.accountUsername!;
    account.enabled = row.querySelector<HTMLButtonElement>('[data-account-action=status]')!.dataset.enabled === 'true';
    filter();
  });

  const create = document.querySelector<HTMLButtonElement>('[data-new]')!;
  const account = companyForm('open-account', async () => {
    const p = people.find((p) => p.id === choice?.value);
    if (!p) return;
    return {
      url: '/api/admin/accounts',
      body: { ...Object.fromEntries(new FormData(account.form)), revision: p.revision },
    };
  });
  const choice = account.form.querySelector<HTMLSelectElement>('select');
  function showEligibility() {
    const p = people.find((p) => p.id === choice?.value);
    const summary = account.form.querySelector<HTMLElement>('[data-account-summary]');
    if (summary) summary.textContent = p ? '开通后可使用' + accessLabels(accessForJobs(p.jobs)).join('、') : '';
  }
  choice?.addEventListener('change', showEligibility);
  function openAccount(id = '') {
    account.form.reset();
    if (choice) choice.value = id;
    showEligibility();
    account.open();
    if (!id) choice?.focus();
  }
  if (accounts) create.onclick = () => openAccount();
  else {
    const edit = setupPersonEditor(department);
    create.onclick = () => edit('create');
    rows.forEach((row, i) => {
      row.querySelector<HTMLButtonElement>('[data-profile]')!.onclick = () => edit('profile', people[i]);
      row.querySelector<HTMLButtonElement>('[data-edit-person]')!.onclick = () => edit('jobs', people[i]);
      const open = row.querySelector<HTMLButtonElement>('[data-open-account]');
      if (open) open.onclick = () => openAccount(people[i].id);
    });
    const pending = history.state?.openAccount;
    if (pending && choice) {
      history.replaceState({ ...history.state, openAccount: undefined }, '');
      if ([...choice.options].some((o) => o.value === pending)) openAccount(pending);
    }
  }
  rows.forEach((row) => {
    const menu = row.querySelector<HTMLElement>('[popover]');
    menu?.addEventListener('toggle', () => {
      if (!menu.matches(':popover-open')) return;
      const anchor = row.querySelector('[popovertarget]')!.getBoundingClientRect();
      menu.style.left = Math.max(8, Math.min(innerWidth - 8, anchor.right) - menu.offsetWidth) + 'px';
      const below = anchor.bottom + menu.offsetHeight + 12 < innerHeight;
      menu.style.top = Math.max(8, below ? anchor.bottom + 6 : anchor.top - menu.offsetHeight - 6) + 'px';
    });
    menu?.addEventListener('click', () => menu.hidePopover());
  });
}

function setupPersonEditor(department: HTMLSelectElement) {
  let selected: Person | undefined, recordId: string;
  let mode: 'create' | 'jobs' | 'profile';
  let activeDept: Department;
  const editor = companyForm('person-editor', savePerson);
  const form = editor.form;
  const field = (key: string) => form.elements.namedItem(key) as HTMLInputElement;
  const part = (key: string) => form.querySelector<HTMLElement>('[data-' + key + ']')!;
  const submit = form.querySelector<HTMLButtonElement>('button[type=submit]')!;
  const jobs = () => new FormData(form).getAll('jobs') as Job[];
  const summary = (values: Job[]) =>
    accessLabels(accessForJobs(values, selected?.executive, selected?.legacySales)).join('、') || '暂无可用工作台';
  const current = (p: Person) =>
    p.account ? accessLabels(currentAccess(p, p.account.role)).join('、') || '暂无可用工作台' : '未开户';
  const assignmentChanged = () => jobs().sort().join() !== selected?.jobs.slice().sort().join();
  function preview() {
    const roles = jobs();
    const p = selected;
    for (const key of departmentKeys) {
      const tab = part('dept=' + key);
      const count = departmentPositions[key].filter((job) => roles.includes(job)).length;
      tab.querySelector('span')!.textContent = count ? String(count) : '';
      tab.setAttribute('aria-pressed', String(key === activeDept));
      part('jobs-for=' + key).hidden = key !== activeDept;
    }
    part('grade').hidden = activeDept !== 'delivery' || !roles.includes('teacher');
    const access = accessForJobs(roles, p?.executive, p?.legacySales);
    const canOpen = accessLabels(access).length > 0;
    part('continue').hidden = mode !== 'create' || !canOpen;
    if (!canOpen) field('continue').checked = false;
    part('count-jobs').textContent = '已选 ' + roles.length + ' 个岗位';
    const projected = summary(roles);
    let explanation: string;
    if (!p?.account) explanation = canOpen ? '开户后可使用' + projected : '仅建立人员档案，无需开户。';
    else if (p.executive) explanation = '总管理员可使用全部工作台。';
    else if (!p.active || !p.account.enabled) explanation = '账号已停用，调整任职不会恢复登录。';
    else if (current(p) === projected) explanation = canOpen ? '可使用' + projected : '暂无可用工作台。';
    else
      explanation = '当前 · ' + current(p) + '\n保存后' + (canOpen ? '可使用' + projected : '将无法进入任何工作台。');
    part('projected').textContent = explanation;
    const notice = part('employment-notice');
    notice.hidden = mode !== 'profile' || !p?.account || p.active === (field('status').value === 'active');
    notice.textContent =
      field('status').value === 'left'
        ? '离职后将停用账号，并退出所有设备。'
        : '恢复在职后，仍需在账号管理中恢复登录。';
    const changed =
      mode === 'jobs'
        ? !p?.confirmed || assignmentChanged() || field('grade').value !== (p.grade ?? '')
        : mode === 'create' ||
          field('name').value.trim() !== p?.name ||
          field('notes').value.trim() !== p?.notes ||
          p?.active !== (field('status').value === 'active');
    submit.disabled = !changed;
  }
  form.addEventListener('input', preview);
  form.addEventListener('change', preview);
  for (const key of departmentKeys)
    part('dept=' + key).onclick = () => {
      activeDept = key;
      preview();
    };
  function edit(kind: typeof mode, p?: Person) {
    mode = kind;
    selected = p;
    recordId = p?.id ?? crypto.randomUUID();
    form.reset();
    const profile = kind === 'profile',
      creating = kind === 'create';
    const dept = department.value;
    const assigned = departmentsOf(p?.jobs ?? []);
    activeDept = isDepartment(dept) && (!p || assigned.includes(dept)) ? dept : (assigned[0] ?? 'content');
    field('name').value = p?.name ?? '';
    field('name').disabled = kind === 'jobs';
    field('grade').value = p?.grade ?? '';
    field('notes').value = p?.notes ?? '';
    field('status').value = p?.active === false ? 'left' : 'active';
    field('status').disabled = !profile || !!p?.executive;
    part('profile-fields').hidden = kind === 'jobs';
    part('employment').hidden = !profile;
    part('notes').hidden = !profile;
    part('assignments').hidden = profile;
    const identity = part('identity');
    identity.hidden = kind !== 'jobs';
    if (p) {
      identity.querySelector('.initials')!.textContent = p.name
        .split(/\s+/)
        .map((w) => w[0])
        .join('')
        .slice(0, 2)
        .toUpperCase();
      identity.querySelector('strong')!.textContent = p.name;
      const status = identity.querySelector<HTMLElement>('.person-status')!;
      status.textContent = p.active ? '在职' : '已离职';
      status.dataset.enabled = String(p.active);
    }
    for (const box of form.querySelectorAll<HTMLInputElement>('[name=jobs]'))
      box.checked = !!p?.jobs.includes(box.value as Job);
    form.querySelector('h2')!.textContent = creating
      ? '新增人员'
      : profile
        ? '编辑资料'
        : p?.confirmed
          ? '调整任职'
          : '核对任职';
    submit.textContent = creating ? '保存人员' : profile ? '保存资料' : p?.confirmed ? '保存任职' : '确认任职';
    preview();
    editor.open();
    if (kind === 'jobs') part('dept=' + activeDept).focus({ preventScroll: true });
  }
  async function savePerson() {
    const p = selected;
    const values = {
      id: recordId,
      name: field('name').value.trim(),
      jobs: mode === 'profile' ? p!.jobs : jobs(),
      grade: mode === 'profile' ? p!.grade : jobs().includes('teacher') ? field('grade').value || null : null,
      notes: field('notes').value,
      active: field('status').value === 'active',
    };
    if (!p)
      return {
        url: '/api/company',
        body: { kind: 'create', ...values },
        afterSave() {
          history.replaceState(
            { ...history.state, directoryFilters: [], openAccount: field('continue').checked ? recordId : undefined },
            '',
          );
        },
      };
    const leaving = p.active && !values.active;
    if (p.account && (leaving || (mode === 'jobs' && (!p.confirmed || assignmentChanged())))) {
      const next = summary(values.jobs);
      const same = current(p) === next;
      const detail = leaving
        ? '账号将停用，所有设备会退出登录。'
        : (same ? '可用工作台保持不变。' : '原有访问为「' + current(p) + '」，调整后为「' + next + '」。') +
          (!p.executive && p.account.enabled && (!same || assignmentChanged()) ? '该账号需要重新登录。' : '');
      if (
        !(await businessConfirm(detail, {
          title: leaving ? '确认 ' + p.name + ' 离职？' : '确认 ' + p.name + ' 的任职',
          confirmLabel: '确认并保存',
          cancelLabel: '继续编辑',
        }))
      )
        return;
    }
    return {
      url: '/api/company',
      body: { kind: 'update', ...values, revision: p.revision, confirmAccess: mode === 'jobs' },
    };
  }
  return edit;
}
