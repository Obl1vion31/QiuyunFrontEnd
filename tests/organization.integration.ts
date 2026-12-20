import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { eq, inArray } from 'drizzle-orm';
import { startPostgresFixture } from './postgres.fixture';
import { organizationAccounts, seedOrganization } from './organization.fixture';
import { authUser, authAccount, organizationPerson, organizationPosition, operationsAccountPermission } from '../src/db/schema';
import { accessForJobs, companyPositions, manager, relations } from '../src/data/company';
import { readOrganization } from '../src/db/organization';
const f = await startPostgresFixture({
  accounts: organizationAccounts,
  overviewUsers: organizationAccounts.slice(0, 2).map((u) => u.username),
  entry: process.env.ORG_ENTRY,
});
const { db, baseURL } = f;
try {
  const original = async () => ({
    users: await db.select().from(authUser),
    credentials: await db.select().from(authAccount),
  });
  const before = await original();
  await seedOrganization(db);
  assert.deepEqual(await original(), before);
  const updatedRoles = await db.select().from(organizationPosition)
    .where(inArray(organizationPosition.key, ['mathLead', 'academicAffairs']));
  assert.equal(updatedRoles.length, 2);
  for (const row of updatedRoles) assert.match(row.collaboration, /中端主管/);
  assert.equal(companyPositions.length, 20);
  assert.deepEqual(
    (await db.select({ key: organizationPosition.key }).from(organizationPosition)).map(r => r.key).sort(),
    [...companyPositions].sort(),
  );
  const support = ['hrDirector', 'recruiter', 'itDirector', 'itDeveloper', 'itOperations'] as const;
  assert.deepEqual(accessForJobs([...support]), accessForJobs([]));
  assert.deepEqual(accessForJobs([...support, 'firstSales']), accessForJobs(['firstSales']));
  assert.equal(manager.mathLead, 'deliveryAdmin');
  assert.equal(manager.academicAffairs, 'deliveryAdmin');
  assert.equal(accessForJobs(['academicAffairs']).delivery, null);
  assert.equal(relations.report.length, 21);
  assert.ok(relations.assign.some(([from,to]) => from === 'deliveryAdmin' && to === 'academicAffairs'));
  const workspace = await readOrganization(db);
  assert.equal(workspace.members.length, 3);
  assert.deepEqual(workspace.members.find((m) => m.name === organizationAccounts[2].name)?.positions, [
    'media',
    'design',
    'touchpoint',
  ]);
  const login = async (account: { username: string; password: string }) => {
    const response = await fetch(baseURL + '/api/auth/sign-in/username', {
      method: 'POST',
      headers: { Origin: baseURL, 'Content-Type': 'application/json' },
      body: JSON.stringify(account),
    });
    assert.equal(response.status, 200);
    return response.headers
      .getSetCookie()
      .map((v) => v.split(';')[0])
      .join('; ');
  };
  const get = (cookie: string, path: string) => fetch(baseURL + path, { headers: { cookie }, redirect: 'manual' });
  const submit = (cookie: string, body: unknown, path = '/api/company', method = 'POST', origin = baseURL) =>
    fetch(baseURL + path, {
      method,
      headers: { cookie, Origin: origin, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  const [admin, second, employee] = await Promise.all(organizationAccounts.map(login));
  assert.equal((await get('', '/organization')).status, 302);
  assert.equal((await get('', '/api/organization')).status, 401);
  for (const cookie of [admin, second, employee]) {
    const html = await (await get(cookie, '/')).text();
    assert.equal(html.includes('qiuyun-glass-cloud'), cookie !== employee);
    assert.equal((await get(cookie, '/business/overview/manage')).status, cookie === employee ? 403 : 200);
  }
  for (const key of support) {
    const [position] = await db.select().from(organizationPosition).where(eq(organizationPosition.key, key));
    const { responsibilities, deliverables, collaboration, references } = position;
    const expected = { responsibilities, deliverables, collaboration, references };
    const edit = { kind: 'position', key, expected, ...expected, responsibilities: responsibilities + '（隔离核对）' };
    assert.equal((await submit(employee, edit)).status, 403);
    assert.equal((await submit(admin, edit)).status, 200);
    const [saved] = await db.select().from(organizationPosition).where(eq(organizationPosition.key, key));
    assert.deepEqual(saved, { ...position, responsibilities: edit.responsibilities });
    assert.equal((await submit(second, edit)).status, 409);
  }
  const [existing] = await db
    .select()
    .from(organizationPerson)
    .where(eq(organizationPerson.name, organizationAccounts[2].name));
  assert.equal(existing.confirmed, false);
  assert.equal((await submit(employee, {})).status, 403);
  assert.equal((await submit(admin, {}, '/api/company', 'POST', 'https://unrelated.example')).status, 403);
  await db
    .insert(operationsAccountPermission)
    .values({ userId: existing.userId!, operation: 'schedule.create', mode: 'disabled' });
  const special = () =>
    db.select().from(operationsAccountPermission).where(eq(operationsAccountPermission.userId, existing.userId!));
  const grants = await special();
  const confirm = {
    kind: 'update',
    id: existing.id,
    revision: existing.revision,
    active: existing.active,
    name: existing.name,
    jobs: existing.jobs,
    grade: existing.grade,
    notes: existing.notes,
    confirmAccess: true,
  };
  assert.equal((await submit(admin, confirm)).status, 200);
  assert.equal((await get(employee, '/organization')).status, 200);
  assert.deepEqual(await special(), grants);
  assert.equal((await submit(second, confirm)).status, 409);
  const create = {
    kind: 'create',
    id: randomUUID(),
    name: '隔离数学教师',
    grade: '特级教师',
    jobs: ['teacher'],
    active: true,
    notes: '仅供总台',
  };
  assert.equal((await submit(admin, create)).status, 200);
  const technical = { ...create, id: randomUUID(), name: '隔离技术岗位', grade: null, jobs: ['itDeveloper', 'itOperations'] };
  assert.equal((await submit(admin, technical)).status, 200);
  assert.equal((await submit(admin, { personId: technical.id, revision: 1, username: 'tech_isolated', password: 'test-technical-account' }, '/api/admin/accounts')).status, 422);
  const personId = create.id;
  const credentials = { username: 'isolated_sales', password: 'fixture-person-only' };
  const signup = (revision: number) => submit(admin, { personId, revision, ...credentials }, '/api/admin/accounts');
  assert.equal((await signup(1)).status, 422);
  const update = { ...create, kind: 'update', revision: 1, confirmAccess: true, jobs: ['firstSales', 'teacher'] };
  const edits = await Promise.all([submit(admin, update), submit(second, update)]);
  assert.deepEqual(edits.map((r) => r.status).sort(), [200, 409]);
  const opens = await Promise.all([signup(2), signup(2)]);
  assert.deepEqual(opens.map((r) => r.status).sort(), [201, 409]);
  const cookie = await login(credentials);
  const sales = await get(cookie, '/business/sales/organization');
  assert.equal(sales.status, 200);
  assert.doesNotMatch(await sales.text(), /仅供总台|特级教师|测试运营同事/);
  for (const path of ['/api/organization', '/api/sales-source-posts', '/api/performance'])
    assert.equal((await get(cookie, path)).status, 403);
  assert.equal((await get(cookie, '/business/delivery/organization')).status, 303);
  const reassign = (jobs: string[], revision: number, active = true) =>
    submit(admin, { ...update, jobs, revision, active });
  assert.equal((await reassign(['salesAdmin', 'mathLead', 'researchLead'], 3)).status, 200);
  assert.equal((await get(cookie, '/business/sales/organization')).status, 302);
  const dual = await login(credentials);
  assert.equal((await get(dual, '/business/delivery/organization')).status, 200);
  assert.equal((await get(dual, '/business/sales')).status, 403);
  assert.equal((await get(dual, '/api/sales-source-posts')).status, 403);
  assert.equal((await get(admin, '/business/sales')).status, 200);
  assert.match(await (await get(dual, '/business/sales/organization')).text(), /编辑职责/);
  assert.equal((await reassign(['supervisor'], 4)).status, 200);
  const front = await login(credentials);
  assert.equal((await get(front, '/business/settings?view=business')).status, 200);
  assert.equal((await get(front, '/business/overview/manage')).status, 403);
  assert.equal((await get(front, '/api/sales-source-posts')).status, 403);
  assert.equal((await submit(front, {}, '/api/admin/accounts')).status, 403);
  assert.equal(
    (
      await submit(
        front,
        { kind: 'member', userId: existing.userId, positions: ['supervisor'] },
        '/api/organization',
        'PATCH',
      )
    ).status,
    422,
  );
  assert.equal((await reassign(['teacher'], 5, false)).status, 200);
  const [left] = await db.select().from(organizationPerson).where(eq(organizationPerson.id, personId));
  const [account] = await db.select().from(authUser).where(eq(authUser.id, left.userId!));
  assert.equal(account.enabled, false);
  assert.equal((await get(front, '/api/organization')).status, 401);
  assert.equal(
    (
      await submit(
        admin,
        { action: 'status', enabled: true, expectedUpdatedAt: account.updatedAt.toISOString() },
        '/api/admin/accounts/' + account.id,
        'PATCH',
      )
    ).status,
    422,
  );
  console.log(
    'PASS: 0051 → 0068、身份与凭据保持、旧权限、无账号教师、并发确认和开户、跨部门兼任、独立管理员、离职撤权',
  );
} catch (error) {
  console.error(f.logs().slice(-1400));
  throw error;
} finally {
  await f.stop();
}
