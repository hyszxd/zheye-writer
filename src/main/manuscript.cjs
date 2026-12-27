'use strict';

const path = require('node:path');

function decode(buffer) {
  const bytes = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
  const read = encoding => new TextDecoder(encoding, { fatal: true }).decode(bytes);
  try {
    if (bytes[0] === 0xff && bytes[1] === 0xfe) return read('utf-16le');
    if (bytes[0] === 0xfe && bytes[1] === 0xff) return read('utf-16be');
    if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) return read('utf-8');

    // Some Windows editors save UTF-16 without a BOM. Look for aligned
    // ASCII spaces and line breaks before trying single-byte encodings.
    if (bytes.length % 2 === 0 && bytes.includes(0)) {
      const sample = bytes.subarray(0, 65536);
      let le = 0, be = 0;
      // 一 is 0x4e00. Its zero byte resembles ASCII in the opposite
      // byte order, so line endings are stronger evidence than letters.
      const weight = c => c === 10 || c === 13 ? 8 : c > 0 && c < 128 ? 1 : 0;
      for (let i = 0; i < sample.length; i += 2) {
        const a = sample[i], b = sample[i + 1];
        if (b === 0) le += weight(a);
        if (a === 0) be += weight(b);
      }
      if (le > be * 2) return read('utf-16le');
      if (be > le * 2) return read('utf-16be');
    }
    try { return read('utf-8'); }
    catch { return read('gb18030'); }
  } catch {
    throw new Error('无法识别文件编码，请将原稿另存为 UTF-8 文本后重试。');
  }
}

const NUM = '[0-9０-９〇零一二三四五六七八九十百千万两壹贰叁肆伍陆柒捌玖拾佰仟]+';
const chapterRE = new RegExp('^(?:正文\\s*)?第\\s*' + NUM + '\\s*[章回话节]');
const volumeRE = new RegExp('^(?:第\\s*' + NUM + '\\s*卷|卷\\s*' + NUM + '|[上中下]卷)');
const combinedRE = new RegExp('^(.+?)[\\s:：·—_-]*(第\\s*' + NUM + '\\s*[章回话节].*)$');
const extraRE = new RegExp('^(?:序言|序章|序幕|引子|楔子|前言|终章|尾声|后记|番外(?:篇)?(?:\\s*' + NUM + ')?|序)(?:$|[\\s：:·—（(\\-])');
const separator = /^[\s.:：、·—_\-（(【「《]/;

function classify(label, markdown) {
  if (extraRE.test(label) || /^chapter\s+(?:[0-9]+|[ivxlcdm]+)\b/i.test(label)) return 'chapter';
  if (/^(?:volume|part|book)\s+(?:[0-9]+|[ivxlcdm]+)\b/i.test(label)) return 'volume';
  const chapter = chapterRE.exec(label);
  const prefix = chapter || volumeRE.exec(label);
  if (!prefix) return '';
  const rest = label.slice(prefix[0].length);
  // “第二回他又输了。” is prose, whereas “第二回 风雪夜” is a title.
  if (!markdown && rest && !separator.test(rest) && /[。，；：”]/.test(rest)) return '';
  return chapter ? 'chapter' : 'volume';
}

function headings(lines) {
  const result = [];
  let fence = '', lastVolume = '';
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (fence) {
      if (line.startsWith(fence) && !line.slice(fence.length).replaceAll(fence[0], '').trim()) fence = '';
      continue;
    }
    const marker = /^(?:\x60{3,}|~{3,})/.exec(line);
    if (marker) { fence = marker[0]; continue; }
    if (!line || line.length > 150) continue;
    const md = /^(#{1,6})(?:\s+|(?=第|卷|《))(.+)$/.exec(line);
    const title = md ? md[2].replace(/\s+#+$/, '').trim() : line;
    const depth = md ? md[1].length : 0;
    const kind = classify(title, !!md);
    const combined = kind === 'volume' && combinedRE.exec(title);
    if (combined) {
      if (combined[1] !== lastVolume) result.push({
        i, title: combined[1], depth: Math.max(0, depth - 1), kind: 'volume'
      });
      lastVolume = combined[1];
      result.push({ i, title: combined[2], depth, kind: 'chapter' });
    } else {
      if (kind === 'volume') lastVolume = title;
      if (kind || md) result.push({ i, title, depth, kind });
    }
  }
  return result;
}

function parseManuscript(text, filename = '') {
  const stem = path.win32.basename(filename).replace(/\.(?:txt|md|markdown)$/i, '').trim();
  const lines = text.replace(/^\uFEFF/, '').split(/\r\n?|\n/);
  let start = lines.findIndex(line => line.trim());
  if (start < 0) throw new Error('这份原稿没有可导入的内容。');

  const tags = headings(lines);
  const top = tags[0]?.i === start ? tags[0] : null;
  const first = top?.title || lines[start].trim();
  const explicit = /^(?:书名\s*[:：]\s*)?《(.+?)》$|^书名\s*[:：]\s*(.+)$/.exec(first);
  const root = top && !top.kind && top.depth === 1 && tags.length > 1 &&
    !tags.slice(1).some(tag => tag.depth === 1);
  let title = /^《(.+?)》/.exec(stem)?.[1] || stem || '导入作品';
  if (explicit || root || (!top && first === stem && tags.length)) {
    title = (explicit?.[1] || explicit?.[2] || first).trim();
    if (top) tags.shift();
    start++;
  } else if (top && !top.kind && tags.length === 1) {
    title = first;
  }
  while (start < lines.length && !lines[start].trim()) start++;
  const author = /^作者\s*[:：]\s*(.{1,80})$/.exec(lines[start]?.trim() || '')?.[1];
  if (author) start++;

  // A named Markdown heading at the same level as numbered chapters is
  // also a chapter. Deeper sub-headings stay in the manuscript verbatim.
  const chapter = tags.find(tag => tag.kind === 'chapter');
  const volume = tags.find(tag => tag.kind === 'volume');
  const levels = [...new Set(tags.filter(tag => tag.depth).map(tag => tag.depth))].sort();
  let chapterDepth = chapter?.depth;
  if (!chapter) {
    chapterDepth = volume ? levels.find(depth => depth > volume.depth) : levels[0];
    if (!volume && (explicit || root) && levels[0] === 2 && levels[1] === 3 &&
        tags.every((tag, i) => tag.depth !== 2 || (tags[i + 1]?.depth === 3 &&
          lines.slice(tag.i + 1, tags[i + 1].i).every(line => !line.trim())))) chapterDepth = 3;
  }
  const volumeDepth = volume?.depth || (chapterDepth > 1 ? chapterDepth - 1 : 0);
  for (const tag of tags) {
    if (!tag.kind && tag.depth === chapterDepth) tag.kind = 'chapter';
    if (!tag.kind && tag.depth === volumeDepth) tag.kind = 'volume';
  }

  const volumes = [];
  let current, active;
  function finish(end) {
    let from = start;
    while (from < end && !lines[from].trim()) from++;
    while (end > from && !lines[end - 1].trim()) end--;
    if (!active && from >= end) return;
    if (!current) volumes.push(current = { title: '正文', chapters: [] });
    current.chapters.push({
      title: active?.title || (chapter || chapterDepth ? '卷首语' : title),
      text: lines.slice(from, end).join('\n')
    });
  }
  for (const tag of tags) {
    if (!tag.kind) continue;
    if (active?.depth && !tag.depth && active.title === tag.title &&
        lines.slice(start, tag.i).every(line => !line.trim())) {
      start = tag.i + 1;
      continue;
    }
    finish(tag.i);
    active = tag.kind === 'chapter' ? tag : null;
    if (tag.kind === 'volume') volumes.push(current = { title: tag.title, chapters: [] });
    start = tag.i + 1;
  }
  finish(lines.length);
  if (!volumes.length) volumes.push({ title: '正文', chapters: [{ title, text: '' }] });
  return { title, ...(author && { author }), volumes };
}

function bookTitle(title) {
  return /^《.*》$/.test(title) ? title : '《' + title + '》';
}

function word(book, showVolume) {
  // Loading docx only on demand keeps text editing and import lightweight.
  const { Document, Packer, Footer, Paragraph, TextRun, PageNumber, HeadingLevel,
    AlignmentType, LineRuleType, convertMillimetersToTwip: mm } = require('docx');
  const font = { ascii: 'Georgia', hAnsi: 'Georgia', eastAsia: '宋体' };
  const sans = { ...font, eastAsia: '微软雅黑' };
  const center = AlignmentType.CENTER;
  function heading(text, style, size, pageBreakBefore = false) {
    return new Paragraph({
      heading: style, pageBreakBefore, keepNext: true, alignment: center,
      spacing: { before: 280, after: 220 },
      children: [new TextRun({ text, font: sans, size, bold: true, color: '253B3B' })]
    });
  }
  const children = [heading(bookTitle(book.title), HeadingLevel.TITLE, 44)];
  if (book.author) children.push(new Paragraph({
    alignment: center, keepNext: true, spacing: { after: 280 },
    children: [new TextRun({ text: book.author + ' 著', font, size: 22, color: '566564' })]
  }));
  for (const [vi, volume] of book.volumes.entries()) {
    if (showVolume) children.push(heading(volume.title, HeadingLevel.HEADING_1, 30, vi > 0));
    for (const [ci, chapter] of volume.chapters.entries()) {
      children.push(heading(chapter.title, showVolume ? HeadingLevel.HEADING_2 : HeadingLevel.HEADING_1, 34, ci > 0));
      for (const line of chapter.text.split(/\r\n?|\n/)) {
        children.push(new Paragraph({
          text: line, widowControl: true,
          indent: { firstLine: /^\s/.test(line) ? 0 : 480 },
          spacing: line.trim() ? { line: 380, after: 50 } : { line: 120, lineRule: LineRuleType.EXACT }
        }));
      }
    }
  }
  const footer = new Footer({ children: [new Paragraph({
    alignment: center,
    children: [new TextRun({ font, size: 18, color: '697675', children: [book.title, '   ·   ', PageNumber.CURRENT] })]
  })] });
  const doc = new Document({
    title: book.title, creator: book.author || '折页行舟',
    styles: { default: { document: { run: { font, size: 24, color: '222222' } } } },
    sections: [{
      properties: { page: { size: { width: mm(210), height: mm(297) },
        margin: { top: mm(25), bottom: mm(25), right: mm(26), left: mm(26) } } },
      footers: { default: footer }, children
    }]
  });
  return Packer.toBuffer(doc);
}

async function exportManuscript(book, format) {
  const showVolume = book.volumes.length > 1 || book.volumes[0]?.title !== '正文';
  if (format === 'docx') return word(book, showVolume);
  if (format !== 'md' && format !== 'txt') throw new Error('不支持的导出格式。');
  const md = format === 'md';
  const pieces = [(md ? '# ' : '') + bookTitle(book.title)];
  if (book.author) pieces.push('作者：' + book.author);
  for (const volume of book.volumes) {
    if (showVolume) pieces.push((md ? '## ' : '') + volume.title);
    for (const chapter of volume.chapters) {
      pieces.push((md ? (showVolume ? '### ' : '## ') : '') + chapter.title);
      if (chapter.text) pieces.push(chapter.text.replace(/\r\n?/g, '\n'));
    }
  }
  const text = pieces.join('\n\n') + '\n';
  return Buffer.from(md ? text : '\uFEFF' + text.replace(/\n/g, '\r\n'), 'utf-8');
}

module.exports = { decode, parseManuscript, exportManuscript };
