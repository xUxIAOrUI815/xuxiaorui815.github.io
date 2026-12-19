import { useEffect, useRef, useState } from 'preact/hooks';
import { lazy, Suspense } from 'preact/compat';
import {
  ArrowLeft,
  ArrowUp,
  Check,
  ChevronDown,
  Clock3,
  CloudUpload,
  FilePlus2,
  ImagePlus,
  SlidersHorizontal,
  X,
} from 'lucide-preact';
import { set, del } from 'idb-keyval';
import { imageFile, imageURL, newArticle, validate, type WorkingCopy, type Article } from './article.ts';
import { baseOf, conflict, type GitHub, type Catalog, type Version, type Deployment } from './github.ts';
import { Modal } from './Library.tsx';

const Milkdown = lazy(() => import('./RichText.tsx'));
const Preview = lazy(() => import('./Preview.tsx'));
const modes = ['富文本', 'Markdown', '预览'] as const;

type Props = {
  initial: WorkingCopy;
  git?: GitHub;
  catalog?: Catalog;
  connect: () => void;
  close: () => Promise<void>;
  syncing: (value: boolean) => void;
  committed: (id: string, deployment?: Deployment) => Promise<void>;
};

export function Writer({ initial, git, catalog, connect, close, syncing, committed }: Props) {
  const [copy, setCopy] = useState(initial);
  const latest = useRef(initial);
  const [mode, setMode] = useState<number>(0);
  const [settings, setSettings] = useState(false);
  const [status, setStatus] = useState(
    initial.meta.studioUpdated === initial.updated
      ? '仓库草稿'
      : initial.updated !== initial.meta.date
        ? '已存本机'
        : '',
  );
  const [error, setError] = useState('');
  const [saving, setSaving] = useState('');
  const [versions, setVersions] = useState<Version[]>();
  const [restore, setRestore] = useState<Article>();
  const [comparing, compare] = useState(false);
  const [restoreError, setRestoreError] = useState('');
  const [generation, reset] = useState(0);
  const [reading, setReading] = useState(false);
  const timer = useRef<number>();
  const pending = useRef(false);
  const source = useRef<HTMLTextAreaElement>(null);
  const { meta, body } = copy;
  const pair = catalog?.get(copy.id);
  const stale = catalog && conflict(copy.base, pair);
  const wordCount = body.replace(/\!\[.*?\]\(.*?\)/g, '').match(/[\p{Script=Han}]|[\p{L}\d]+/gu)?.length || 0;
  const report = (err: unknown) => setError(err instanceof Error ? err.message : String(err));

  async function flush() {
    clearTimeout(timer.current);
    if (!pending.current) return true;
    const snapshot = latest.current;
    try {
      await set(snapshot.id, snapshot);
      if (latest.current === snapshot) {
        pending.current = false;
        setStatus('已存本机');
      }
      return true;
    } catch (e) {
      setStatus('本机保存失败');
      report(e);
      return false;
    }
  }

  function change(patch: Partial<WorkingCopy>) {
    const next = { ...latest.current, ...patch, updated: new Date().toISOString() };
    latest.current = next;
    setCopy(next);
    setStatus('正在保存…');
    pending.current = true;
    clearTimeout(timer.current);
    timer.current = window.setTimeout(flush, 400);
  }
  function metadata(patch: Partial<Article['meta']>) {
    change({ meta: { ...latest.current.meta, ...patch } });
  }

  useEffect(() => {
    function leaving(e: BeforeUnloadEvent) {
      if (pending.current) {
        void flush();
        e.preventDefault();
        e.returnValue = true;
      }
    }
    function shortcut(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void flush();
      }
    }
    function hidden() {
      if (document.hidden) void flush();
    }
    document.addEventListener('visibilitychange', hidden);
    window.addEventListener('beforeunload', leaving);
    document.addEventListener('keydown', shortcut);
    return () => {
      clearTimeout(timer.current);
      document.removeEventListener('visibilitychange', hidden);
      window.removeEventListener('beforeunload', leaving);
      document.removeEventListener('keydown', shortcut);
    };
  }, []);

  async function attach(files: File[], cover = false) {
    if (!files.length) return [];
    setReading(true);
    try {
      const uploads = await Promise.all(files.map(imageFile));
      const images = { ...latest.current.images };
      for (const { name, src } of uploads) images[name] = { src };
      change({ images });
      if (cover) metadata({ chatCover: uploads[0].name });
      return uploads.map((u) => u.name);
    } catch (e) {
      report(e);
      return [];
    } finally {
      setReading(false);
    }
  }

  async function sourceImages(files: File[]) {
    const names = await attach(files);
    const field = source.current;
    if (!field || !names.length) return;
    field.setRangeText(
      names.map((n) => '![](' + n + ')').join('\n\n'),
      field.selectionStart,
      field.selectionEnd,
      'end',
    );
    change({ body: field.value });
    field.focus();
  }

  async function push(publish: boolean) {
    if (saving || reading) return;
    setError('');
    const snapshot = latest.current;
    try {
      validate(snapshot, publish);
    } catch (e) {
      report(e);
      return;
    }
    if (!git) {
      connect();
      return;
    }
    setSaving(publish ? '正在提交文章…' : '正在保存仓库草稿…');
    syncing(true);
    try {
      if (!(await flush())) return;
      const sha = await git.save(snapshot, publish);
      await committed(snapshot.id, publish ? { sha, slug: snapshot.meta.slug, id: snapshot.id } : undefined);
    } catch (e) {
      report(e);
    } finally {
      setSaving('');
      syncing(false);
    }
  }

  async function history() {
    if (!git) {
      connect();
      return;
    }
    setRestoreError('');
    setVersions([]);
    try {
      setVersions(await git.history(copy.id));
    } catch (e) {
      setVersions(undefined);
      report(e);
    }
  }
  async function selectVersion(v: Version) {
    setRestoreError('');
    try {
      const result = await git!.read(v.sha, copy.id);
      const old = result.catalog.get(copy.id)?.[v.kind]?.article;
      if (!old) throw new Error('这次提交没有可读取的正文。');
      setRestore(old);
    } catch (e) {
      setRestoreError(String(e));
    }
  }

  function useVersion() {
    const live = pair?.live?.article;
    const meta = { ...restore!.meta };
    if (live) {
      meta.slug = live.meta.slug;
      meta.date = live.meta.date;
    }
    change({ ...restore!, meta });
    setRestore(undefined);
    setVersions(undefined);
    reset(generation + 1);
    setMode(0);
  }
  async function fork() {
    if (!(await flush())) return;
    const next = newArticle();
    const alternate = {
      ...copy,
      id: next.id,
      base: {},
      meta: { ...copy.meta, slug: next.id, title: copy.meta.title + '（副本）' },
    };
    try {
      await set(alternate.id, alternate);
      await del(copy.id);
      await close();
    } catch (e) {
      report(e);
    }
  }

  const busy = !!saving || reading;
  return (
    <main class="writer">
      <div class="sticky">
        <div class="writer-bar">
          <button
            class="back"
            disabled={busy}
            onClick={async () => {
              if (await flush()) await close();
            }}
          >
            <ArrowLeft />
            文章
          </button>
          <small class="status" role="status">
            {saving || status}
          </small>
          <div class="actions">
            {(copy.base.live || copy.base.draft) && (
              <button class="icon" aria-label="历史版本" title="历史版本" disabled={busy} onClick={history}>
                <Clock3 />
              </button>
            )}
            <button
              class="secondary"
              title="保存到公开仓库，不在博客展示"
              disabled={busy || stale}
              onClick={() => push(false)}
            >
              <CloudUpload />
              <span>保存草稿</span>
            </button>
            <button class="primary" disabled={busy || stale} onClick={() => push(true)}>
              {copy.base.live ? '更新发布' : '发布'}
              <ArrowUp />
            </button>
          </div>
        </div>
        {error && (
          <div class="alert" role="alert">
            {error}
            <button aria-label="关闭提示" onClick={() => setError('')}>
              <X />
            </button>
          </div>
        )}
        {stale && (
          <div class="alert" role="alert">
            仓库版本已变化，请先核对或另存副本。
            {pair && <button onClick={() => compare(true)}>对照仓库</button>}
            <button disabled={busy} onClick={fork}>
              <FilePlus2 />
              另存副本
            </button>
          </div>
        )}
      </div>
      {comparing && pair && (
        <Modal title="对照仓库" close={() => compare(false)}>
          {[pair.live, pair.draft].map(
            (bundle, i) =>
              bundle && (
                <div key={i}>
                  <h3>
                    {i ? '仓库草稿' : '正式文章'} · {bundle.article.meta.title}
                  </h3>
                  <pre class="past">{bundle.article.body}</pre>
                </div>
              ),
          )}
          <p>继续将保留本机正文。下次保存或发布时，会用本机内容替换对应的仓库版本。</p>
          <button
            class="primary"
            onClick={() => {
              const live = pair.live?.article.meta;
              change({
                base: baseOf(pair),
                meta: live ? { ...meta, slug: live.slug, date: live.date } : meta,
              });
              compare(false);
            }}
          >
            已核对，继续编辑本机内容
          </button>
        </Modal>
      )}
      <div class="sheet" inert={!!saving}>
        <div class="modebar">
          <div class="segmented">
            {modes.map((m, i) => (
              <button key={m} aria-pressed={i === mode} disabled={busy} onClick={() => setMode(i)}>
                {m}
              </button>
            ))}
          </div>
          <span class="muted">
            {wordCount} 字 · 约 {Math.max(1, Math.ceil(wordCount / 400))} 分钟
          </span>
        </div>
        <Suspense fallback={<p class="muted">正在加载…</p>}>
          {mode === 2 ? (
            <Preview article={copy} />
          ) : (
            <>
              <input
                class="title"
                placeholder="文章标题"
                aria-label="文章标题"
                value={meta.title}
                onInput={(e) => metadata({ title: e.currentTarget.value })}
              />
              <div class="attributes">
                <button onClick={() => setSettings(!settings)} aria-expanded={settings}>
                  <SlidersHorizontal />
                  文章设置
                  <ChevronDown />
                </button>
                <span>{meta.tags.join(' · ') || '标签、封面与摘要'}</span>
              </div>
              {settings && (
                <div class="settings">
                  <label>
                    文章地址
                    <input
                      value={meta.slug}
                      disabled={!!copy.base.live}
                      onInput={(e) => metadata({ slug: e.currentTarget.value })}
                    />
                  </label>
                  <label>
                    标签
                    <input
                      value={meta.tags.join(',')}
                      placeholder="以逗号分隔"
                      onInput={(e) => metadata({ tags: e.currentTarget.value.split(/[,，]/) })}
                      onBlur={() => metadata({ tags: meta.tags.map((t) => t.trim()).filter(Boolean) })}
                    />
                  </label>
                  <label>
                    描述
                    <input
                      value={meta.description}
                      placeholder="搜索引擎与分享描述"
                      onInput={(e) => metadata({ description: e.currentTarget.value })}
                    />
                  </label>
                  <label>
                    摘要
                    <input
                      value={meta.summary}
                      placeholder="文章列表中的摘要"
                      onInput={(e) => metadata({ summary: e.currentTarget.value })}
                    />
                  </label>
                  <div class="covers">
                    首页封面
                    {Object.keys(copy.images).map((name) => (
                      <button
                        key={name}
                        class="cover"
                        aria-pressed={meta.chatCover === name}
                        title="设为封面"
                        onClick={() => metadata({ chatCover: name })}
                      >
                        <img src={imageURL(copy, name)} alt="文章配图" />
                        {meta.chatCover === name && <Check />}
                      </button>
                    ))}
                    <label class="pick">
                      <ImagePlus />
                      上传
                      <input
                        hidden
                        type="file"
                        accept="image/png,image/jpeg,image/webp,image/gif"
                        onChange={(e) => {
                          void attach(Array.from(e.currentTarget.files || []), true);
                          e.currentTarget.value = '';
                        }}
                      />
                    </label>
                    {meta.chatCover && <button onClick={() => metadata({ chatCover: '' })}>取消封面</button>}
                  </div>
                </div>
              )}
              {mode === 0 ? (
                <Milkdown
                  key={generation}
                  article={copy}
                  onFiles={attach}
                  onBody={(body) => change({ body })}
                  onFailure={(e) => {
                    report(e);
                    setMode(1);
                  }}
                />
              ) : (
                <>
                  <label class="pick">
                    <ImagePlus />
                    插入图片
                    <input
                      type="file"
                      hidden
                      multiple
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      onChange={(e) => {
                        void sourceImages(Array.from(e.currentTarget.files || []));
                        e.currentTarget.value = '';
                      }}
                    />
                  </label>
                  <textarea
                    class="source"
                    aria-label="Markdown 正文"
                    placeholder="用 Markdown 写作…"
                    ref={source}
                    value={body}
                    onInput={(e) => change({ body: e.currentTarget.value })}
                    onPaste={(e) => {
                      if (e.clipboardData?.files.length) {
                        e.preventDefault();
                        void sourceImages(Array.from(e.clipboardData.files));
                      }
                    }}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      if (e.dataTransfer?.files.length) {
                        e.preventDefault();
                        void sourceImages(Array.from(e.dataTransfer.files));
                      }
                    }}
                  />
                </>
              )}
            </>
          )}
        </Suspense>
      </div>
      {versions && (
        <Modal
          title="历史版本"
          close={() => {
            setVersions(undefined);
            setRestore(undefined);
          }}
        >
          {restoreError && <p role="alert">{restoreError}</p>}
          {restore ? (
            <>
              <h3>{restore.meta.title}</h3>
              <pre class="past">{restore.body}</pre>
              <p>将替换当前本机草稿，仓库和线上文章保持不变。</p>
              <div class="actions">
                <button onClick={() => setRestore(undefined)}>返回</button>
                <button class="primary" onClick={useVersion}>
                  恢复到本机
                </button>
              </div>
            </>
          ) : versions.length ? (
            versions.map((v) => (
              <button key={v.sha + v.kind} class="revision" onClick={() => selectVersion(v)}>
                <small>
                  {new Date(v.date).toLocaleString()} · {v.kind === 'draft' ? '草稿' : '文章'}
                </small>
                {v.message}
              </button>
            ))
          ) : (
            <p>正在读取历史…</p>
          )}
        </Modal>
      )}
    </main>
  );
}
