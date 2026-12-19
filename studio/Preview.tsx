import MarkdownIt from 'markdown-it';
import { imageURL, type Article } from './article.ts';
import '../themes/PaperMod/assets/css/common/md-content.css';

const markdown = new MarkdownIt({ html: false, linkify: true });
const renderImage = markdown.renderer.rules.image!;
markdown.renderer.rules.image = (tokens, idx, options, env, self) => {
  const token = tokens[idx];
  token.attrSet('src', imageURL(env, token.attrGet('src') || ''));
  return renderImage(tokens, idx, options, env, self);
};
markdown.renderer.rules.link_open = (tokens, idx, options, _, self) => {
  tokens[idx].attrSet('target', '_blank');
  tokens[idx].attrSet('rel', 'noopener noreferrer');
  return self.renderToken(tokens, idx, options);
};

export default function Preview({ article }: { article: Article }) {
  const { meta, body } = article;
  return (
    <article class="preview">
      <h1>{meta.title || '未命名文章'}</h1>
      {meta.description && <p>{meta.description}</p>}
      <div class="muted">
        {new Date(meta.date).toLocaleDateString('zh-CN')}　·　{meta.tags.join('　')}
      </div>
      <div
        class="post-content md-content"
        dangerouslySetInnerHTML={{ __html: markdown.render(body, article) }}
      />
    </article>
  );
}
