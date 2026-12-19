import { parse, stringify } from 'smol-toml';

export type FrontMatter = {
  title: string;
  slug: string;
  tags: string[];
  summary: string;
  description: string;
  date: string;
  chatCover?: string;
  draft?: boolean;
  studioBase?: string;
  studioUpdated?: string;
};

export type Article = {
  id: string; // Hugo bundle directory, independent of the public slug
  meta: FrontMatter;
  body: string;
  images: Record<string, { src: string; sha?: string }>;
};

export type Snapshot = { live?: string; draft?: string };
export type WorkingCopy = Article & {
  base: Snapshot;
  updated: string;
};

export function newArticle(): WorkingCopy {
  const now = new Date().toISOString();
  const id = now.slice(0, 10) + '-' + crypto.randomUUID().slice(0, 8);
  return {
    id,
    updated: now,
    base: {},
    images: {},
    body: '',
    meta: { title: '', slug: id, tags: [], summary: '', description: '', date: now },
  };
}

export function decodeArticle(id: string, text: string): Article {
  const match = /^\+\+\+\r?\n([\s\S]*?)\r?\n\+\+\+\r?\n(?:\r?\n)?/.exec(text);
  if (!match) throw new Error(id + ' 缺少 TOML 文章信息。');
  const data = parse(match[1]);
  const date = data.date instanceof Date ? data.date.toISOString() : String(data.date ?? '');
  const meta = { title: '', slug: id, summary: '', description: '', tags: [], ...data, date } as FrontMatter;
  return { id, meta, body: text.slice(match[0].length), images: {} };
}

export function encodeArticle(copy: WorkingCopy, draft: boolean, now: string) {
  const meta = { ...copy.meta, draft, title: copy.meta.title.trim() };
  if (draft) {
    meta.studioUpdated = now;
    meta.studioBase = copy.base.live ?? '';
  } else {
    delete meta.studioUpdated;
    delete meta.studioBase;
    if (!copy.base.live) meta.date = now;
  }
  if (!meta.chatCover) delete meta.chatCover;
  const body = copy.body.endsWith('\n') ? copy.body : copy.body + '\n';
  return '+++\n' + stringify(meta).trimEnd() + '\n+++\n\n' + body;
}

export function validate(copy: WorkingCopy, publish: boolean) {
  if (!copy.id || /[/\\]/.test(copy.id) || copy.id === '.' || copy.id === '..') {
    throw new Error('文章目录名无效。');
  }
  if (!/^[a-z0-9]+(?:[-_][a-z0-9]+)*$/.test(copy.meta.slug)) {
    throw new Error('文章地址请使用小写字母、数字或中间的短横线、下划线。');
  }
  if (publish && (!copy.meta.title.trim() || !copy.body.trim())) {
    throw new Error('发布前请填写标题和正文。');
  }
  if (copy.meta.chatCover && !Object.hasOwn(copy.images, copy.meta.chatCover)) {
    throw new Error('请重新选择封面图片。');
  }
  if (/!\[[^\]]*\]\(data:/i.test(copy.body)) throw new Error('请用图片按钮上传内嵌图片。');
}

export function imageURL(article: Article, name: string) {
  const source = article.images[name.replace(/^\.\//, '')]?.src;
  if (source) return source;
  if (/^(https?:\/\/|\/)/i.test(name)) return name;
  return '/posts/' + encodeURIComponent(article.meta.slug) + '/' + name;
}

export function imageFile(file: File): Promise<{ name: string; src: string }> {
  const extension = new Map([
    ['image/png', 'png'],
    ['image/jpeg', 'jpg'],
    ['image/webp', 'webp'],
    ['image/gif', 'gif'],
  ]).get(file.type);
  if (!extension) throw new Error('请选择 PNG、JPEG、WebP 或 GIF 图片。');
  const name = crypto.randomUUID() + '.' + extension;
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve({ name, src: String(reader.result) });
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}
