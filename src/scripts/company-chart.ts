import { companyForm } from './company-form';
import { jobNames, type JobDetail } from '../data/company';

const chart = document.querySelector<HTMLElement>('[data-company-chart]');
if (chart) {
  for (const button of chart.querySelectorAll<HTMLButtonElement>('[data-job]')) {
    button.onclick = () => {
      const job = button.dataset.job!;
      chart
        .querySelectorAll<HTMLElement>('[data-job]')
        .forEach((b) => b.setAttribute('aria-pressed', String(b === button)));
      chart
        .querySelectorAll<HTMLElement>('[data-detail]')
        .forEach((panel) => (panel.hidden = panel.dataset.detail !== job));
      const url = new URL(location.href);
      url.searchParams.set('job', job);
      history.replaceState(history.state, '', url);
      if (matchMedia('(max-width: 850px)').matches)
        chart.querySelector('.company-detail')?.scrollIntoView({ block: 'start' });
    };
  }
  const source = chart.querySelector('[data-job-data]');
  if (source) setupEditor(chart, JSON.parse(source.textContent!));
}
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
