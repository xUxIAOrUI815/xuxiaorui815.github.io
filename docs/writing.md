# 写作与发布

## 在浏览器中写作

从首页页脚「写作」进入 `/studio/`，点击「写文章」。文章列表可以按标题或标签搜索。未连接时，文章列表来自 Hugo 生成的 `/studio/published.json` 和本机草稿。

1. **写作**　直接在 Milkdown 中排版，空行按 `/` 呼出菜单。也可以切换 Markdown 源码。图片可粘贴、拖放或通过工具栏插入，支持 PNG、JPEG、GIF、WebP。
2. **文章设置**　填写地址、标签、描述和摘要。可从配图中选择首页封面，也可单独上传。默认生成唯一目录名和地址，发布前可以改地址。首次发布使用当前时间，更新文章保留原日期和地址。
3. **预览**　预览复用 PaperMod 正文样式，由浏览器解析 Markdown。Hugo 短代码、目录、代码高亮等以 Hugo 构建结果为准，含特殊语法的段落建议在源码模式编辑。
4. **本机保存**　编辑时自动写入 IndexedDB，按 ⌘ S 或 Ctrl S 可立即保存。等到显示「已存本机」再关闭页面。清除浏览器数据、换浏览器或换域名后无法取回仅存本机的内容。
5. **保存草稿**　连接后点击「保存草稿」，将正文和使用中的图片提交到 `main` 的 `drafts/<目录名>/`。这类提交不触发 Pages 构建，原有线上文章维持不变。**仓库公开，草稿、图片以及 Git 历史也公开。**
6. **发布**　点击「发布」或「更新发布」，将正文和配图一次提交到 `main` 的 `content/posts/<目录名>/`，同时移出对应仓库草稿。提交成功后清理此篇本机副本。写作台按这次提交 SHA 查询 `pages.yaml`，只有运行成功且 `deploy` 作业成功才显示「已部署」。Pages 缓存可能稍后更新。
7. **版本恢复**　文章右上角时钟列出最近的 Git 记录，草稿和正式文章各取最多 30 条。点开查看再选择「恢复到本机」。它会替换当前本机编辑内容，之后仍需手动保存到仓库或发布。

### 首次连接 GitHub

在 GitHub [创建细粒度个人令牌](https://github.com/settings/personal-access-tokens/new)，仅选择 `xUxIAOrUI815/xuxiaorui815.github.io`，授予 **Contents 读写**。查询公开部署状态无需额外权限。如需在写作台重跑失败的工作流，可选择授予 **Actions 读写**，也可在 GitHub 上手动重试。请使用密码管理器保管令牌。

点击「连接 GitHub」粘贴令牌。写作台核对账号，只向 `api.github.com` 发送凭证，不写入浏览器存储。刷新、断开或关闭页面后需重新连接。**本地预览同样指向真实 main**。仅试用时不连接即可。

### 版本冲突和部署失败

- 编辑期间另一台设备更新了同一篇文章或草稿时，不会强制覆盖。返回列表并刷新仓库，重新打开本机版本，可「另存副本」或点「对照仓库」，核对差异后继续编辑本机内容。
- 已提交但状态未确认时，点「重新检查」或打开运行记录。构建失败时可修正文章后更新发布。若未触发运行，可按下文手动发布。
- 所有 GitHub 写入来自浏览器，前端只直接修改文章和配图。凭证本身有整个仓库的内容写入权，不要将其放进代码、配置文件或文章。

## 1. 从 IDE 写一篇文章

每篇文章使用独立目录，正文名为 `index.md`，图片可以放在旁边：

```text
content/posts/my-first-post/
├── index.md
└── diagram.png
```

可以直接创建文件，也可以运行 `hugo new content posts/my-first-post/index.md` 使用模板。文章顶部填写：

```toml
+++
title = '我的第一篇文章'
date = '2026-10-16T10:00:00+08:00'
slug = 'my-first-post'
draft = true
tags = ['学习笔记']
description = '用于搜索引擎和分享的一句话介绍。'
summary = '显示在文章列表和搜索结果里的摘要。'
# chatCover = 'cover.jpg'
+++
```

正文写在第二个 `+++` 后面。图片使用 `![图片说明](diagram.png)` 引用。

`slug` 决定文章地址，例如 `/posts/my-first-post/`。每篇文章的地址必须唯一，发布后尽量不再改动，避免旧链接失效。

首页自动展示最新两篇文章。需要在对话卡片里显示封面时，把图片放到文章目录下，取消 `chatCover` 前的注释并填入文件名。未指定封面的文章会显示咖啡杯图标。

## 2. 本地预览

```sh
hugo server -D
```

`-D` 会显示草稿。默认生产构建不会发布 `draft = true` 或日期在未来的文章。

注意：当前仓库是公开仓库。即使网页不展示草稿，已经提交到仓库的 Markdown 仍可被他人查看；不公开的草稿留在仓库外，或先不要提交。

## 3. 发布

将 `draft` 改为 `false`，确认文章日期不晚于当前时间。通过功能分支提交并合并到 `main`，GitHub Actions 会自动构建和部署。

也可以在 GitHub 网页上打开 `content/posts/`，通过 **Add file → Create new file** 创建 `文章目录/index.md`，或编辑已有 Markdown。提交到 `main` 后会走同一个发布流程。也可以使用上方写作台。

提交成功与部署成功是两个状态：请在仓库的 **Actions → Build and deploy blog** 中确认绿色成功标记，然后访问网站。

如果 Actions 没有出现新的运行，可在仓库目录执行：

```sh
gh workflow run pages.yaml --ref main
```

也可以在 GitHub 的 **Actions → Build and deploy blog → Run workflow** 中选择 `main`。需要本机 `gh` 已登录 GitHub。

## 4. 调整网站

| 要修改什么 | 文件 |
| --- | --- |
| 站名、GitHub / CSDN 链接、菜单 | `hugo.toml` |
| 首页侧栏、对话和实习章节链接 | `data/chat.toml` |
| 姓名和联系邮箱 | `content/about.md` |
| 对话首页布局和交互 | `layouts/home.html`、`assets/css/chat.css`、`assets/js/chat.js` |
| 字体、间距、颜色 | `assets/css/extended/blog.css` |
| FAQ | `content/faq.md` |
| 文章元信息展示 | `layouts/_partials/post_meta.html` |
| 自动构建和部署 | `.github/workflows/pages.yaml` |

站名为 **Ruii’s Margins**；它不影响 `xuxiaorui815.github.io` 域名。

## 5. 删除示例与回退

不需要排版示例时，删除 `content/posts/markdown-example/` 并提交。首页、搜索、标签与归档会自动更新。

如发布后发现问题，优先用 `git revert <提交号>` 创建回退提交，再合并到 `main`。不要用强制推送覆盖历史。
