import { render } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { del, values } from 'idb-keyval';
import { ArrowUpRight, Check, CircleAlert, Cloud, Github, LoaderCircle, Moon, Sun, X } from 'lucide-preact';
import { newArticle, type WorkingCopy } from './article.ts';
import {
  GitHub,
  actionsURL,
  deployment,
  site,
  workingCopy,
  type Catalog,
  type Deployment,
  type Progress,
} from './github.ts';
import { Library, Modal } from './Library.tsx';
import { Writer } from './Writer.tsx';
import './style.css';

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
const trackingKey = 'ruii.publish';

function RunStatus({
  job,
  git,
  close,
  notify,
}: {
  job: Deployment;
  git?: GitHub;
  close: () => void;
  notify: (status: Progress['state']) => void;
}) {
  const [attempt, recheck] = useState(0);
  const [progress, show] = useState<Progress>({
    state: 'pending',
    label: '已提交，等待部署',
    url: actionsURL,
  });
  const [stopped, stop] = useState(false);
  const [error, warn] = useState('');
  useEffect(() => {
    let active = true,
      timer = 0,
      polls = 0;
    stop(false);
    warn('');
    async function check() {
      try {
        const info = await deployment(job.sha);
        if (!active) return;
        show(info);
        notify(info.state);
        if (info.state === 'pending') {
          if (++polls < 20) timer = window.setTimeout(check, 8000);
          else stop(true);
        }
      } catch (e) {
        if (active) {
          warn('暂时无法确认部署。' + message(e));
          stop(true);
        }
      }
    }
    void check();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [attempt, job.sha]);
  async function retry() {
    if (!git || !progress.run) return;
    try {
      await git.rerun(progress.run);
      notify('pending');
      show({ ...progress, state: 'pending', label: '已请求重新部署', run: undefined });
      recheck(attempt + 1);
    } catch (e) {
      warn(message(e) + ' 重试需要 Actions 写入权限，也可以在运行记录中重试。');
    }
  }
  return (
    <div class="feedback" role="status">
      {progress.state === 'success' ? (
        <Check />
      ) : progress.state === 'failed' || stopped ? (
        <CircleAlert />
      ) : (
        <LoaderCircle class="spin" />
      )}
      <a href={progress.url} target="_blank" rel="noopener">
        {progress.label} · {job.sha.slice(0, 7)}
      </a>
      {error && <span>{error}</span>}
      {progress.state === 'success' && (
        <a href={site + '/posts/' + job.slug + '/'} target="_blank" rel="noopener">
          阅读文章 ↗
        </a>
      )}
      {git && progress.run && <button onClick={retry}>重试部署</button>}
      {(stopped || progress.state === 'failed') && (
        <button onClick={() => recheck(attempt + 1)}>重新检查</button>
      )}
      <button class="icon" onClick={close} aria-label="关闭部署状态">
        <X />
      </button>
    </div>
  );
}

function Connect({ done, close }: { done: (git: GitHub, catalog: Catalog) => void; close: () => void }) {
  const [error, warn] = useState('');
  const [loading, wait] = useState(false);
  async function login(form: HTMLFormElement) {
    const input = form.querySelector('input')!;
    const client = new GitHub(input.value.trim());
    input.value = '';
    wait(true);
    try {
      const { catalog } = await client.connect();
      done(client, catalog);
    } catch (e) {
      warn(message(e));
    } finally {
      wait(false);
    }
  }
  return (
    <Modal
      title="连接 GitHub"
      close={() => {
        if (!loading) close();
      }}
    >
      <p>仅用于博客作者。令牌只在当前页面内存中使用，刷新后需重新连接。</p>
      <p>
        选择 <b>xuxiaorui815.github.io</b>，授予 <b>Contents</b> 读写权限。
        <a
          target="_blank"
          rel="noopener noreferrer"
          href="https://github.com/settings/personal-access-tokens/new"
        >
          创建细粒度令牌 ↗
        </a>
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void login(e.currentTarget);
        }}
      >
        <input
          type="password"
          required
          placeholder="github_pat_…"
          aria-label="GitHub 令牌"
          autocomplete="off"
          disabled={loading}
        />
        <p class="privacy">
          本机会自动保存。点击「保存草稿」后，草稿和配图会提交到公开仓库。点击「发布」会直接提交到 main
          并触发博客部署。
        </p>
        {error && <p role="alert">{error}</p>}
        <button class="primary" disabled={loading}>
          {loading ? '正在读取仓库…' : '连接仓库'}
        </button>
      </form>
    </Modal>
  );
}

function Studio() {
  const [dark, toggle] = useState(localStorage.getItem('pref-theme') === 'dark');
  const [git, authorize] = useState<GitHub>();
  const [catalog, setCatalog] = useState<Catalog>();
  const [local, setLocal] = useState<WorkingCopy[]>([]);
  const [opened, open] = useState<WorkingCopy>();
  const [connecting, connect] = useState<string>();
  const [busy, wait] = useState(false);
  const [problem, report] = useState('');
  const [notice, say] = useState('');
  const [release, notify] = useState<Progress['state']>('pending');
  const [job, track] = useState<Deployment | undefined>(() =>
    JSON.parse(localStorage.getItem(trackingKey) || 'null'),
  );
  useEffect(() => {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  }, [dark]);
  async function readLocal() {
    try {
      setLocal(await values<WorkingCopy>());
    } catch (e) {
      report('本机草稿读取失败。' + message(e));
    }
  }
  useEffect(() => {
    void readLocal();
  }, []);
  function edit(post: WorkingCopy) {
    say('');
    open(post);
    window.scrollTo(0, 0);
  }
  async function exit() {
    await readLocal();
    open(undefined);
    window.scrollTo(0, 0);
  }
  async function refresh() {
    if (!git) return;
    wait(true);
    report('');
    try {
      setCatalog((await git.read()).catalog);
    } catch (e) {
      report('仓库列表刷新失败。' + message(e));
    } finally {
      wait(false);
    }
  }
  function connected(client: GitHub, list: Catalog) {
    authorize(client);
    setCatalog(list);
    report('');
    if (connecting) {
      const pair = list.get(connecting);
      if (pair) edit(workingCopy(pair, pair.draft ? 'draft' : 'live'));
      else report('当前 main 分支找不到这篇文章。');
    }
    connect(undefined);
  }
  async function committed(id: string, next?: Deployment) {
    if (next) {
      notify('pending');
      track(next);
      localStorage.setItem(trackingKey, JSON.stringify(next));
    } else say('草稿已保存到公开仓库，未发布到博客。');
    // The ref was already updated. Keep any local storage error distinct from a failed push.
    const cleaned = await del(id).then(
      () => true,
      () => false,
    );
    await exit();
    await refresh();
    if (!cleaned) report('仓库已更新，但本机草稿未能清理。请核对仓库版本。');
  }
  return (
    <>
      <header>
        <div class="top">
          <a href="/" class="brand" title="返回博客">
            <img src="/favicon.svg" alt="" />
            <strong>Ruii’s</strong> Margins
          </a>
          <span class="location">写作</span>
          <nav>
            {git ? (
              <button
                class="quiet account"
                disabled={busy}
                onClick={() => {
                  authorize(undefined);
                  setCatalog(undefined);
                }}
                title="断开 GitHub 连接"
              >
                <Cloud />
                <span>公开仓库 · main</span>断开
              </button>
            ) : (
              <button class="quiet account" onClick={() => connect('')}>
                <Github />
                连接 GitHub
              </button>
            )}
            <button
              class="icon"
              aria-label="切换深浅色模式"
              onClick={() => {
                toggle(!dark);
                localStorage.setItem('pref-theme', dark ? 'light' : 'dark');
              }}
            >
              {dark ? <Sun /> : <Moon />}
            </button>
          </nav>
        </div>
      </header>
      {problem && (
        <div class="alert" role="alert">
          {problem}
          <button aria-label="关闭提示" onClick={() => report('')}>
            <X />
          </button>
        </div>
      )}
      {notice && (
        <div class="feedback" role="status">
          <Check />
          {notice}
          <button class="icon" aria-label="关闭提示" onClick={() => say('')}>
            <X />
          </button>
        </div>
      )}
      {job && (
        <RunStatus
          key={job.sha}
          git={git}
          job={job}
          notify={notify}
          close={() => {
            track(undefined);
            localStorage.removeItem(trackingKey);
          }}
        />
      )}
      {opened ? (
        <Writer
          initial={opened}
          git={git}
          catalog={catalog}
          connect={() => connect('')}
          close={exit}
          syncing={wait}
          committed={committed}
        />
      ) : (
        <div inert={busy}>
          <Library
            catalog={catalog}
            local={local}
            pending={
              job && release !== 'success'
                ? { id: job.id, label: release === 'failed' ? '部署未成功' : '已提交 · 等待部署' }
                : undefined
            }
            start={() => edit(newArticle())}
            edit={edit}
            reload={refresh}
            connect={(id) => connect(id || '')}
            report={(e) => report(message(e))}
          />
        </div>
      )}
      {connecting !== undefined && <Connect done={connected} close={() => connect(undefined)} />}
    </>
  );
}
if (window.self === window.top) render(<Studio />, document.getElementById('app')!);
