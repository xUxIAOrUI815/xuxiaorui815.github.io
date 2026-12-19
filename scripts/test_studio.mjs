import test from 'node:test';
import assert from 'node:assert/strict';
import { decodeArticle, encodeArticle, newArticle, validate } from '../studio/article.ts';
import { deployment, GitHub, planChanges, workingCopy } from '../studio/github.ts';

const now = '2026-12-19T09:34:00Z';
function article() {
  const copy = newArticle();
  copy.id = 'post-1';
  copy.meta.slug = 'other-address';
  copy.meta.title = '标题 "测试"';
  copy.meta.tags = ['一', '二'];
  copy.body = '## 标题\n\n正文';
  return copy;
}
const noUpload = () => assert.fail('unexpected upload');

test('TOML round-trip keeps fields, stable image filenames, date and public slug independent of directory', () => {
  const post = decodeArticle(
    'dir',
    "+++\ntitle='测试'\nslug='different'\ndate=2026-10-31T09:00:00+08:00\ndraft=false\nchatCover='p.png'\n+++\n\n![](p.png)\n",
  );
  const restored = decodeArticle('dir', encodeArticle({ ...post, base: { live: '1' } }, false, now));
  assert.deepEqual(restored.meta, post.meta);
  assert.equal(restored.body.trim(), post.body.trim());
  const copy = article();
  copy.meta.custom = { details: 'line 1\nline 2' };
  const published = decodeArticle(copy.id, encodeArticle(copy, false, now));
  assert.equal(published.meta.title, copy.meta.title);
  assert.equal(published.meta.slug, 'other-address');
  assert.equal(published.meta.date, now);
  assert.deepEqual({ ...published.meta.custom }, copy.meta.custom);
});

test('draft is outside Hugo and uses a new copy of live assets without uploading them again', async () => {
  const copy = article();
  copy.base.live = 'tree-old';
  copy.meta.chatCover = 'cover.webp';
  copy.images['cover.webp'] = { src: 'https://example.org/cover.webp', sha: 'cover-sha' };
  const catalog = new Map([[copy.id, { live: { tree: 'tree-old', article: copy } }]]);
  const changes = await planChanges(copy, false, catalog, noUpload, now);
  assert.deepEqual(
    changes.map((c) => c.path),
    ['drafts/post-1/index.md', 'drafts/post-1/cover.webp'],
  );
  assert.equal(changes[1].sha, 'cover-sha');
  const { meta } = decodeArticle(copy.id, changes[0].content);
  assert.equal(meta.draft, true);
  assert.equal(meta.studioBase, 'tree-old');
});

test('one publish moves the draft, copies only referenced images, and removes draft-only metadata', async () => {
  const copy = article();
  copy.base.draft = 'd1';
  const draft = decodeArticle(copy.id, encodeArticle(copy, true, now));
  draft.images['old.jpg'] = { src: 'url', sha: 'old' };
  const catalog = new Map([[copy.id, { draft: { tree: 'd1', article: draft } }]]);
  const edit = workingCopy(catalog.get(copy.id), 'draft');
  edit.images = {
    ...edit.images,
    'new.png': { src: 'data:image/png;base64,YQ==' },
    'unused.jpg': { src: 'unused' },
  };
  edit.body += '\n\n![](new.png)';
  const changes = await planChanges(
    edit,
    true,
    catalog,
    async (b) => {
      assert.equal(b, 'YQ==');
      return 'blob';
    },
    now,
  );
  assert.deepEqual(
    changes.map((c) => [c.path, c.sha]),
    [
      ['content/posts/post-1/index.md', undefined],
      ['content/posts/post-1/new.png', 'blob'],
      ['drafts/post-1/index.md', null],
      ['drafts/post-1/old.jpg', null],
    ],
  );
  const { meta } = decodeArticle(copy.id, changes[0].content);
  assert.equal(meta.draft, false);
  assert.equal(meta.studioBase, undefined);
  assert.equal(meta.studioUpdated, undefined);
});

test('another device updating a live post or draft blocks stale writes before uploading files', async () => {
  const post = article();
  const pair = {
    draft: { tree: 'draftA', article: { ...post, meta: { ...post.meta, studioBase: 'v1' } } },
    live: { tree: 'v2', article: post },
  };
  const copy = workingCopy(pair, 'draft');
  for (const publish of [false, true]) {
    await assert.rejects(planChanges(copy, publish, new Map([[post.id, pair]]), noUpload, now), /变化/);
    await assert.rejects(planChanges(copy, publish, new Map(), noUpload, now), /变化/);
  }
});

test('validation catches slug collisions, missing cover, bad slug and empty publication', async () => {
  const copy = article();
  const catalog = new Map([['different', { live: { tree: 'abc', article: copy } }]]);
  await assert.rejects(planChanges(copy, true, catalog, noUpload, now), /已被使用/);
  assert.throws(() => validate(newArticle(), true), /标题/);
  assert.throws(() => validate({ ...copy, meta: { ...copy.meta, slug: '../other' } }, true), /地址/);
  assert.throws(() => validate({ ...copy, meta: { ...copy.meta, chatCover: 'missing.png' } }, true), /封面/);
});

test('publishing never force-pushes or retries a ref race; GitHub auth goes to the fixed API only', async (t) => {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(new URL(url).origin, 'https://api.github.com');
    assert.equal(options.headers.Authorization, 'Bearer test-only');
    const path = new URL(url).pathname.split('github.io/')[1];
    calls.push(path);
    const data = options.body && JSON.parse(options.body);
    if (path === 'commits/main') return Response.json({ sha: 'head', commit: { tree: { sha: 'base' } } });
    if (path === 'git/trees/base') return Response.json({ tree: [] });
    if (path === 'git/trees') {
      assert.equal(data.base_tree, 'base');
      return Response.json({ sha: 'next' });
    }
    if (path === 'git/commits') {
      assert.deepEqual(data.parents, ['head']);
      return Response.json({ sha: 'new' });
    }
    assert.equal(options.method, 'PATCH');
    assert.deepEqual(data, { sha: 'new', force: false });
    return Response.json({ message: 'non-fast-forward' }, { status: 422 });
  });
  await assert.rejects(new GitHub('test-only').save(article(), true), /未覆盖/);
  assert.deepEqual(calls, [
    'commits/main',
    'git/trees/base',
    'git/trees',
    'git/commits',
    'git/refs/heads/main',
  ]);
});

test('deployment must match this SHA and include a successful deploy job', async (t) => {
  let jobs = [];
  const runs = [{ head_sha: 'different', id: 999, status: 'completed', conclusion: 'success' }];
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    assert.equal(opts.headers.Authorization, undefined);
    if (url.endsWith('/23/jobs')) return Response.json({ jobs });
    assert.match(url, /branch=main&event=push&head_sha=this/);
    return Response.json({ workflow_runs: runs });
  });
  assert.equal((await deployment('this')).state, 'pending');
  runs.push({ head_sha: 'this', id: 23, status: 'completed', conclusion: 'success' });
  jobs = [
    { name: 'build', conclusion: 'success' },
    { name: 'deploy', conclusion: 'skipped' },
  ];
  assert.equal((await deployment('this')).state, 'failed');
  jobs[1].conclusion = 'success';
  assert.equal((await deployment('this')).state, 'success');
});

test('a draft commit has a single branch update, no workflow dispatch, and only the new bundle and its image', async (t) => {
  const post = article();
  post.images['a.png'] = { src: 'data:image/png;base64,YWJj' };
  post.body += '\n\n![图](a.png)';
  let head = 'old';
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const path = new URL(url).pathname.split('github.io/')[1];
    requests.push(options.method + ' ' + path);
    const data = options.body && JSON.parse(options.body);
    switch (path) {
      case 'commits/main':
        return Response.json({ sha: head, commit: { tree: { sha: 'base' } } });
      case 'git/trees/base':
        return Response.json({ tree: [] });
      case 'git/blobs':
        assert.deepEqual(data, { content: 'YWJj', encoding: 'base64' });
        return Response.json({ sha: 'image' });
      case 'git/trees':
        assert.deepEqual(
          data.tree.map((c) => c.path),
          ['drafts/post-1/index.md', 'drafts/post-1/a.png'],
        );
        assert.equal(data.tree[1].sha, 'image');
        assert.equal(decodeArticle('post-1', data.tree[0].content).meta.draft, true);
        return Response.json({ sha: 'next-tree' });
      case 'git/commits':
        assert.equal(data.tree, 'next-tree');
        assert.deepEqual(data.parents, ['old']);
        return Response.json({ sha: 'new' });
      case 'git/refs/heads/main':
        assert.deepEqual(data, { sha: 'new', force: false });
        head = data.sha;
        return Response.json({ object: { sha: head } });
      default:
        assert.fail('Unexpected request: ' + url);
    }
  });
  assert.equal(await new GitHub('test-only').save(post, false), 'new');
  assert.equal(head, 'new');
  assert.deepEqual(
    requests.filter((r) => r.startsWith('PATCH')),
    ['PATCH git/refs/heads/main'],
  );
});
