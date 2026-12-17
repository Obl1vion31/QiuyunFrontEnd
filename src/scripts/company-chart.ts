import { companyForm } from './company-form';
import { isDepartment, jobNames, type JobDetail } from '../data/company';

import { closeBusinessDialog } from './business-dialog';

function initializeChart() {
  const chart = document.querySelector<HTMLElement>('[data-company-chart]');
  if (!chart || chart.dataset.ready) return;
  chart.dataset.ready = 'true';
  const detail = chart.querySelector<HTMLDialogElement>('#job-detail')!;
  const url = new URL(location.href);
  const modeButtons = document.querySelectorAll<HTMLButtonElement>('[data-chart-mode]');
  const teamButtons = chart.querySelectorAll<HTMLButtonElement>('[data-group]');
  const selected = url.searchParams.get('group') || '';
  let group = chart.dataset.department || (isDepartment(selected) ? selected : 'all');
  let career = !chart.dataset.department && url.searchParams.get('mode') === 'career';
  const remember = () => {
    if (chart.isConnected) history.replaceState(history.state, '', url);
  };
  const display = () => {
    modeButtons.forEach((b) =>
      b.setAttribute('aria-pressed', String(b.dataset.chartMode === (career ? 'career' : 'tree'))),
    );
    teamButtons.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.group === group)));
    chart.dataset.shown = group;
    chart.querySelector<HTMLElement>('[data-tree]')!.hidden = career;
    const paths = chart.querySelector<HTMLElement>('[data-careers]');
    if (paths) paths.hidden = !career;
    for (const team of chart.querySelectorAll<HTMLElement>('[data-team],[data-career]')) {
      team.hidden =
        group === 'all' ? team.dataset.career === 'content' : (team.dataset.team ?? team.dataset.career) !== group;
    }
    if (!chart.dataset.department) {
      if (career) url.searchParams.set('mode', 'career');
      else url.searchParams.delete('mode');
      if (group !== 'all') url.searchParams.set('group', group);
      else url.searchParams.delete('group');
      remember();
    }
  };
  modeButtons.forEach(
    (b) =>
      (b.onclick = () => {
        career = b.dataset.chartMode === 'career';
        display();
      }),
  );
  teamButtons.forEach(
    (b) =>
      (b.onclick = () => {
        group = b.dataset.group!;
        display();
      }),
  );
  chart.querySelector<HTMLButtonElement>('[data-show-tree]')?.addEventListener('click', () => {
    career = false;
    display();
    modeButtons[0]?.focus();
  });
  display();
  for (const button of chart.querySelectorAll<HTMLButtonElement>('[data-job]')) {
    const key = button.dataset.job!;
    button.onclick = () => {
      chart
        .querySelectorAll<HTMLElement>('[data-detail]')
        .forEach((panel) => (panel.hidden = panel.dataset.detail !== key));
      url.searchParams.set('job', key);
      remember();
      detail.showModal();
      detail.querySelector('.sheet-body')?.scrollTo(0, 0);
    };
    if (!career && key === url.searchParams.get('job') && !button.closest('[hidden]')) button.click();
  }
  detail.querySelector<HTMLButtonElement>('[data-close-job]')!.onclick = () => void closeBusinessDialog(detail);
  detail.addEventListener('close', () => {
    url.searchParams.delete('job');
    remember();
  });
  const source = chart.querySelector('[data-job-data]');
  if (source) setupEditor(chart, JSON.parse(source.textContent!));
}
initializeChart();
document.addEventListener('astro:page-load', initializeChart);

function setupEditor(root: HTMLElement, positions: JobDetail[]) {
  let current: JobDetail;
  const { form, open } = companyForm('job-editor', async () => {
    const { key, ...expected } = current;
    const data = new FormData(form);
    data.delete('label');
    data.delete('url');
    const references = [...links.querySelectorAll('.company-reference')].map((row) => {
      const [label, url] = row.querySelectorAll('input');
      return { label: label.value, url: url.value };
    });
    return {
      url: root.dataset.department ? '/api/department-position' : '/api/company',
      body: { kind: 'position', key, expected, ...Object.fromEntries(data), references },
    };
  });
  const links = form.querySelector<HTMLElement>('[data-links]')!;
  const addButton = form.querySelector<HTMLButtonElement>('[data-add-link]')!;
  function add(label = '', url = '') {
    const node = form
      .querySelector<HTMLTemplateElement>('[data-link-row]')!
      .content.firstElementChild!.cloneNode(true) as HTMLElement;
    const fields = node.querySelectorAll('input');
    fields[0].value = label;
    fields[1].value = url;
    fields[0].name = 'label';
    fields[1].name = 'url';
    node.querySelector('button')!.onclick = () => {
      node.remove();
      addButton.disabled = false;
      form.dispatchEvent(new Event('input'));
    };
    links.append(node);
    addButton.disabled = links.childElementCount >= 8;
  }
  addButton.onclick = () => {
    add();
    links.lastElementChild?.querySelector('input')?.focus();
  };
  root.querySelectorAll<HTMLButtonElement>('[data-edit-job]').forEach(
    (button) =>
      (button.onclick = () => {
        current = positions.find((p) => p.key === button.dataset.editJob)!;
        form.querySelector('h2')!.textContent = '编辑' + jobNames[current.key] + '职责';
        for (const key of ['responsibilities', 'deliverables', 'collaboration'] as const) {
          (form.elements.namedItem(key) as HTMLTextAreaElement).value = current[key];
        }
        links.replaceChildren();
        addButton.disabled = false;
        current.references.forEach((ref) => add(ref.label, ref.url));
        open();
      }),
  );
}
