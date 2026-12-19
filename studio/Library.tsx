import { useEffect, useState, useRef } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import { ArrowUpRight, ChevronRight, FilePenLine, FileText, Plus, Search, RefreshCw, X } from 'lucide-preact';
import type { WorkingCopy } from './article.ts';
import { workingCopy, type Catalog } from './github.ts';

type PublicPost = { id: string; title: string; date: string; url: string; tags: string[] };
type Props = {
  local: WorkingCopy[];
  catalog?: Catalog;
  pending?: { id: string; label: string };
  start: () => void;
  edit: (copy: WorkingCopy) => void;
  connect: (id?: string) => void;
  reload: () => void;
  report: (e: unknown) => void;
};
const filters = ['全部文章', '草稿', '已发布'] as const;

export function Library({ local, catalog, pending, start, edit, connect, reload, report }: Props) {
  const [filter, setFilter] = useState<number>(0);
  const [search, setSearch] = useState('');
  const [published, setPublished] = useState<PublicPost[]>([]);
  useEffect(() => {
    fetch('/studio/published.json')
      .then(async (r) => {
        if (!r.ok) throw new Error('读取已发布文章失败，仍可写本机草稿。');
        setPublished(await r.json());
      })
      .catch(report);
  }, [catalog]);
  const rows = new Map<
    string,
    {
      id: string;
      title: string;
      tags: string[];
      date: string;
      draft: boolean;
      local?: boolean;
      live?: string;
      open: () => void;
    }
  >();
  if (!catalog)
    for (const p of published) rows.set(p.id, { ...p, live: p.url, draft: false, open: () => connect(p.id) });
  catalog?.forEach((pair, id) => {
    const kind = pair.draft ? 'draft' : 'live';
    const copy = workingCopy(pair, kind);
    const live =
      id === pending?.id
        ? published.find((p) => p.id === id)?.url
        : pair.live && !pair.live.article.meta.draft
          ? '/posts/' + pair.live.article.meta.slug + '/'
          : undefined;
    rows.set(id, {
      id,
      ...copy.meta,
      date: copy.updated,
      live,
      draft: !!pair.draft || !!pair.live?.article.meta.draft,
      open: () => edit(copy),
    });
  });
  for (const copy of local) {
    const { id, meta, updated } = copy;
    rows.set(id, {
      ...meta,
      id,
      date: updated,
      draft: true,
      local: true,
      live: rows.get(id)?.live,
      open: () => edit(copy),
    });
  }
  const all = Array.from(rows.values()).sort((a, b) => Date.parse(b.date) - Date.parse(a.date));
  const groups = [all, all.filter((r) => r.draft), all.filter((r) => r.live)];
  const visible = groups[filter].filter((r) =>
    [r.title, ...(r.tags || [])].join(' ').toLowerCase().includes(search.toLowerCase().trim()),
  );
  return (
    <main class="library">
      <div class="section-title">
        <h1>我的文章</h1>
        <button class="primary" onClick={start}>
          <Plus />
          写文章
        </button>
      </div>
      <div class="filter-bar">
        <div class="filters">
          {filters.map((label, i) => (
            <button key={i} aria-pressed={filter === i} onClick={() => setFilter(i)}>
              {label}
              <span>{groups[i].length}</span>
            </button>
          ))}
        </div>
        <label class="search">
          <Search />
          <input
            type="search"
            placeholder="搜索标题或标签"
            aria-label="搜索标题或标签"
            value={search}
            onInput={(e) => setSearch(e.currentTarget.value)}
          />
        </label>
      </div>
      {visible.map((r) => (
        <div class="entry" key={r.id}>
          <button class="open-post" onClick={r.open}>
            <span class={'tile ' + (r.draft ? 'draft' : '')}>{r.draft ? <FilePenLine /> : <FileText />}</span>
            <span class="entry-info">
              <strong>{r.title || '未命名文章'}</strong>
              <small>
                {r.draft && (
                  <em>
                    {r.local ? '本机草稿' : '仓库草稿'}
                    {r.live ? ' · 有修改' : ''}
                  </em>
                )}
                {!r.draft && (pending?.id === r.id ? pending.label : '已发布')}
                {r.tags?.length ? '　·　' + r.tags.join(' / ') : ''}
              </small>
            </span>
            <time>
              {new Date(r.date).toLocaleDateString('zh-CN', {
                year: 'numeric',
                month: '2-digit',
                day: '2-digit',
              })}
            </time>
            <ChevronRight class="arrow" />
          </button>
          {r.live && (
            <a
              href={r.live}
              title="阅读线上文章"
              aria-label={'阅读 ' + r.title}
              target="_blank"
              rel="noopener"
            >
              <ArrowUpRight />
            </a>
          )}
        </div>
      ))}
      {!visible.length && (
        <div class="empty-list">
          {search ? '没有匹配的文章' : filter === 1 ? '还没有草稿' : '这里还没有文章'}
        </div>
      )}
      <footer>
        {catalog ? (
          <button class="quiet" onClick={reload}>
            <RefreshCw />
            刷新仓库
          </button>
        ) : (
          <button class="quiet" onClick={() => connect()}>
            连接 GitHub 以同步和编辑文章 <ChevronRight />
          </button>
        )}
      </footer>
    </main>
  );
}

export function Modal({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: ComponentChildren;
}) {
  const modal = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    modal.current?.showModal();
  }, []);
  return (
    <dialog
      ref={modal}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <div class="section-title">
        <h2>{title}</h2>
        <button class="icon" aria-label="关闭" onClick={close}>
          <X />
        </button>
      </div>
      {children}
    </dialog>
  );
}
