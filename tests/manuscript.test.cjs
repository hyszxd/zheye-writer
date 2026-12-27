'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { decode, parseManuscript, exportManuscript } = require('../src/main/manuscript.cjs');

test('UTF-8, UTF-16 Windows files and GB18030 including a four-byte character', () => {
  const s = '第一章\n　　他向左看。𠀀';
  assert.equal(decode(Buffer.from(s)), s);
  assert.equal(decode(Buffer.from('\uFEFF' + s)), s);
  assert.equal(decode(Buffer.from('\uFEFF' + s, 'utf16le')), s);
  assert.equal(decode(Buffer.from('\uFEFF' + s, 'utf16le').swap16()), s);
  assert.equal(decode(Buffer.from('第一章\r\n正文', 'utf16le')), '第一章\r\n正文');
  assert.equal(decode(Buffer.from('b5dad2bbd5c20ad6d0cec495328236', 'hex')), '第一章\n中文𠀀');
  assert.throws(() => decode(Buffer.from([0xff, 0xfe, 0x01])), /编码/);
});

test('Chinese volume, chapter, prologue and afterword markers preserve the prose and indentation', () => {
  const contents = [
    '《河畔》', '', '作者：阿七', '', '第一卷 上游', '', '楔子', '',
    '　　第一行  ', '', '　　第二行', '第 １ 章 木船', '第二回他又输了。', '第五十章我没看过。',
    '卷二 河口', '第十回　雾', '水声。', '番外（一）', '风。', '尾声', ''
  ];
  const book = parseManuscript(contents.join('\r\n'), '合订本.txt');
  assert.equal(book.title, '河畔');
  assert.equal(book.author, '阿七');
  assert.deepEqual(book.volumes, [
    { title: '第一卷 上游', chapters: [
      { title: '楔子', text: '　　第一行  \n\n　　第二行' },
      { title: '第 １ 章 木船', text: '第二回他又输了。\n第五十章我没看过。' }
    ] },
    { title: '卷二 河口', chapters: [
      { title: '第十回　雾', text: '水声。' },
      { title: '番外（一）', text: '风。' },
      { title: '尾声', text: '' }
    ] }
  ]);
});

test('single Markdown chapter never repeats a heading; subheadings and code blocks survive', () => {
  const body = '甲\n\n## 夜深\n\n~~~\n第五章 示范\n~~~\n乙';
  const book = parseManuscript('# 第一章 春\n\n第一章 春\n\n' + body, 'C:\\稿件\\第一章 春.md');
  assert.deepEqual(book, {
    title: '第一章 春',
    volumes: [{ title: '正文', chapters: [{ title: '第一章 春', text: body }] }]
  });
});

test('combined volume/chapter titles are grouped without phantom empty chapters', () => {
  const book = parseManuscript('《树》\n第一卷 春 第一章 花\n甲\n第一卷 春 第二章 果\n乙\n第二卷·第三章 雪\n丙', 'a.txt');
  assert.deepEqual(book.volumes, [
    { title: '第一卷 春', chapters: [{ title: '第一章 花', text: '甲' }, { title: '第二章 果', text: '乙' }] },
    { title: '第二卷', chapters: [{ title: '第三章 雪', text: '丙' }] }
  ]);
});

test('unmarked prose gets a filename and prefaces stay ahead of chapters', () => {
  const text = '　　孤灯。\n\n　　旧窗。';
  const prose = parseManuscript(text, '/drafts/夜班.TXT');
  assert.equal(prose.title, '夜班');
  assert.deepEqual(prose.volumes[0].chapters, [{ title: '夜班', text }]);
  const book = parseManuscript('题献\n\n第一章\n\n末行', '《远山》前三章.txt');
  assert.equal(book.title, '远山');
  assert.deepEqual(book.volumes[0].chapters.map(c => c.text), ['题献', '末行']);
  assert.throws(() => parseManuscript('\r\n\t　', '空.txt'), /没有/);
});

const draft = {
  title: '河畔', author: '阿七', outline: '大纲不外发', notes: ['私密备忘'],
  volumes: [{ title: '正文', chapters: [
    { title: '第一章 木船', text: '　　归来。\n\nA & B < 3', summary: '章节梗概' },
    { title: '第二章 雾', text: '远山。' }
  ] }]
};

test('TXT and Markdown export only the actual manuscript, with roundtrip import', async () => {
  for (const ext of ['md', 'txt']) {
    const bytes = await exportManuscript(draft, ext);
    assert.ok(Buffer.isBuffer(bytes));
    const text = decode(bytes);
    assert.doesNotMatch(text, /正文|大纲不外发|私密备忘|章节梗概/);
    if (ext === 'txt') assert.match(text, /^《河畔》\r\n/);
    else assert.match(text, /^# 《河畔》\n[\s\S]*## 第一章 木船/);
    assert.deepEqual(parseManuscript(text, '稿件.' + ext), {
      title: draft.title, author: draft.author, volumes: [{ title: '正文',
        chapters: draft.volumes[0].chapters.map(({ title, text }) => ({ title, text })) }]
    });
  }
  await assert.rejects(exportManuscript(draft, 'exe'), /格式/);
});

test('arbitrarily named volumes and chapters roundtrip as Markdown', async () => {
  const book = { title: '晓雾', volumes: [
    { title: '春', chapters: [{ title: '入城', text: '雨' }, { title: '暮色', text: '风' }] },
    { title: '秋', chapters: [{ title: '北行', text: '雪' }] }
  ] };
  assert.deepEqual(parseManuscript(decode(await exportManuscript(book, 'md')), 'a.md'), book);
});

test('Word uses a valid DOCX archive, headings, page breaks, page field and escaped text', async () => {
  // Use the ZIP reader already shipped with docx.
  const { unzipSync, strFromU8 } = require('node:module').createRequire(require.resolve('docx'))('fflate');
  const bytes = await exportManuscript(draft, 'docx');
  assert.ok(Buffer.isBuffer(bytes));
  const zip = unzipSync(bytes);
  const xml = strFromU8(zip['word/document.xml']);
  assert.match(xml, /《河畔》/);
  assert.match(xml, /阿七 著/);
  assert.match(xml, /w:val="Heading1"/);
  assert.match(xml, /A &amp; B &lt; 3/);
  assert.match(xml, /w:pageBreakBefore\/>/);
  assert.match(xml, /w:firstLine="480"/);
  assert.doesNotMatch(xml, /正文|大纲不外发|私密备忘|章节梗概/);
  assert.match(strFromU8(zip['word/footer1.xml']), />PAGE</);
  assert.match(strFromU8(zip['word/styles.xml']), /w:eastAsia="宋体"/);
});
