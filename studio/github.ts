import { decodeArticle, encodeArticle } from './article.ts';
import type { Article, Snapshot, WorkingCopy } from './article.ts';

const owner = 'xUxIAOrUI815';
const repo = owner + '/xuxiaorui815.github.io';
const api = 'https://api.github.com';
const root = '/repos/' + repo;
const branch = 'main';
const workflow = 'pages.yaml';
export const actionsURL = 'https://github.com/' + repo + '/actions/workflows/' + workflow;
export const site = 'https://xuxiaorui815.github.io';

type FileEntry = { path: string; type: string; sha: string };
type Change = { path: string; type: 'blob'; mode: '100644'; sha?: string | null; content?: string };
type Commit = { sha: string; commit: { tree: { sha: string }; message: string; author: { date: string } } };
export type Bundle = { article: Article; tree: string };
export type RecordPair = { live?: Bundle; draft?: Bundle };
export type Catalog = Map<string, RecordPair>;
export type Version = { sha: string; message: string; date: string; kind: 'draft' | 'live' };
export type Deployment = { sha: string; slug: string; id: string };
export type Progress = { state: 'pending' | 'success' | 'failed'; label: string; url: string; run?: number };

export function baseOf(pair?: RecordPair): Snapshot {
  return { live: pair?.live?.tree, draft: pair?.draft?.tree };
}

export function workingCopy(pair: RecordPair, kind: 'draft' | 'live'): WorkingCopy {
  const article = pair[kind]!.article;
  const base = baseOf(pair);
  // A draft saved on another device may predate a later edit to the live post.
  if (kind === 'draft' && article.meta.studioBase !== undefined)
    base.live = article.meta.studioBase || undefined;
  return { ...article, base, updated: article.meta.studioUpdated || article.meta.date };
}

export function conflict(base: Snapshot, current?: RecordPair) {
  return base.live !== current?.live?.tree || base.draft !== current?.draft?.tree;
}

function folder(id: string, draft: boolean) {
  return (draft ? 'drafts/' : 'content/posts/') + id + '/';
}

function file(path: string): Change {
  return { path, mode: '100644', type: 'blob' };
}

// Only the selected post and its referenced uploads belong in the commit.
// Other files in an existing bundle are inherited via base_tree.
export async function planChanges(
  copy: WorkingCopy,
  publish: boolean,
  catalog: Catalog,
  upload: (base64: string) => Promise<string>,
  now: string,
) {
  const current = catalog.get(copy.id);
  if (conflict(copy.base, current)) {
    throw new Error('仓库中的文章或草稿已变化，本机内容仍在。请刷新列表并对照仓库版本后再保存。');
  }
  if (current?.live && current.live.article.meta.slug !== copy.meta.slug) {
    throw new Error('已发布文章的地址不能更改。');
  }
  for (const [id, pair] of catalog) {
    if (id !== copy.id && [pair.live, pair.draft].some((b) => b?.article.meta.slug === copy.meta.slug)) {
      throw new Error('文章地址已被使用，请在文章设置中更换。');
    }
  }
  const prefix = folder(copy.id, !publish);
  const changes: Change[] = [{ ...file(prefix + 'index.md'), content: encodeArticle(copy, !publish, now) }];
  for (const [name, image] of Object.entries(copy.images)) {
    if (name !== copy.meta.chatCover && !copy.body.includes(name)) continue;
    if (!/^[^/\\]+\.(png|jpe?g|gif|webp)$/i.test(name)) throw new Error('图片名不合法。');
    const sha = image.sha || (await upload(image.src.split(',')[1]));
    changes.push({ ...file(prefix + name), sha });
  }
  if (publish && current?.draft) {
    const draft = folder(copy.id, true);
    for (const name of ['index.md', ...Object.keys(current.draft.article.images)]) {
      changes.push({ ...file(draft + name), sha: null });
    }
  }
  return changes;
}

async function request<T>(path: string, token: string, method = 'GET', body?: unknown): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/vnd.github+json' };
  if (token) headers.Authorization = 'Bearer ' + token;
  if (body) headers['Content-Type'] = 'application/json';
  const response = await fetch(api + path, {
    method,
    headers,
    body: JSON.stringify(body),
    cache: 'no-store',
    redirect: 'error',
    credentials: 'omit',
  });
  if (!response.ok) {
    const detail = await response.json().catch(() => ({}));
    if (response.status === 401) throw new Error('GitHub 令牌已失效，请重新连接。');
    if (response.status === 403) throw new Error('GitHub 拒绝访问，请检查令牌权限或 API 限额。');
    if (response.status === 409 || (method === 'PATCH' && response.status === 422)) {
      throw new Error('远端有更新，未覆盖仓库。请刷新列表后重试。');
    }
    throw new Error('GitHub ' + response.status + ' · ' + (detail.message || response.statusText));
  }
  const text = await response.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

export class GitHub {
  #token: string;
  #texts = new Map<string, string>();
  constructor(token: string) {
    this.#token = token;
  }

  async connect() {
    const user = await request<{ login: string }>('/user', this.#token);
    if (user.login.toLowerCase() !== owner.toLowerCase()) throw new Error('请使用博客所有者的 GitHub 账号。');
    return this.read();
  }

  async #text(sha: string) {
    if (!this.#texts.has(sha)) {
      const blob = await request<{ content: string }>(root + '/git/blobs/' + sha, this.#token);
      const bytes = Uint8Array.from(atob(blob.content), (c) => c.charCodeAt(0));
      this.#texts.set(sha, new TextDecoder().decode(bytes));
    }
    return this.#texts.get(sha)!;
  }

  async read(ref = branch, only?: string) {
    const head = await request<Commit>(root + '/commits/' + ref, this.#token);
    const tree = head.commit.tree.sha;
    const result = await request<{ tree: FileEntry[]; truncated: boolean }>(
      root + '/git/trees/' + tree + '?recursive=1',
      this.#token,
    );
    if (result.truncated) throw new Error('GitHub 目录不完整，暂时无法同步。');
    const catalog: Catalog = new Map();
    const byPath = new Map(result.tree.map((f) => [f.path, f.sha]));
    for (const entry of result.tree) {
      const match = /^(drafts|content\/posts)\/([^/]+)\/index\.md$/.exec(entry.path);
      if (!match || (only && only !== match[2])) continue;
      const [, dir, id] = match;
      const prefix = dir + '/' + id + '/';
      const article = decodeArticle(id, await this.#text(entry.sha));
      for (const f of result.tree) {
        if (f.type !== 'blob' || !f.path.startsWith(prefix)) continue;
        const name = f.path.slice(prefix.length);
        if (!/^[^/]+\.(png|jpe?g|gif|webp)$/i.test(name)) continue;
        const path = f.path.split('/').map(encodeURIComponent).join('/');
        article.images[name] = {
          sha: f.sha,
          src: 'https://raw.githubusercontent.com/' + repo + '/' + head.sha + '/' + path,
        };
      }
      const pair = catalog.get(id) ?? {};
      pair[dir === 'drafts' ? 'draft' : 'live'] = { article, tree: byPath.get(prefix.slice(0, -1))! };
      catalog.set(id, pair);
    }
    return { catalog, head: head.sha, tree };
  }

  async save(copy: WorkingCopy, publish: boolean) {
    const { head, tree, catalog } = await this.read();
    const upload = async (content: string) => {
      const blob = await request<{ sha: string }>(root + '/git/blobs', this.#token, 'POST', {
        content,
        encoding: 'base64',
      });
      return blob.sha;
    };
    const changes = await planChanges(copy, publish, catalog, upload, new Date().toISOString());
    const next = await request<{ sha: string }>(root + '/git/trees', this.#token, 'POST', {
      base_tree: tree,
      tree: changes,
    });
    if (next.sha === tree) throw new Error('与仓库内容相同，无需重复提交。');
    const message = (publish ? 'publish: ' : 'draft: ') + (copy.meta.title.trim() || copy.id);
    const commit = await request<{ sha: string }>(root + '/git/commits', this.#token, 'POST', {
      message,
      tree: next.sha,
      parents: [head],
    });
    // A concurrent push makes this a non-fast-forward. Never force the branch.
    await request(root + '/git/refs/heads/' + branch, this.#token, 'PATCH', {
      sha: commit.sha,
      force: false,
    });
    return commit.sha;
  }

  async history(id: string) {
    const versions = await Promise.all(
      (['live', 'draft'] as const).map(async (kind) => {
        const path = encodeURIComponent(folder(id, kind === 'draft') + 'index.md');
        const commits = await request<Commit[]>(
          root + '/commits?sha=' + branch + '&path=' + path + '&per_page=30',
          this.#token,
        );
        return commits
          .filter((c) => kind !== 'draft' || !c.commit.message.startsWith('publish: '))
          .map((c) => ({
            sha: c.sha,
            date: c.commit.author.date,
            message: c.commit.message.split('\n')[0],
            kind,
          }));
      }),
    );
    return versions.flat().sort((a, b) => b.date.localeCompare(a.date));
  }

  async rerun(run: number) {
    await request(root + '/actions/runs/' + run + '/rerun', this.#token, 'POST');
  }
}

type Run = { id: number; head_sha: string; status: string; conclusion: string | null; html_url: string };
export async function deployment(sha: string): Promise<Progress> {
  // Public run data needs no extra scope on the author's token.
  const list = await request<{ workflow_runs: Run[] }>(
    root + '/actions/workflows/' + workflow + '/runs?branch=' + branch + '&event=push&head_sha=' + sha,
    '',
  );
  const run = list.workflow_runs.find((r) => r.head_sha === sha);
  if (!run) return { state: 'pending', label: '已提交，等待 GitHub Actions', url: actionsURL };
  const url = run.html_url;
  if (run.status !== 'completed') return { state: 'pending', label: '正在构建和部署', url };
  const jobs = await request<{
    jobs: Array<{ name: string; conclusion: string; steps?: Array<{ name: string; conclusion: string }> }>;
  }>(root + '/actions/runs/' + run.id + '/jobs', '');
  if (
    run.conclusion === 'success' &&
    jobs.jobs.some((j) => j.name === 'deploy' && j.conclusion === 'success')
  ) {
    return { state: 'success', label: '已部署', url };
  }
  const failed = jobs.jobs.flatMap((j) => j.steps ?? []).find((s) => s.conclusion === 'failure');
  return {
    state: 'failed',
    label: '部署未成功 · ' + (failed?.name || run.conclusion || '未执行部署'),
    url,
    run: run.id,
  };
}
