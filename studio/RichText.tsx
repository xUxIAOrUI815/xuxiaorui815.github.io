import { useEffect, useRef, useState } from 'preact/hooks';
import type { EditorView } from '@milkdown/kit/prose/view';
import {
  Editor,
  defaultValueCtx,
  editorViewCtx,
  editorViewOptionsCtx,
  preserveSourceCtx,
  rootCtx,
} from '@milkdown/kit/core';
import {
  commonmark,
  createCodeBlockCommand,
  insertImageCommand,
  toggleEmphasisCommand,
  toggleLinkCommand,
  toggleStrongCommand,
  wrapInBlockquoteCommand,
  wrapInBulletListCommand,
  wrapInHeadingCommand,
  wrapInOrderedListCommand,
} from '@milkdown/kit/preset/commonmark';
import { gfm, toggleStrikethroughCommand } from '@milkdown/kit/preset/gfm';
import { history, redoCommand, undoCommand } from '@milkdown/kit/plugin/history';
import { clipboard } from '@milkdown/kit/plugin/clipboard';
import { callCommand, getMarkdown } from '@milkdown/kit/utils';
import '@milkdown/kit/prose/view/style/prosemirror.css';
import {
  Bold,
  Italic,
  Strikethrough,
  Heading2,
  Heading3,
  Pilcrow,
  TextQuote,
  List,
  ListOrdered,
  Link,
  ImagePlus,
  SquareCode,
  Undo2,
  Redo2,
} from 'lucide-preact';
import { imageURL } from './article.ts';
import type { Article } from './article.ts';

type Props = {
  article: Article;
  onBody: (value: string) => void;
  onFiles: (files: File[]) => Promise<string[]>;
  onFailure: (e: unknown) => void;
};

export default function RichText(props: Props) {
  const holder = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const current = useRef(props);
  current.current = props;
  const editor = useRef<Editor | null>(null);
  const [menu, setMenu] = useState<{ left: number; top: number }>();
  const [ready, setReady] = useState(false);

  async function addImages(files: File[]) {
    const names = await current.current.onFiles(files);
    for (const src of names) editor.current?.action(callCommand(insertImageCommand.key, { src }));
    editor.current?.action((ctx) => ctx.get(editorViewCtx).focus());
  }

  useEffect(() => {
    let active = true;
    const milk = Editor.make()
      .config((ctx) => {
        ctx.set(rootCtx, holder.current);
        ctx.set(defaultValueCtx, props.article.body);
        ctx.set(preserveSourceCtx, true);
        ctx.set(editorViewOptionsCtx, {
          attributes: { 'aria-label': '富文本正文', role: 'textbox', 'aria-multiline': 'true' },
          dispatchTransaction(this: EditorView, tr) {
            const view = this;
            const before = view.state.doc;
            view.updateState(view.state.apply(tr));
            if (editor.current && !before.eq(view.state.doc)) current.current.onBody(getMarkdown()(ctx));
          },
          nodeViews: {
            image(node) {
              const dom = document.createElement('img');
              dom.src = imageURL(current.current.article, node.attrs.src);
              dom.alt = node.attrs.alt;
              return { dom };
            },
          },
          handleKeyDown(view, event) {
            const { selection } = view.state;
            if (
              event.key === '/' &&
              !event.isComposing &&
              selection.empty &&
              !selection.$from.parent.content.size
            ) {
              const rect = view.coordsAtPos(selection.from);
              setMenu({
                left: Math.min(rect.left, innerWidth - 240),
                top: Math.min(rect.bottom + 6, innerHeight - 250),
              });
              return true;
            }
            setMenu(undefined);
            return false;
          },
          handlePaste(_, event) {
            const files = Array.from(event.clipboardData?.files ?? []);
            if (!files.length) return false;
            void addImages(files);
            return true;
          },
          handleDrop(_, event) {
            const files = Array.from(event.dataTransfer?.files ?? []);
            if (!files.length) return false;
            void addImages(files);
            return true;
          },
        });
      })
      .use(commonmark)
      .use(gfm)
      .use(history)
      .use(clipboard);
    milk
      .create()
      .then(() => {
        if (!active) {
          void milk.destroy();
          return;
        }
        editor.current = milk;
        setReady(true);
      })
      .catch((error) => {
        if (active) current.current.onFailure(error);
      });
    return () => {
      active = false;
      if (editor.current) void editor.current.destroy();
      editor.current = null;
    };
  }, []);

  const commands = [
    ['撤销', Undo2, () => callCommand(undoCommand.key)],
    ['重做', Redo2, () => callCommand(redoCommand.key)],
    ['正文', Pilcrow, () => callCommand(wrapInHeadingCommand.key, 0)],
    ['二级标题', Heading2, () => callCommand(wrapInHeadingCommand.key, 2)],
    ['三级标题', Heading3, () => callCommand(wrapInHeadingCommand.key, 3)],
    ['加粗', Bold, () => callCommand(toggleStrongCommand.key)],
    ['斜体', Italic, () => callCommand(toggleEmphasisCommand.key)],
    ['删除线', Strikethrough, () => callCommand(toggleStrikethroughCommand.key)],
    ['无序列表', List, () => callCommand(wrapInBulletListCommand.key)],
    ['有序列表', ListOrdered, () => callCommand(wrapInOrderedListCommand.key)],
    ['引用', TextQuote, () => callCommand(wrapInBlockquoteCommand.key)],
    ['代码块', SquareCode, () => callCommand(createCodeBlockCommand.key)],
    [
      '链接',
      Link,
      () => {
        const href = prompt('输入链接地址', 'https://');
        if (!href || !/^(https?:\/\/|mailto:|\/|#)/i.test(href)) return;
        return callCommand(toggleLinkCommand.key, { href });
      },
    ],
    ['插入图片', ImagePlus, () => input.current?.click()],
  ] as const;

  function buttons(slash: boolean) {
    return commands.map(([name, Icon, command], i) => {
      if (slash && [0, 1, 5, 6, 7].includes(i)) return;
      return (
        <button
          key={name}
          type="button"
          aria-label={name}
          title={name}
          disabled={!ready}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            setMenu(undefined);
            const action = command();
            if (action) editor.current?.action(action);
            editor.current?.action((ctx) => ctx.get(editorViewCtx).focus());
          }}
        >
          <Icon />
          {slash && name}
        </button>
      );
    });
  }

  return (
    <>
      <div class="tools" role="toolbar" aria-label="排版">
        {buttons(false)}
      </div>
      <input
        hidden
        type="file"
        ref={input}
        accept="image/png,image/jpeg,image/gif,image/webp"
        multiple
        onChange={(e) => {
          void addImages(Array.from(e.currentTarget.files ?? []));
          e.currentTarget.value = '';
        }}
      />
      {menu && (
        <>
          <div class="dismiss" onClick={() => setMenu(undefined)} />
          <div class="slash" style={menu}>
            {buttons(true)}
          </div>
        </>
      )}
      <div class={'body-editor' + (!props.article.body.trim() ? ' empty' : '')} ref={holder} />
    </>
  );
}
