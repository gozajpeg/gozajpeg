import { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';

const readmeHtmlCache = new Map();

function resolveRepoCoords(project) {
  if (project?.github) {
    try {
      const parts = new URL(project.github).pathname
        .split('/')
        .filter(Boolean);
      if (parts.length >= 2) {
        return { owner: parts[0], repo: parts[1].replace(/\.git$/i, '') };
      }
    } catch {
      /* fallback below */
    }
  }
  return { owner: 'gozajpeg', repo: project?.repo || '' };
}

function readCachedHtml(cacheKey) {
  if (readmeHtmlCache.has(cacheKey)) return readmeHtmlCache.get(cacheKey);
  try {
    const stored = window.sessionStorage.getItem(`readme-html:${cacheKey}`);
    if (stored) {
      readmeHtmlCache.set(cacheKey, stored);
      return stored;
    }
  } catch {
    /* ignore storage limits */
  }
  return null;
}

function writeCachedHtml(cacheKey, html) {
  readmeHtmlCache.set(cacheKey, html);
  try {
    window.sessionStorage.setItem(`readme-html:${cacheKey}`, html);
  } catch {
    /* ignore storage limits */
  }
}

function sanitizeAndResolveReadmeHtml(rawHtml, owner, repo) {
  if (!rawHtml || typeof DOMParser === 'undefined') return '';

  const rawBase = `https://raw.githubusercontent.com/${owner}/${repo}/HEAD/`;
  const blobBase = `https://github.com/${owner}/${repo}/blob/HEAD/`;
  const doc = new DOMParser().parseFromString(rawHtml, 'text/html');

  doc
    .querySelectorAll('script, style, iframe, object, embed, form, meta, link, base')
    .forEach((el) => el.remove());

  doc.querySelectorAll('a.anchor').forEach((anchor) => {
    const rawId = anchor.getAttribute('id') || anchor.getAttribute('href')?.replace(/^#/, '');
    const heading =
      anchor.closest('.markdown-heading')?.querySelector('h1, h2, h3, h4, h5, h6') ||
      anchor.parentElement;
    if (rawId && heading && !heading.id) {
      heading.id = rawId.replace(/^user-content-/, '');
    }
    anchor.remove();
  });

  doc.querySelectorAll('math-renderer').forEach((mathEl) => {
    const txt = (mathEl.textContent || '').trim();
    const expMatch = txt.match(/^\$([a-zA-Z0-9]+)\^\{?([a-zA-Z0-9+-]+)\}?\$$/);
    if (expMatch) {
      const code = doc.createElement('code');
      code.textContent = expMatch[1];
      const sup = doc.createElement('sup');
      sup.textContent = expMatch[2];
      code.appendChild(sup);
      mathEl.replaceWith(code);
    }
  });

  doc.body.querySelectorAll('*').forEach((el) => {
    Array.from(el.attributes).forEach((attr) => {
      const name = attr.name.toLowerCase();
      if (name.startsWith('on') || name === 'srcdoc') {
        el.removeAttribute(attr.name);
      }
    });

    if (el.tagName === 'IMG') {
      const src = (el.getAttribute('src') || '').trim();
      if (src && !/^(https?:\/\/|data:image\/)/i.test(src)) {
        try {
          el.setAttribute('src', new URL(src.replace(/^\.?\//, ''), rawBase).href);
        } catch {
          el.removeAttribute('src');
        }
      }
      el.setAttribute('loading', 'lazy');
      el.setAttribute('decoding', 'async');
    }

    if (el.tagName === 'A') {
      const href = (el.getAttribute('href') || '').trim();
      if (!href || /^(javascript|vbscript|data):/i.test(href)) {
        el.removeAttribute('href');
      } else if (!href.startsWith('#') && !/^(https?:\/\/|mailto:)/i.test(href)) {
        const cleanRel = href.replace(/^\.?\//, '');
        const base = /\.(png|jpe?g|webp|gif|svg)(\?.*)?$/i.test(cleanRel)
          ? rawBase
          : blobBase;
        try {
          el.setAttribute('href', new URL(cleanRel, base).href);
        } catch {
          el.removeAttribute('href');
        }
      }

      const finalHref = el.getAttribute('href') || '';
      if (/^https?:\/\//i.test(finalHref)) {
        el.setAttribute('target', '_blank');
        el.setAttribute('rel', 'noopener noreferrer');
      }
    }
  });

  const article = doc.querySelector('article.markdown-body') || doc.body;
  return article.innerHTML;
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function renderInlineMarkdown(text) {
  return text
    .replace(/!\[([^\]]*)\]\(([^)]+)\)/g, '<img src="$2" alt="$1" />')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2">$1</a>')
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\*(.+?)\*/g, '<em>$1</em>');
}

// ponytail: minimal fallback parser used only when api.github.com hits its 60 req/hr unauthenticated IP rate limit
function fallbackMarkdownToHtml(markdown) {
  if (!markdown) return '';

  // Normalize accidental line breaks inside HTML opening tags (e.g. <td width="200\n" valign="middle">)
  let raw = markdown.replace(/<([a-zA-Z][a-zA-Z0-9-]*)(\s[^>]*?)>/g, (match) =>
    match.replace(/\r?\n\s*/g, ' ')
  );

  const codeBlocks = [];
  raw = raw.replace(/^[ \t>]*```([a-z0-9_-]*)\r?\n([\s\S]*?)^[ \t>]*```/gim, (_, _lang, code) => {
    const cleanCode = code.replace(/^[ \t]*>[ \t]?/gm, '').trimEnd();
    const idx = codeBlocks.length;
    codeBlocks.push(`<pre><code>${escapeHtml(cleanCode)}</code></pre>`);
    return `\n__CODE_BLOCK_${idx}__\n`;
  });

  const lines = raw.split(/\r?\n/);
  const out = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    const codeMatch = trimmed.match(/^__CODE_BLOCK_(\d+)__$/);
    if (codeMatch) {
      out.push(codeBlocks[Number(codeMatch[1])]);
      i++;
      continue;
    }

    // GFM Tables
    if (
      trimmed.includes('|') &&
      i + 1 < lines.length &&
      /^\s*\|?[\s:-]+\|[\s|:-]*$/.test(lines[i + 1])
    ) {
      const parseCells = (row) =>
        row
          .trim()
          .replace(/^\|/, '')
          .replace(/\|$/, '')
          .split('|')
          .map((c) => renderInlineMarkdown(c.trim()));

      const headers = parseCells(line);
      i += 2;
      const bodyRows = [];
      while (i < lines.length && lines[i].trim().includes('|')) {
        bodyRows.push(parseCells(lines[i]));
        i++;
      }
      out.push(
        `<markdown-accessiblity-table><table><thead><tr>${headers
          .map((h) => `<th>${h}</th>`)
          .join('')}</tr></thead><tbody>${bodyRows
          .map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`)
          .join('')}</tbody></table></markdown-accessiblity-table>`
      );
      continue;
    }

    // Blockquotes & GitHub Alerts (> [!TIP], > [!NOTE], etc.)
    if (/^>\s?/.test(trimmed)) {
      const quoteLines = [];
      while (i < lines.length && /^>\s?/.test(lines[i].trim())) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i++;
      }
      const alertMatch = quoteLines[0]?.match(/^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]/i);
      if (alertMatch) {
        const kind = alertMatch[1].toLowerCase();
        const label = kind.charAt(0).toUpperCase() + kind.slice(1);
        const body = fallbackMarkdownToHtml(quoteLines.slice(1).join('\n'));
        out.push(
          `<div class="markdown-alert markdown-alert-${kind}"><p class="markdown-alert-title">${label}</p>${body}</div>`
        );
      } else {
        out.push(`<blockquote>${fallbackMarkdownToHtml(quoteLines.join('\n'))}</blockquote>`);
      }
      continue;
    }

    // Headings
    const headingMatch = trimmed.match(/^(#{1,6})\s+(.*)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      out.push(`<h${level}>${renderInlineMarkdown(headingMatch[2])}</h${level}>`);
      i++;
      continue;
    }

    if (/^---+$/.test(trimmed)) {
      out.push('<hr />');
      i++;
      continue;
    }

    // Unordered Lists
    if (/^[-*]\s+/.test(trimmed)) {
      const items = [];
      while (i < lines.length && /^\s*[-*]\s+/.test(lines[i])) {
        items.push(`<li>${renderInlineMarkdown(lines[i].replace(/^\s*[-*]\s+/, ''))}</li>`);
        i++;
      }
      out.push(`<ul>${items.join('')}</ul>`);
      continue;
    }

    // Ordered Lists
    if (/^\d+\.\s+/.test(trimmed)) {
      const items = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        items.push(`<li>${renderInlineMarkdown(lines[i].replace(/^\s*\d+\.\s+/, ''))}</li>`);
        i++;
      }
      out.push(`<ol>${items.join('')}</ol>`);
      continue;
    }

    // Raw HTML line
    if (trimmed.startsWith('<')) {
      out.push(line);
      i++;
      continue;
    }

    out.push(`<p>${renderInlineMarkdown(line)}</p>`);
    i++;
  }

  return out.join('\n');
}

export default function ReadmeFrameModal({ project, isOpen, onClose }) {
  const [fetchedState, setFetchedState] = useState({
    key: null,
    html: '',
    error: false,
  });
  const scrollContainerRef = useRef(null);

  const { owner, repo } = resolveRepoCoords(project);
  const cacheKey = `${owner}/${repo}`;
  const cachedHtml = isOpen && project && repo ? readCachedHtml(cacheKey) : null;

  const isResolved = Boolean(cachedHtml) || fetchedState.key === cacheKey;
  const loading = Boolean(isOpen && project && repo && !isResolved);
  const hasError = !cachedHtml && fetchedState.key === cacheKey && fetchedState.error;
  const renderedHtml = cachedHtml ?? (fetchedState.key === cacheKey ? fetchedState.html : '');

  useEffect(() => {
    if (!isOpen || !project) return;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, project, onClose]);

  useEffect(() => {
    if (!isOpen || !project || !repo || cachedHtml) return;

    let isMounted = true;
    const githubRenderedApiUrl = `https://api.github.com/repos/${owner}/${repo}/readme`;
    const rawGithubUrl = `https://raw.githubusercontent.com/${owner}/${repo}/HEAD/README.md`;
    const npmPackage = project.npm ? project.npm.split('/package/')[1] : null;
    const npmFallbackUrl = npmPackage
      ? `https://cdn.jsdelivr.net/npm/${npmPackage}/README.md`
      : null;

    const loadPreview = async () => {
      // 1. Primary: Official GitHub-rendered README HTML preview
      try {
        const res = await fetch(githubRenderedApiUrl, {
          headers: { Accept: 'application/vnd.github.html+json' },
        });
        if (!res.ok) throw new Error(`GitHub API HTTP ${res.status}`);
        const apiHtml = await res.text();
        const cleanHtml = sanitizeAndResolveReadmeHtml(apiHtml, owner, repo);

        if (isMounted) {
          writeCachedHtml(cacheKey, cleanHtml);
          setFetchedState({ key: cacheKey, html: cleanHtml, error: false });
        }
        return;
      } catch {
        /* Fall back to raw README if GitHub API is rate-limited */
      }

      // 2. Fallback: Raw GitHub HEAD or jsDelivr npm CDN
      for (const fallbackUrl of [rawGithubUrl, npmFallbackUrl].filter(Boolean)) {
        try {
          const rawRes = await fetch(fallbackUrl);
          if (!rawRes.ok) continue;
          const rawMd = await rawRes.text();
          const cleanHtml = sanitizeAndResolveReadmeHtml(
            fallbackMarkdownToHtml(rawMd),
            owner,
            repo
          );

          if (isMounted) {
            writeCachedHtml(cacheKey, cleanHtml);
            setFetchedState({ key: cacheKey, html: cleanHtml, error: false });
          }
          return;
        } catch {
          /* try next fallback */
        }
      }

      if (isMounted) {
        setFetchedState({ key: cacheKey, html: '', error: true });
      }
    };

    loadPreview();

    return () => {
      isMounted = false;
    };
  }, [isOpen, project, owner, repo, cacheKey, cachedHtml]);

  const handleContentClick = (e) => {
    const anchor = e.target.closest('a[href^="#"]');
    if (!anchor || !scrollContainerRef.current) return;
    e.preventDefault();
    const targetId = decodeURIComponent(anchor.getAttribute('href').slice(1)).replace(
      /^user-content-/,
      ''
    );
    if (!targetId) return;
    const targetEl =
      scrollContainerRef.current.querySelector(`#${CSS.escape(targetId)}`) ||
      scrollContainerRef.current.querySelector(`#user-content-${CSS.escape(targetId)}`);
    if (targetEl) {
      targetEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  if (typeof document === 'undefined') return null;

  return createPortal(
    <AnimatePresence>
      {isOpen && project && (
        <motion.div
          key="readme-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18, ease: 'easeOut' }}
          className="fixed inset-0 z-[99990] flex items-center justify-center p-4 sm:p-6 bg-black/50 backdrop-blur-xs"
          onClick={onClose}
        >
          <motion.div
            key="readme-dialog"
            initial={{ opacity: 0, scale: 0.97, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 8 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            onClick={(e) => e.stopPropagation()}
            className="relative w-full max-w-3xl h-[80vh] max-h-[760px] theme-surface rounded-2xl border border-border-strong flex flex-col overflow-hidden shadow-xl"
            role="dialog"
            aria-modal="true"
            aria-label={`${project.name} documentation`}
          >
            <div className="flex items-center justify-between px-5 sm:px-6 py-3.5 border-b border-border shrink-0">
              <div className="flex items-baseline gap-2 min-w-0">
                <span className="font-sans text-sm font-semibold text-ink truncate">
                  {project.name}
                </span>
                {project.categories?.length > 0 && (
                  <span className="font-sans text-xs text-ink-muted hidden sm:inline-block">
                    · {project.categories.join(' · ')}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2">
                {project.website && (
                  <a
                    href={project.website}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="h-8 px-3 rounded-xl bg-ink text-bg font-sans text-xs font-semibold hover:opacity-90 transition-opacity no-underline inline-flex items-center"
                  >
                    Live Site
                  </a>
                )}
                <a
                  href={project.github}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="h-8 px-3 rounded-xl border border-border hover:border-border-strong font-sans text-xs font-medium text-ink-soft hover:text-ink transition-colors no-underline hidden sm:inline-flex items-center"
                >
                  GitHub
                </a>
                {project.npm && (
                  <a
                    href={project.npm}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="h-8 px-3 rounded-xl border border-border hover:border-border-strong font-sans text-xs font-medium text-ink-soft hover:text-ink transition-colors no-underline hidden sm:inline-flex items-center"
                  >
                    npm
                  </a>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  className="h-8 px-3.5 rounded-xl bg-ink text-bg font-sans text-xs font-semibold cursor-pointer border-none hover:opacity-90 transition-opacity"
                  aria-label="Close README documentation viewer"
                >
                  Close
                </button>
              </div>
            </div>

            <div
              ref={scrollContainerRef}
              onClick={handleContentClick}
              className="flex-1 overflow-y-auto p-6 sm:p-8"
            >
              {loading ? (
                <div className="flex items-center justify-center h-full font-sans text-xs text-ink-muted">
                  Loading README preview...
                </div>
              ) : hasError ? (
                <div className="flex flex-col items-center justify-center py-16 px-4 text-center gap-4">
                  <div className="flex flex-col gap-1.5 max-w-sm">
                    <h4 className="font-sans text-base font-semibold text-ink m-0">
                      Documentation unavailable
                    </h4>
                    <p className="font-sans text-xs text-ink-soft leading-relaxed m-0">
                      Could not load the README from GitHub or npm. You can view the project directly on its repository:
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <a
                      href={project.github}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="h-9 px-4 rounded-xl bg-ink text-bg font-sans text-xs font-semibold hover:opacity-90 inline-flex items-center no-underline transition-opacity"
                    >
                      View on GitHub
                    </a>
                    {project.npm && (
                      <a
                        href={project.npm}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="h-9 px-4 rounded-xl border border-border hover:border-border-strong text-ink font-sans text-xs font-medium inline-flex items-center no-underline transition-colors"
                      >
                        View on npm
                      </a>
                    )}
                  </div>
                </div>
              ) : (
                <div
                  className="readme-content font-sans text-sm text-ink-soft leading-relaxed"
                  dangerouslySetInnerHTML={{ __html: renderedHtml }}
                />
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
}
