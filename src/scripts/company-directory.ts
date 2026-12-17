import { companyForm } from './company-form';
import { businessConfirm } from './business-dialog';
import { accessForJobs, accessLabels, currentAccess, departmentsOf, type Person, type Job } from '../data/company';

const directory = document.querySelector<HTMLElement>('[data-directory]');
if (directory) initialize(directory);

function initialize(root: HTMLElement) {
  const people: Person[] = JSON.parse(root.querySelector('[data-people]')!.textContent!);
  const rows = [...root.querySelectorAll<HTMLTableRowElement>('[data-person]')];
  const search = root.querySelector<HTMLInputElement>('[data-search]')!;
  const department = root.querySelector<HTMLSelectElement>('[data-department-filter]')!;
  const job = root.querySelector<HTMLSelectElement>('[data-job-filter]')!;
  const status = root.querySelector<HTMLSelectElement>('[data-status-filter]')!;
  function filter() {
    let count = 0;
    const term = search.value.trim().toLowerCase();
    rows.forEach((row, index) => {
      const p = people[index];
      const flags = [
        p.active ? 'active' : 'left',
        !p.account ? 'none' : p.account.enabled ? 'enabled' : 'disabled',
        p.confirmed ? '' : 'review',
      ];
      const visible =
        (!term || [p.name, p.account?.username].some((text) => text?.toLowerCase().includes(term))) &&
        (!department.value || departmentsOf(p.jobs).some((d) => d === department.value)) &&
        (!job.value || (job.value === 'executive' ? p.executive : p.jobs.some((j) => j === job.value))) &&
        (!status.value || flags.includes(status.value));
      row.hidden = !visible;
      if (visible) count++;
    });
    root.querySelector('[data-count]')!.textContent = count + ' 人';
    root.querySelector<HTMLElement>('[data-empty]')!.hidden = count !== 0;
  }
  const controls = [search, department, job, status];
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
    const account = people[rows.indexOf(row)]?.account;
    if (!account) return;
    account.username = row.dataset.accountUsername!;
    account.enabled = row.querySelector<HTMLButtonElement>('[data-account-action=status]')!.dataset.enabled === 'true';
    filter();
  });

  let selected: Person | undefined;
  let recordId: string;
  let opening: Person;
  const account = companyForm('open-account', async () => ({
    url: '/api/admin/accounts',
    body: { personId: opening.id, revision: opening.revision, ...Object.fromEntries(new FormData(account.form)) },
  }));
  const editor = companyForm('person-editor', savePerson);
  const form = editor.form;
  const field = (key: string) => form.elements.namedItem(key) as HTMLInputElement;
  const jobs = () => new FormData(form).getAll('jobs') as Job[];
  const before = () =>
    selected?.account
      ? accessLabels(currentAccess(selected, selected.account.role)).join('、') || '暂无工作台权限'
      : '未开户';
  const after = () =>
    accessLabels(accessForJobs(jobs(), selected?.executive, selected?.legacySales)).join('、') || '暂无工作台权限';
  const leaving = () => field('status').value === 'left';
  function preview() {
    root.querySelector('[data-current]')!.textContent = selected?.account ? '当前授权 · ' + before() : '';
    root.querySelector('[data-projected]')!.textContent = leaving()
      ? '离职后停用账号并撤销全部登录。'
      : (selected?.account ? '任职确认后 · ' : '开户后 · ') + after();
    const permissionLink = root.querySelector<HTMLAnchorElement>('[data-permission-link]')!;
    permissionLink.hidden = !(selected?.account && currentAccess(selected, selected.account.role).content === 'member');
    if (!permissionLink.hidden)
      permissionLink.href = '/business/settings?view=permissions&account=' + encodeURIComponent(selected!.userId!);
  }
  function edit(person?: Person) {
    selected = person;
    recordId = person?.id ?? crypto.randomUUID();
    form.reset();
    field('name').value = person?.name ?? '';
    field('grade').value = person?.grade ?? '';
    field('status').value = person?.active === false ? 'left' : 'active';
    field('status').disabled = !!person?.executive;
    field('notes').value = person?.notes ?? '';
    for (const input of form.querySelectorAll<HTMLInputElement>('[name=jobs]'))
      input.checked = !!person?.jobs.includes(input.value as Job);
    form.querySelector<HTMLElement>('[data-executive]')!.hidden = !person?.executive;
    form.querySelector('h2')!.textContent = !person
      ? '新增人员'
      : person.confirmed
        ? '编辑人员与任职'
        : '核对任职与权限';
    form.querySelector('button[type=submit]')!.textContent = person && !person.confirmed ? '确认任职' : '保存';
    preview();
    editor.open();
  }
  async function savePerson() {
    const values = {
      id: recordId,
      name: field('name').value.trim(),
      jobs: jobs(),
      grade: field('grade').value || null,
      notes: field('notes').value,
      active: !leaving(),
    };
    if (!selected) return { url: '/api/company', body: { kind: 'create', ...values } };
    const person = selected;
    const assignmentChanged = jobs().slice().sort().join() !== person.jobs.slice().sort().join();
    if (person.account && (!person.confirmed || assignmentChanged || (person.active && leaving()))) {
      const detail = leaving()
        ? '将停用账号并撤销全部登录。'
        : '当前为「' + before() + '」，保存后为「' + after() + '」。' + (person.executive ? '' : '该账号需重新登录。');
      if (
        !(await businessConfirm(detail, {
          title: '确认 ' + person.name + ' 的任职',
          confirmLabel: '确认并保存',
          cancelLabel: '继续编辑',
        }))
      )
        return;
    }
    return { url: '/api/company', body: { kind: 'update', ...values, revision: person.revision, confirmAccess: true } };
  }
  form.addEventListener('change', preview);
  root.querySelector<HTMLButtonElement>('[data-new]')!.onclick = () => edit();
  rows.forEach((row, index) => {
    const person = people[index];
    row.querySelector<HTMLButtonElement>('[data-edit-person]')!.onclick = () => edit(person);
    const button = row.querySelector<HTMLButtonElement>('[data-open-account]');
    if (button)
      button.onclick = () => {
        opening = person;
        account.form.reset();
        account.form.querySelector('[data-account-summary]')!.textContent =
          person.name + ' · ' + accessLabels(accessForJobs(person.jobs)).join('、');
        account.open();
      };
    const menu = row.querySelector<HTMLElement>('[popover]');
    menu?.addEventListener('beforetoggle', (event) => {
      if ((event as ToggleEvent).newState !== 'open') return;
      const anchor = row.querySelector('[popovertarget]')!.getBoundingClientRect();
      menu.style.left = Math.max(8, Math.min(innerWidth - 200, anchor.right - 180)) + 'px';
      menu.style.top = Math.max(8, Math.min(innerHeight - 238, anchor.bottom + 6)) + 'px';
    });
    menu?.addEventListener('click', () => menu.hidePopover());
  });
}
