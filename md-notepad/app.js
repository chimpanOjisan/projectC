(() => {
  'use strict';

  // =========================================================
  // 初期YAML設定サンプル（完全オフライン・メモリ保持）
  // =========================================================
  const DEFAULT_YAML_CONFIG = `# YAMLカスタム設定ファイル
# ・snippets: ツールバーに定型文ボタンを追加します
# ・rules: プレビュー表示時の独自記法を追加します

snippets:
  - label: "★重要"
    insert: "> **【重要】** "
  - label: "マーカー"
    insert: "==ハイライト=="
  - label: "日報枠"
    insert: "## 本日の作業\\n- [ ] タスク1\\n- [ ] タスク2\\n\\n## メモ\\n"

rules:
  - name: "黄色マーカー"
    pattern: "==(.+?)=="
    html: '<mark class="custom-mark" data-md-wrap="==">$1</mark>'
  - name: "重要バッジ"
    pattern: "\\[重要\\]"
    html: '<span class="custom-badge-red" data-md-raw="[重要]">重要</span>'
  - name: "確認バッジ"
    pattern: "\\[確認\\]"
    html: '<span class="custom-badge-blue" data-md-raw="[確認]">確認</span>'
  - name: "完了バッジ"
    pattern: "\\[完了\\]"
    html: '<span class="custom-badge-green" data-md-raw="[完了]">完了</span>'
`;

  // =========================================================
  // DOM要素
  // =========================================================
  const editor = document.getElementById('editor');
  const previewWrapper = document.getElementById('previewWrapper');
  const preview = document.getElementById('preview');
  const floatingMenu = document.getElementById('floatingMenu');
  const tabsList = document.getElementById('tabsList');
  const newTabBtn = document.getElementById('newTabBtn');
  const fileNameInput = document.getElementById('fileNameInput');
  const fileExtSelect = document.getElementById('fileExtSelect');
  const dirtyIndicator = document.getElementById('dirtyIndicator');
  const fileInput = document.getElementById('fileInput');
  const yamlFileInput = document.getElementById('yamlFileInput');

  const openBtn = document.getElementById('openBtn');
  const saveBtn = document.getElementById('saveBtn');
  const toggleModeBtn = document.getElementById('toggleModeBtn');
  const modeIcon = document.getElementById('modeIcon');
  const modeLabel = document.getElementById('modeLabel');
  const themeBtn = document.getElementById('themeBtn');
  const yamlBtn = document.getElementById('yamlBtn');

  const toolbar = document.getElementById('toolbar');
  const customToolbarContainer = document.getElementById('customToolbarContainer');
  const dropOverlay = document.getElementById('dropOverlay');

  const statusMode = document.getElementById('statusMode');
  const charCount = document.getElementById('charCount');
  const lineCount = document.getElementById('lineCount');

  // YAMLモーダル関連
  const yamlModal = document.getElementById('yamlModal');
  const yamlEditor = document.getElementById('yamlEditor');
  const yamlStatus = document.getElementById('yamlStatus');
  const closeYamlModalBtn = document.getElementById('closeYamlModalBtn');
  const cancelYamlBtn = document.getElementById('cancelYamlBtn');
  const applyYamlBtn = document.getElementById('applyYamlBtn');
  const loadYamlFileBtn = document.getElementById('loadYamlFileBtn');
  const downloadYamlBtn = document.getElementById('downloadYamlBtn');
  const resetYamlBtn = document.getElementById('resetYamlBtn');

  // =========================================================
  // アプリ状態（すべてメモリ内のみで保持）
  // =========================================================
  let tabCounter = 1;
  let tabs = [];
  let activeTabId = null;
  let isDark = false;
  let currentYamlText = DEFAULT_YAML_CONFIG;
  let customConfig = { snippets: [], rules: [] };
  let isSyncingPreview = false;

  // =========================================================
  // 軽量YAMLパーサー（外部ライブラリ不使用）
  // =========================================================
  function unescapeYamlString(str) {
    let s = str.trim();
    if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
      const quote = s[0];
      s = s.slice(1, -1);
      if (quote === '"') {
        s = s.replace(/\\n/g, '\n').replace(/\\t/g, '\t').replace(/\\"/g, '"').replace(/\\\\/g, '\\');
      }
    }
    return s;
  }

  function parseCustomYaml(yamlText) {
    const result = { snippets: [], rules: [] };
    const lines = yamlText.replace(/\r\n/g, '\n').split('\n');
    let currentSection = null;
    let currentItem = null;

    for (let i = 0; i < lines.length; i++) {
      const rawLine = lines[i];
      const trimmed = rawLine.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;

      // トップレベルキー
      if (!rawLine.startsWith(' ') && !rawLine.startsWith('\t')) {
        if (trimmed === 'snippets:') {
          currentSection = 'snippets';
          currentItem = null;
          continue;
        }
        if (trimmed === 'rules:') {
          currentSection = 'rules';
          currentItem = null;
          continue;
        }
      }

      if (!currentSection) continue;

      // 配列アイテム開始 "- key: value"
      const itemMatch = trimmed.match(/^-\s*([a-zA-Z0-9_]+)\s*:\s*(.*)$/);
      if (itemMatch) {
        currentItem = {};
        currentItem[itemMatch[1]] = unescapeYamlString(itemMatch[2]);
        result[currentSection].push(currentItem);
        continue;
      }

      // アイテム内のプロパティ "key: value"
      const propMatch = trimmed.match(/^([a-zA-Z0-9_]+)\s*:\s*(.*)$/);
      if (propMatch && currentItem) {
        currentItem[propMatch[1]] = unescapeYamlString(propMatch[2]);
      }
    }

    // バリデーション＆正規表現コンパイル
    const compiledRules = [];
    for (const rule of result.rules) {
      if (!rule.pattern || !rule.html) continue;
      try {
        compiledRules.push({
          name: rule.name || 'custom',
          regex: new RegExp(rule.pattern, 'g'),
          html: rule.html
        });
      } catch (e) {
        throw new Error(`ルール「${rule.name || rule.pattern}」の正規表現が不正です: ${e.message}`);
      }
    }

    return {
      snippets: result.snippets.filter((s) => s.label && typeof s.insert === 'string'),
      rules: compiledRules
    };
  }

  function renderCustomToolbar() {
    customToolbarContainer.innerHTML = '';
    if (!customConfig.snippets.length) return;

    const sep = document.createElement('span');
    sep.className = 'tool-sep';
    customToolbarContainer.appendChild(sep);

    customConfig.snippets.forEach((snippet) => {
      const btn = document.createElement('button');
      btn.className = 'tool-btn custom-tool-btn';
      btn.textContent = snippet.label;
      btn.title = `定型文を挿入: ${snippet.insert.replace(/\n/g, ' ')}`;
      btn.addEventListener('click', () => {
        insertTextInCurrentMode(snippet.insert);
      });
      customToolbarContainer.appendChild(btn);
    });
  }

  // =========================================================
  // タブ管理
  // =========================================================
  function getActiveTab() {
    return tabs.find((t) => t.id === activeTabId) || null;
  }

  function isTabDirty(tab) {
    return tab.content !== tab.savedContent;
  }

  function hasAnyDirtyTab() {
    return tabs.some((t) => isTabDirty(t));
  }

  function createTab({ name = `memo_${tabCounter++}`, ext = '.md', content = '', savedContent = '', mode = 'edit' } = {}) {
    const id = `tab_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const tab = { id, name, ext, content, savedContent, mode };
    tabs.push(tab);
    switchTab(id);
    return tab;
  }

  function switchTab(id) {
    const tab = tabs.find((t) => t.id === id);
    if (!tab) return;
    activeTabId = id;

    fileNameInput.value = tab.name;
    fileExtSelect.value = tab.ext;
    editor.value = tab.content;

    applyModeUI(tab.mode, false);
    if (tab.mode === 'preview') {
      renderPreviewFromMarkdown(tab.content);
    }

    renderTabs();
    updateStatus();
  }

  function closeTab(id) {
    const idx = tabs.findIndex((t) => t.id === id);
    if (idx === -1) return;
    const tab = tabs[idx];

    if (isTabDirty(tab)) {
      const ok = window.confirm(`「${tab.name}${tab.ext}」には未保存の変更があります。閉じてもよろしいですか？`);
      if (!ok) return;
    }

    tabs.splice(idx, 1);
    if (tabs.length === 0) {
      createTab();
      return;
    }

    if (activeTabId === id) {
      const nextTab = tabs[Math.min(idx, tabs.length - 1)];
      switchTab(nextTab.id);
    } else {
      renderTabs();
    }
  }

  function renderTabs() {
    tabsList.innerHTML = '';
    tabs.forEach((tab) => {
      const el = document.createElement('div');
      el.className = `tab-item${tab.id === activeTabId ? ' active' : ''}`;
      el.title = `${tab.name}${tab.ext}`;

      const titleSpan = document.createElement('span');
      titleSpan.className = 'tab-title';
      titleSpan.textContent = `${tab.name}${tab.ext}`;
      el.appendChild(titleSpan);

      if (isTabDirty(tab)) {
        const dirtySpan = document.createElement('span');
        dirtySpan.className = 'tab-dirty';
        dirtySpan.textContent = '●';
        dirtySpan.title = '未保存の変更があります';
        el.appendChild(dirtySpan);
      }

      const closeBtn = document.createElement('button');
      closeBtn.className = 'tab-close';
      closeBtn.textContent = '✕';
      closeBtn.title = 'タブを閉じる';
      closeBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        closeTab(tab.id);
      });
      el.appendChild(closeBtn);

      el.addEventListener('click', () => {
        if (tab.id !== activeTabId) switchTab(tab.id);
      });

      tabsList.appendChild(el);
    });
  }

  function updateStatus() {
    const tab = getActiveTab();
    if (!tab) return;

    const text = tab.content;
    const chars = text.length;
    const lines = text === '' ? 1 : text.split('\n').length;

    charCount.textContent = `${chars.toLocaleString()} 文字`;
    lineCount.textContent = `${lines.toLocaleString()} 行`;
    statusMode.textContent = tab.mode === 'preview' ? 'モード: プレビュー（直接編集可）' : 'モード: ソース編集';

    if (isTabDirty(tab)) {
      dirtyIndicator.classList.remove('hidden');
    } else {
      dirtyIndicator.classList.add('hidden');
    }
  }

  // =========================================================
  // モード切替 (VS Code風 Ctrl + Shift + V)
  // =========================================================
  function applyModeUI(mode, focusTarget = true) {
    if (mode === 'preview') {
      editor.classList.add('hidden');
      previewWrapper.classList.remove('hidden');
      toggleModeBtn.classList.add('active');
      modeIcon.textContent = '📝';
      modeLabel.textContent = 'ソース編集';
      if (focusTarget) preview.focus();
    } else {
      previewWrapper.classList.add('hidden');
      editor.classList.remove('hidden');
      toggleModeBtn.classList.remove('active');
      modeIcon.textContent = '👁️';
      modeLabel.textContent = 'プレビュー';
      if (focusTarget) editor.focus();
    }
  }

  function toggleMode() {
    const tab = getActiveTab();
    if (!tab) return;

    if (tab.mode === 'edit') {
      tab.mode = 'preview';
      renderPreviewFromMarkdown(tab.content);
      applyModeUI('preview', true);
    } else {
      // プレビュー側の最新内容を確実に同期してから戻る
      syncPreviewToSource();
      tab.mode = 'edit';
      editor.value = tab.content;
      applyModeUI('edit', true);
    }
    updateStatus();
  }

  // =========================================================
  // Markdown -> HTML パーサー（完全オフライン・XSS安全）
  // =========================================================
  function escapeHtml(str) {
    return str
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function sanitizeUrl(url) {
    const trimmed = url.trim();
    if (/^(https?:\/\/|mailto:|#|\/|\.)/i.test(trimmed)) {
      return escapeHtml(trimmed);
    }
    return '#';
  }

  function parseInline(text) {
    // インラインコードを退避
    const codes = [];
    let processed = text.replace(/`([^`]+?)`/g, (_, code) => {
      const idx = codes.length;
      codes.push(`<code>${escapeHtml(code)}</code>`);
      return `\u0000CODE${idx}\u0000`;
    });

    processed = escapeHtml(processed);

    // リンク [text](url)
    processed = processed.replace(/\[([^\]]+?)\]\(([^)]+?)\)/g, (_, label, url) => {
      return `<a href="${sanitizeUrl(url)}" target="_blank" rel="noopener noreferrer">${label}</a>`;
    });

    // 太字・斜体・打ち消し線
    processed = processed.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
    processed = processed.replace(/__(.+?)__/g, '<strong>$1</strong>');
    processed = processed.replace(/~~(.+?)~~/g, '<del>$1</del>');
    processed = processed.replace(/(^|[^*])\*([^*]+?)\*(?!\*)/g, '$1<em>$2</em>');

    // YAMLカスタムルールを適用
    for (const rule of customConfig.rules) {
      processed = processed.replace(rule.regex, rule.html);
    }

    // インラインコードを復元
    processed = processed.replace(/\u0000CODE(\d+)\u0000/g, (_, idx) => codes[Number(idx)]);
    return processed;
  }

  function markdownToHtml(md) {
    const normalized = md.replace(/\r\n/g, '\n');
    const lines = normalized.split('\n');
    const htmlBlocks = [];
    let i = 0;

    while (i < lines.length) {
      const line = lines[i];

      // 空行スキップ
      if (line.trim() === '') {
        i++;
        continue;
      }

      // コードブロック ```
      const fenceMatch = line.match(/^```(.*)$/);
      if (fenceMatch) {
        const lang = fenceMatch[1].trim();
        const codeLines = [];
        i++;
        while (i < lines.length && !lines[i].match(/^```\s*$/)) {
          codeLines.push(lines[i]);
          i++;
        }
        i++; // 閉じ ``` をスキップ
        const langAttr = lang ? ` data-lang="${escapeHtml(lang)}"` : '';
        htmlBlocks.push(`<pre${langAttr}><code>${escapeHtml(codeLines.join('\n'))}</code></pre>`);
        continue;
      }

      // 水平線
      if (/^(\-{3,}|\*{3,}|_{3,})\s*$/.test(line.trim())) {
        htmlBlocks.push('<hr>');
        i++;
        continue;
      }

      // 見出し #
      const headingMatch = line.match(/^(#{1,6})\s+(.*)$/);
      if (headingMatch) {
        const level = headingMatch[1].length;
        htmlBlocks.push(`<h${level}>${parseInline(headingMatch[2])}</h${level}>`);
        i++;
        continue;
      }

      // 引用 >
      if (/^>\s?/.test(line)) {
        const quoteLines = [];
        while (i < lines.length && /^>\s?/.test(lines[i])) {
          quoteLines.push(lines[i].replace(/^>\s?/, ''));
          i++;
        }
        htmlBlocks.push(`<blockquote><p>${quoteLines.map((l) => parseInline(l)).join('<br>')}</p></blockquote>`);
        continue;
      }

      // テーブル | a | b |
      if (
        line.includes('|') &&
        i + 1 < lines.length &&
        /^\s*\|?(\s*:?-{2,}:?\s*\|)+\s*:?-{2,}:?\s*\|?\s*$/.test(lines[i + 1])
      ) {
        const splitRow = (rowStr) =>
          rowStr
            .trim()
            .replace(/^\|/, '')
            .replace(/\|$/, '')
            .split('|')
            .map((cell) => cell.trim());

        const headers = splitRow(line);
        i += 2; // ヘッダーと区切り線をスキップ
        const bodyRows = [];
        while (i < lines.length && lines[i].includes('|') && lines[i].trim() !== '') {
          bodyRows.push(splitRow(lines[i]));
          i++;
        }

        const thead = `<thead><tr>${headers.map((h) => `<th>${parseInline(h)}</th>`).join('')}</tr></thead>`;
        const tbody = bodyRows.length
          ? `<tbody>${bodyRows
              .map((row) => `<tr>${headers.map((_, idx) => `<td>${parseInline(row[idx] || '')}</td>`).join('')}</tr>`)
              .join('')}</tbody>`
          : '<tbody></tbody>';

        htmlBlocks.push(`<table>${thead}${tbody}</table>`);
        continue;
      }

      // 箇条書き・タスクリスト・番号付きリスト
      const ulMatch = line.match(/^(\s*)([-*+])\s+(.*)$/);
      const olMatch = line.match(/^(\s*)(\d+)\.\s+(.*)$/);
      if (ulMatch || olMatch) {
        const isOrdered = Boolean(olMatch);
        const tag = isOrdered ? 'ol' : 'ul';
        const items = [];

        while (i < lines.length) {
          const cur = lines[i];
          const m = isOrdered ? cur.match(/^\s*\d+\.\s+(.*)$/) : cur.match(/^\s*[-*+]\s+(.*)$/);
          if (!m) break;

          const itemText = m[1];
          const taskMatch = !isOrdered ? itemText.match(/^\[( |x|X)\]\s*(.*)$/) : null;
          if (taskMatch) {
            const checked = taskMatch[1].toLowerCase() === 'x';
            items.push(
              `<li class="task-item"><input type="checkbox"${checked ? ' checked' : ''}><span>${parseInline(taskMatch[2])}</span></li>`
            );
          } else {
            items.push(`<li>${parseInline(itemText)}</li>`);
          }
          i++;
        }
        htmlBlocks.push(`<${tag}>${items.join('')}</${tag}>`);
        continue;
      }

      // 通常段落
      const paraLines = [];
      while (
        i < lines.length &&
        lines[i].trim() !== '' &&
        !/^(#{1,6}\s|```|>\s?|[-*+]\s|\d+\.\s|(\-{3,}|\*{3,}|_{3,})\s*$)/.test(lines[i])
      ) {
        paraLines.push(lines[i]);
        i++;
      }
      htmlBlocks.push(`<p>${paraLines.map((l) => parseInline(l)).join('<br>')}</p>`);
    }

    if (htmlBlocks.length === 0) {
      return '<p><br></p>';
    }
    return htmlBlocks.join('\n');
  }

  function renderPreviewFromMarkdown(md) {
    isSyncingPreview = true;
    preview.innerHTML = markdownToHtml(md);
    isSyncingPreview = false;
  }

  // =========================================================
  // HTML -> Markdown 逆変換（プレビュー直接編集の同期エンジン）
  // =========================================================
  function inlineNodesToMarkdown(node) {
    if (node.nodeType === Node.TEXT_NODE) {
      return node.nodeValue.replace(/\u00A0/g, ' ');
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return '';

    const tag = node.tagName.toLowerCase();

    // YAMLカスタムルールの逆変換属性
    if (node.dataset && node.dataset.mdRaw) {
      return node.dataset.mdRaw;
    }
    if (node.dataset && node.dataset.mdWrap) {
      const wrap = node.dataset.mdWrap;
      const inner = Array.from(node.childNodes).map(inlineNodesToMarkdown).join('');
      return `${wrap}${inner}${wrap}`;
    }

    if (tag === 'br') return '\n';
    if (tag === 'input' && node.type === 'checkbox') return '';

    const childrenMd = Array.from(node.childNodes).map(inlineNodesToMarkdown).join('');

    switch (tag) {
      case 'strong':
      case 'b':
        return childrenMd ? `**${childrenMd}**` : '';
      case 'em':
      case 'i':
        return childrenMd ? `*${childrenMd}*` : '';
      case 'del':
      case 's':
      case 'strike':
        return childrenMd ? `~~${childrenMd}~~` : '';
      case 'code':
        return childrenMd ? `\`${childrenMd}\`` : '';
      case 'mark':
        return childrenMd ? `==${childrenMd}==` : '';
      case 'a': {
        const href = node.getAttribute('href') || '#';
        return `[${childrenMd}](${href})`;
      }
      default:
        return childrenMd;
    }
  }

  function tableToMarkdown(tableEl) {
    const rows = Array.from(tableEl.querySelectorAll('tr'));
    if (rows.length === 0) return '';

    const matrix = rows.map((tr) =>
      Array.from(tr.querySelectorAll('th, td')).map((cell) =>
        inlineNodesToMarkdown(cell).replace(/\n+/g, ' ').replace(/\|/g, '\\|').trim()
      )
    );

    const colCount = Math.max(...matrix.map((r) => r.length), 1);
    const padRow = (r) => {
      const padded = [];
      for (let c = 0; c < colCount; c++) padded.push(r[c] || '');
      return `| ${padded.join(' | ')} |`;
    };

    const header = padRow(matrix[0]);
    const sep = `| ${Array(colCount).fill('---').join(' | ')} |`;
    const body = matrix.slice(1).map(padRow);
    return [header, sep, ...body].join('\n');
  }

  function listToMarkdown(listEl, ordered) {
    const items = Array.from(listEl.children).filter((el) => el.tagName.toLowerCase() === 'li');
    return items
      .map((li, idx) => {
        const checkbox = li.querySelector('input[type="checkbox"]');
        let content = '';
        li.childNodes.forEach((child) => {
          if (child === checkbox) return;
          content += inlineNodesToMarkdown(child);
        });
        content = content.replace(/\n+$/, '').trim();

        if (checkbox && !ordered) {
          const mark = checkbox.checked ? 'x' : ' ';
          return `- [${mark}] ${content}`;
        }
        return ordered ? `${idx + 1}. ${content}` : `- ${content}`;
      })
      .join('\n');
  }

  function htmlToMarkdown(rootEl) {
    const blocks = [];

    Array.from(rootEl.childNodes).forEach((node) => {
      if (node.nodeType === Node.TEXT_NODE) {
        const t = node.nodeValue.replace(/\u00A0/g, ' ').trim();
        if (t) blocks.push(t);
        return;
      }
      if (node.nodeType !== Node.ELEMENT_NODE) return;

      const tag = node.tagName.toLowerCase();

      if (/^h[1-6]$/.test(tag)) {
        const level = Number(tag[1]);
        const text = inlineNodesToMarkdown(node).replace(/\n+/g, ' ').trim();
        blocks.push(`${'#'.repeat(level)} ${text}`);
      } else if (tag === 'hr') {
        blocks.push('---');
      } else if (tag === 'pre') {
        const lang = node.dataset.lang || '';
        const codeText = (node.textContent || '').replace(/\n+$/, '');
        blocks.push(`\`\`\`${lang}\n${codeText}\n\`\`\``);
      } else if (tag === 'blockquote') {
        const text = Array.from(node.childNodes)
          .map((c) => {
            if (c.nodeType === Node.ELEMENT_NODE && ['p', 'div'].includes(c.tagName.toLowerCase())) {
              return inlineNodesToMarkdown(c);
            }
            return inlineNodesToMarkdown(c);
          })
          .join('\n')
          .replace(/\n+$/, '');
        blocks.push(
          text
            .split('\n')
            .map((l) => `> ${l}`)
            .join('\n')
        );
      } else if (tag === 'ul') {
        blocks.push(listToMarkdown(node, false));
      } else if (tag === 'ol') {
        blocks.push(listToMarkdown(node, true));
      } else if (tag === 'table') {
        blocks.push(tableToMarkdown(node));
      } else if (tag === 'p' || tag === 'div') {
        const text = inlineNodesToMarkdown(node).replace(/\n+$/, '');
        if (text.trim() !== '') {
          blocks.push(text);
        }
      } else {
        const text = inlineNodesToMarkdown(node).trim();
        if (text) blocks.push(text);
      }
    });

    return blocks.join('\n\n').replace(/\n{3,}/g, '\n\n');
  }

  function syncPreviewToSource() {
    if (isSyncingPreview) return;
    const tab = getActiveTab();
    if (!tab || tab.mode !== 'preview') return;

    const md = htmlToMarkdown(preview);
    tab.content = md;
    editor.value = md;
    renderTabs();
    updateStatus();
  }

  // =========================================================
  // ツールバー操作（編集モード／プレビューモード両対応）
  // =========================================================
  function insertTextInEditor(text, wrapBefore = '', wrapAfter = '') {
    const start = editor.selectionStart;
    const end = editor.selectionEnd;
    const selected = editor.value.slice(start, end);
    const replacement = wrapBefore || wrapAfter ? `${wrapBefore}${selected || text}${wrapAfter}` : text;

    editor.focus();
    editor.setRangeText(replacement, start, end, 'select');
    const tab = getActiveTab();
    if (tab) {
      tab.content = editor.value;
      renderTabs();
      updateStatus();
    }
  }

  function insertTextInCurrentMode(text) {
    const tab = getActiveTab();
    if (!tab) return;

    if (tab.mode === 'edit') {
      insertTextInEditor(text);
    } else {
      preview.focus();
      document.execCommand('insertText', false, text);
      syncPreviewToSource();
    }
  }

  function handleToolbarAction(action) {
    const tab = getActiveTab();
    if (!tab) return;

    if (tab.mode === 'preview') {
      preview.focus();
      switch (action) {
        case 'h1': document.execCommand('formatBlock', false, '<h1>'); break;
        case 'h2': document.execCommand('formatBlock', false, '<h2>'); break;
        case 'h3': document.execCommand('formatBlock', false, '<h3>'); break;
        case 'bold': document.execCommand('bold'); break;
        case 'italic': document.execCommand('italic'); break;
        case 'strike': document.execCommand('strikeThrough'); break;
        case 'ul': document.execCommand('insertUnorderedList'); break;
        case 'ol': document.execCommand('insertOrderedList'); break;
        case 'quote': document.execCommand('formatBlock', false, '<blockquote>'); break;
        case 'hr': document.execCommand('insertHorizontalRule'); break;
        case 'code': {
          const sel = window.getSelection();
          const txt = sel ? sel.toString() : 'code';
          document.execCommand('insertHTML', false, `<code>${escapeHtml(txt || 'code')}</code>`);
          break;
        }
        case 'mark': {
          const sel = window.getSelection();
          const txt = sel ? sel.toString() : 'ハイライト';
          document.execCommand(
            'insertHTML',
            false,
            `<mark class="custom-mark" data-md-wrap="==">${escapeHtml(txt || 'ハイライト')}</mark>`
          );
          break;
        }
        case 'task':
          document.execCommand(
            'insertHTML',
            false,
            '<ul><li class="task-item"><input type="checkbox"><span>タスク</span></li></ul>'
          );
          break;
        case 'table':
          document.execCommand(
            'insertHTML',
            false,
            '<table><thead><tr><th>項目1</th><th>項目2</th></tr></thead><tbody><tr><td>内容1</td><td>内容2</td></tr></tbody></table><p><br></p>'
          );
          break;
        case 'codeblock':
          document.execCommand('insertHTML', false, '<pre><code>コードを入力</code></pre><p><br></p>');
          break;
        case 'link': {
          const url = window.prompt('リンク先のURLを入力してください:', 'https://');
          if (url) document.execCommand('createLink', false, url);
          break;
        }
      }
      syncPreviewToSource();
      return;
    }

    // ソース編集モード
    switch (action) {
      case 'h1': insertTextInEditor('\n# 見出し1\n'); break;
      case 'h2': insertTextInEditor('\n## 見出し2\n'); break;
      case 'h3': insertTextInEditor('\n### 見出し3\n'); break;
      case 'bold': insertTextInEditor('太字', '**', '**'); break;
      case 'italic': insertTextInEditor('斜体', '*', '*'); break;
      case 'strike': insertTextInEditor('打ち消し', '~~', '~~'); break;
      case 'code': insertTextInEditor('code', '`', '`'); break;
      case 'ul': insertTextInEditor('\n- 箇条書き\n'); break;
      case 'ol': insertTextInEditor('\n1. 番号付きリスト\n'); break;
      case 'task': insertTextInEditor('\n- [ ] タスク\n'); break;
      case 'quote': insertTextInEditor('\n> 引用文\n'); break;
      case 'table':
        insertTextInEditor('\n| 項目1 | 項目2 |\n| --- | --- |\n| 内容1 | 内容2 |\n');
        break;
      case 'codeblock':
        insertTextInEditor('\n```\nここにコードを入力\n```\n');
        break;
      case 'hr': insertTextInEditor('\n---\n'); break;
      case 'link': {
        const url = window.prompt('リンク先のURLを入力してください:', 'https://');
        if (url) insertTextInEditor(`[リンクテキスト](${url})`);
        break;
      }
    }
  }

  // =========================================================
  // ファイル読み込み・ダウンロード保存 (.md / .txt)
  // =========================================================
  function splitFileNameAndExt(filename) {
    const match = filename.match(/^(.*)\.(md|markdown|txt)$/i);
    if (match) {
      const ext = match[2].toLowerCase() === 'txt' ? '.txt' : '.md';
      return { name: match[1] || 'untitled', ext };
    }
    return { name: filename || 'untitled', ext: '.md' };
  }

  function loadFileObject(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (e) => {
      const text = typeof e.target.result === 'string' ? e.target.result : '';
      const { name, ext } = splitFileNameAndExt(file.name);
      const current = getActiveTab();

      // 現在のタブが初期空状態なら上書き、それ以外は新しいタブで開く
      if (current && current.content === '' && !isTabDirty(current)) {
        current.name = name;
        current.ext = ext;
        current.content = text;
        current.savedContent = text;
        switchTab(current.id);
      } else {
        createTab({ name, ext, content: text, savedContent: text, mode: 'edit' });
      }
    };
    reader.readAsText(file, 'UTF-8');
  }

  function downloadCurrentTab() {
    const tab = getActiveTab();
    if (!tab) return;

    if (tab.mode === 'preview') {
      syncPreviewToSource();
    }

    const baseName = (fileNameInput.value || 'untitled').trim();
    const ext = fileExtSelect.value === '.txt' ? '.txt' : '.md';
    tab.name = baseName;
    tab.ext = ext;

    const fullName = `${baseName}${ext}`;
    const mimeType = ext === '.txt' ? 'text/plain;charset=utf-8' : 'text/markdown;charset=utf-8';
    const blob = new Blob([tab.content], { type: mimeType });
    const url = URL.createObjectURL(blob);

    const a = document.createElement('a');
    a.href = url;
    a.download = fullName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);

    tab.savedContent = tab.content;
    renderTabs();
    updateStatus();
  }

  // =========================================================
  // イベントリスナー登録
  // =========================================================
  editor.addEventListener('input', () => {
    const tab = getActiveTab();
    if (!tab) return;
    tab.content = editor.value;
    renderTabs();
    updateStatus();
  });

  // Tabキーでスペース2つを挿入
  editor.addEventListener('keydown', (e) => {
    if (e.key === 'Tab') {
      e.preventDefault();
      insertTextInEditor('  ');
    }
  });

  // プレビュー直接編集（Googleドキュメント風オートフォーマット＆操作）
  let isPreviewComposing = false;

  function placeCaretAtStart(el) {
    const sel = window.getSelection();
    const range = document.createRange();
    range.selectNodeContents(el);
    range.collapse(true);
    sel.removeAllRanges();
    sel.addRange(range);
  }

  function placeCaretAfterNode(node) {
    const sel = window.getSelection();
    const range = document.createRange();
    range.setStartAfter(node);
    range.collapse(true);
    sel.removeAllRanges();
    sel.addRange(range);
  }

  function getCurrentBlockInPreview() {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return null;
    let node = sel.anchorNode;
    if (!node || !preview.contains(node)) return null;
    if (node.nodeType === Node.TEXT_NODE) node = node.parentElement;

    while (node && node !== preview) {
      const tag = node.tagName ? node.tagName.toLowerCase() : '';
      if (['p', 'div', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'li', 'blockquote'].includes(tag)) {
        return node;
      }
      node = node.parentElement;
    }
    return null;
  }

  function isCaretAtBlockStart(block) {
    const sel = window.getSelection();
    if (!sel || !sel.isCollapsed || sel.rangeCount === 0) return false;
    const range = sel.getRangeAt(0);
    const preRange = document.createRange();
    preRange.selectNodeContents(block);
    preRange.setEnd(range.startContainer, range.startOffset);
    return preRange.toString().length === 0;
  }

  function tryAutoFormatInline() {
    const sel = window.getSelection();
    if (!sel || !sel.isCollapsed || sel.rangeCount === 0) return false;
    const range = sel.getRangeAt(0);
    const node = range.startContainer;
    if (node.nodeType !== Node.TEXT_NODE) return false;
    if (node.parentElement && node.parentElement.closest('pre, code')) return false;

    const offset = range.startOffset;
    const before = node.nodeValue.slice(0, offset);
    const after = node.nodeValue.slice(offset);

    const patterns = [
      { regex: /\*\*([^*\n]+)\*\*$/, create: (txt) => { const el = document.createElement('strong'); el.textContent = txt; return el; } },
      { regex: /~~([^~\n]+)~~$/, create: (txt) => { const el = document.createElement('del'); el.textContent = txt; return el; } },
      { regex: /`([^`\n]+)`$/, create: (txt) => { const el = document.createElement('code'); el.textContent = txt; return el; } },
      {
        regex: /==([^=\n]+)==$/,
        create: (txt) => {
          const el = document.createElement('mark');
          el.className = 'custom-mark';
          el.dataset.mdWrap = '==';
          el.textContent = txt;
          return el;
        }
      }
    ];

    for (const p of patterns) {
      const m = before.match(p.regex);
      if (m) {
        const prefixText = before.slice(0, m.index);
        const parent = node.parentNode;
        const formattedEl = p.create(m[1]);
        const afterTextNode = document.createTextNode(after || '\u00A0');

        if (prefixText) {
          parent.insertBefore(document.createTextNode(prefixText), node);
        }
        parent.insertBefore(formattedEl, node);
        parent.insertBefore(afterTextNode, node);
        parent.removeChild(node);

        // 変換後の要素の直後にカーソルを置く
        const newRange = document.createRange();
        if (after) {
          newRange.setStart(afterTextNode, 0);
        } else {
          newRange.setStart(afterTextNode, 1);
        }
        newRange.collapse(true);
        sel.removeAllRanges();
        sel.addRange(newRange);
        return true;
      }
    }
    return false;
  }

  function tryAutoFormatBlock() {
    const block = getCurrentBlockInPreview();
    if (!block) return false;
    const tag = block.tagName.toLowerCase();
    if (tag !== 'p' && tag !== 'div') return false;

    const rawText = (block.textContent || '').replace(/\u00A0/g, ' ');

    // 見出し # ～ ####
    const headingMatch = rawText.match(/^(#{1,4})\s(.*)$/);
    if (headingMatch && rawText.startsWith(`${headingMatch[1]} `)) {
      const level = headingMatch[1].length;
      const rest = headingMatch[2];
      const h = document.createElement(`h${level}`);
      if (rest) {
        h.textContent = rest;
      } else {
        h.innerHTML = '<br>';
      }
      block.replaceWith(h);
      placeCaretAtStart(h);
      return true;
    }

    // チェックリスト []  / [ ]  / - []  / - [ ] 
    const taskMatch = rawText.match(/^(?:-\s*)?\[\s?\]\s(.*)$/);
    if (taskMatch) {
      const ul = document.createElement('ul');
      const li = document.createElement('li');
      li.className = 'task-item';
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      const span = document.createElement('span');
      if (taskMatch[1]) {
        span.textContent = taskMatch[1];
      } else {
        span.innerHTML = '<br>';
      }
      li.appendChild(cb);
      li.appendChild(span);
      ul.appendChild(li);
      block.replaceWith(ul);
      placeCaretAtStart(span);
      return true;
    }

    // 箇条書き -  / * 
    const ulMatch = rawText.match(/^[-*+]\s(.*)$/);
    if (ulMatch) {
      const ul = document.createElement('ul');
      const li = document.createElement('li');
      if (ulMatch[1]) {
        li.textContent = ulMatch[1];
      } else {
        li.innerHTML = '<br>';
      }
      ul.appendChild(li);
      block.replaceWith(ul);
      placeCaretAtStart(li);
      return true;
    }

    // 番号付きリスト 1. 
    const olMatch = rawText.match(/^1\.\s(.*)$/);
    if (olMatch) {
      const ol = document.createElement('ol');
      const li = document.createElement('li');
      if (olMatch[1]) {
        li.textContent = olMatch[1];
      } else {
        li.innerHTML = '<br>';
      }
      ol.appendChild(li);
      block.replaceWith(ol);
      placeCaretAtStart(li);
      return true;
    }

    // 引用 > 
    const quoteMatch = rawText.match(/^>\s(.*)$/);
    if (quoteMatch) {
      const bq = document.createElement('blockquote');
      const p = document.createElement('p');
      if (quoteMatch[1]) {
        p.textContent = quoteMatch[1];
      } else {
        p.innerHTML = '<br>';
      }
      bq.appendChild(p);
      block.replaceWith(bq);
      placeCaretAtStart(p);
      return true;
    }

    // 区切り線 ---
    if (rawText.trim() === '---') {
      const hr = document.createElement('hr');
      const nextP = document.createElement('p');
      nextP.innerHTML = '<br>';
      block.replaceWith(hr);
      hr.insertAdjacentElement('afterend', nextP);
      placeCaretAtStart(nextP);
      return true;
    }

    return false;
  }

  function updateFloatingMenu() {
    const tab = getActiveTab();
    if (!tab || tab.mode !== 'preview') {
      floatingMenu.classList.add('hidden');
      return;
    }
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || sel.rangeCount === 0 || !sel.toString().trim()) {
      floatingMenu.classList.add('hidden');
      return;
    }
    const range = sel.getRangeAt(0);
    if (!preview.contains(range.commonAncestorContainer)) {
      floatingMenu.classList.add('hidden');
      return;
    }

    const rect = range.getBoundingClientRect();
    const wrapperRect = previewWrapper.getBoundingClientRect();
    const top = Math.max(8, rect.top - wrapperRect.top - 42);
    const left = Math.min(Math.max(90, rect.left - wrapperRect.left + rect.width / 2), wrapperRect.width - 90);

    floatingMenu.style.top = `${top}px`;
    floatingMenu.style.left = `${left}px`;
    floatingMenu.classList.remove('hidden');
  }

  preview.addEventListener('compositionstart', () => {
    isPreviewComposing = true;
  });

  preview.addEventListener('compositionend', () => {
    isPreviewComposing = false;
    tryAutoFormatBlock();
    tryAutoFormatInline();
    syncPreviewToSource();
  });

  preview.addEventListener('keydown', (e) => {
    if (isPreviewComposing || e.isComposing) return;
    const block = getCurrentBlockInPreview();
    if (!block) return;

    const tag = block.tagName.toLowerCase();

    // Enterキーの自然な制御
    if (e.key === 'Enter' && !e.shiftKey) {
      // タスクリスト内のEnter
      if (tag === 'li' && block.classList.contains('task-item')) {
        e.preventDefault();
        const span = block.querySelector('span');
        const text = (span ? span.textContent : block.textContent || '').trim();
        const list = block.parentElement;

        if (!text) {
          // 空のタスクでEnter -> リストを抜けて通常段落へ
          const p = document.createElement('p');
          p.innerHTML = '<br>';
          if (list.children.length <= 1) {
            list.replaceWith(p);
          } else {
            block.remove();
            list.insertAdjacentElement('afterend', p);
          }
          placeCaretAtStart(p);
        } else {
          // 次のチェックリスト項目を追加
          const newLi = document.createElement('li');
          newLi.className = 'task-item';
          const cb = document.createElement('input');
          cb.type = 'checkbox';
          const newSpan = document.createElement('span');
          newSpan.innerHTML = '<br>';
          newLi.appendChild(cb);
          newLi.appendChild(newSpan);
          block.insertAdjacentElement('afterend', newLi);
          placeCaretAtStart(newSpan);
        }
        syncPreviewToSource();
        return;
      }

      // 見出しの末尾でEnter -> 次の行を通常の段落 <p> にする
      if (/^h[1-6]$/.test(tag)) {
        const sel = window.getSelection();
        if (sel && sel.isCollapsed) {
          const range = sel.getRangeAt(0);
          const postRange = document.createRange();
          postRange.selectNodeContents(block);
          postRange.setStart(range.endContainer, range.endOffset);
          if (postRange.toString().length === 0) {
            e.preventDefault();
            const p = document.createElement('p');
            p.innerHTML = '<br>';
            block.insertAdjacentElement('afterend', p);
            placeCaretAtStart(p);
            syncPreviewToSource();
            return;
          }
        }
      }

      // 引用内の空行でEnter -> 引用を抜ける
      const bq = block.closest('blockquote');
      if (bq && (block.textContent || '').trim() === '') {
        e.preventDefault();
        const p = document.createElement('p');
        p.innerHTML = '<br>';
        if (bq.children.length <= 1) {
          bq.replaceWith(p);
        } else {
          block.remove();
          bq.insertAdjacentElement('afterend', p);
        }
        placeCaretAtStart(p);
        syncPreviewToSource();
        return;
      }
    }

    // Backspace: ブロック先頭で押したら見出し・引用を通常の段落へ戻す
    if (e.key === 'Backspace' && isCaretAtBlockStart(block)) {
      if (/^h[1-6]$/.test(tag)) {
        e.preventDefault();
        const p = document.createElement('p');
        p.innerHTML = block.innerHTML || '<br>';
        block.replaceWith(p);
        placeCaretAtStart(p);
        syncPreviewToSource();
        return;
      }

      const bq = block.closest('blockquote');
      if (bq && block === bq.firstElementChild) {
        e.preventDefault();
        const p = document.createElement('p');
        p.innerHTML = block.innerHTML || '<br>';
        if (bq.children.length <= 1) {
          bq.replaceWith(p);
        } else {
          block.remove();
          bq.insertAdjacentElement('beforebegin', p);
        }
        placeCaretAtStart(p);
        syncPreviewToSource();
      }
    }
  });

  preview.addEventListener('input', () => {
    if (!isPreviewComposing) {
      tryAutoFormatBlock();
      tryAutoFormatInline();
    }
    syncPreviewToSource();
  });

  preview.addEventListener('mouseup', () => setTimeout(updateFloatingMenu, 10));
  preview.addEventListener('keyup', () => setTimeout(updateFloatingMenu, 10));
  preview.addEventListener('blur', () => {
    setTimeout(() => floatingMenu.classList.add('hidden'), 150);
  });

  floatingMenu.addEventListener('mousedown', (e) => {
    e.preventDefault(); // 選択範囲を解除しない
  });

  floatingMenu.addEventListener('click', (e) => {
    const btn = e.target.closest('.float-btn[data-action]');
    if (!btn) return;
    handleToolbarAction(btn.dataset.action);
    floatingMenu.classList.add('hidden');
  });

  preview.addEventListener('change', (e) => {
    if (e.target && e.target.type === 'checkbox') {
      if (e.target.checked) {
        e.target.setAttribute('checked', '');
      } else {
        e.target.removeAttribute('checked');
      }
      syncPreviewToSource();
    }
  });

  // プレビューへのペーストはプレーンテキストに統一（余計なHTML装飾を防ぐ）
  preview.addEventListener('paste', (e) => {
    e.preventDefault();
    const text = (e.clipboardData || window.clipboardData).getData('text/plain');
    document.execCommand('insertText', false, text);
    syncPreviewToSource();
  });

  fileNameInput.addEventListener('input', () => {
    const tab = getActiveTab();
    if (!tab) return;
    tab.name = fileNameInput.value;
    renderTabs();
  });

  fileExtSelect.addEventListener('change', () => {
    const tab = getActiveTab();
    if (!tab) return;
    tab.ext = fileExtSelect.value;
    renderTabs();
  });

  newTabBtn.addEventListener('click', () => createTab());
  openBtn.addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', (e) => {
    if (e.target.files.length > 0) {
      loadFileObject(e.target.files[0]);
      fileInput.value = '';
    }
  });
  saveBtn.addEventListener('click', downloadCurrentTab);
  toggleModeBtn.addEventListener('click', toggleMode);

  themeBtn.addEventListener('click', () => {
    isDark = !isDark;
    document.documentElement.setAttribute('data-theme', isDark ? 'dark' : 'light');
    themeBtn.textContent = isDark ? '☀️' : '🌙';
  });

  toolbar.addEventListener('click', (e) => {
    const btn = e.target.closest('.tool-btn[data-action]');
    if (!btn) return;
    handleToolbarAction(btn.dataset.action);
  });

  // ドラッグ＆ドロップ
  let dragCounter = 0;
  window.addEventListener('dragenter', (e) => {
    e.preventDefault();
    dragCounter++;
    dropOverlay.classList.remove('hidden');
  });
  window.addEventListener('dragleave', (e) => {
    e.preventDefault();
    dragCounter--;
    if (dragCounter <= 0) {
      dragCounter = 0;
      dropOverlay.classList.add('hidden');
    }
  });
  window.addEventListener('dragover', (e) => e.preventDefault());
  window.addEventListener('drop', (e) => {
    e.preventDefault();
    dragCounter = 0;
    dropOverlay.classList.add('hidden');
    if (e.dataTransfer && e.dataTransfer.files.length > 0) {
      loadFileObject(e.dataTransfer.files[0]);
    }
  });

  // キーボードショートカット
  window.addEventListener('keydown', (e) => {
    const key = e.key.toLowerCase();

    // Ctrl + Shift + V: プレビュー切替
    if (e.ctrlKey && e.shiftKey && key === 'v') {
      e.preventDefault();
      toggleMode();
      return;
    }

    // Ctrl + S: 保存
    if (e.ctrlKey && !e.shiftKey && key === 's') {
      e.preventDefault();
      downloadCurrentTab();
      return;
    }

    // Ctrl + O: ファイルを開く
    if (e.ctrlKey && !e.shiftKey && key === 'o') {
      e.preventDefault();
      fileInput.click();
      return;
    }

    // Alt + N または Ctrl + N: 内部新規タブ
    if ((e.altKey && key === 'n') || (e.ctrlKey && !e.shiftKey && key === 'n')) {
      e.preventDefault();
      createTab();
    }
  });

  // 未保存のままブラウザタブを閉じようとした場合の警告
  window.addEventListener('beforeunload', (e) => {
    if (hasAnyDirtyTab()) {
      e.preventDefault();
      e.returnValue = '';
    }
  });

  // =========================================================
  // YAML拡張モーダル操作
  // =========================================================
  function openYamlModal() {
    yamlEditor.value = currentYamlText;
    yamlStatus.textContent = '';
    yamlStatus.className = 'yaml-status';
    yamlModal.classList.remove('hidden');
  }

  function closeYamlModal() {
    yamlModal.classList.add('hidden');
  }

  yamlBtn.addEventListener('click', openYamlModal);
  closeYamlModalBtn.addEventListener('click', closeYamlModal);
  cancelYamlBtn.addEventListener('click', closeYamlModal);

  applyYamlBtn.addEventListener('click', () => {
    try {
      const parsed = parseCustomYaml(yamlEditor.value);
      customConfig = parsed;
      currentYamlText = yamlEditor.value;
      renderCustomToolbar();

      const tab = getActiveTab();
      if (tab && tab.mode === 'preview') {
        renderPreviewFromMarkdown(tab.content);
      }

      yamlStatus.textContent = `✓ 適用しました（ボタン: ${parsed.snippets.length}個 / ルール: ${parsed.rules.length}個）`;
      yamlStatus.className = 'yaml-status ok';
      setTimeout(closeYamlModal, 500);
    } catch (err) {
      yamlStatus.textContent = `エラー: ${err.message}`;
      yamlStatus.className = 'yaml-status err';
    }
  });

  loadYamlFileBtn.addEventListener('click', () => yamlFileInput.click());
  yamlFileInput.addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      yamlEditor.value = typeof ev.target.result === 'string' ? ev.target.result : '';
      yamlStatus.textContent = `「${file.name}」を読み込みました。「適用する」を押してください。`;
      yamlStatus.className = 'yaml-status ok';
    };
    reader.readAsText(file, 'UTF-8');
    yamlFileInput.value = '';
  });

  downloadYamlBtn.addEventListener('click', () => {
    const blob = new Blob([yamlEditor.value], { type: 'text/yaml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'custom-rules.yaml';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  });

  resetYamlBtn.addEventListener('click', () => {
    yamlEditor.value = DEFAULT_YAML_CONFIG;
    yamlStatus.textContent = '初期サンプルに戻しました。「適用する」で反映されます。';
    yamlStatus.className = 'yaml-status ok';
  });

  // =========================================================
  // 初期化
  // =========================================================
  customConfig = parseCustomYaml(currentYamlText);
  renderCustomToolbar();
  createTab({ name: 'memo', ext: '.md', content: '', savedContent: '', mode: 'edit' });
})();
