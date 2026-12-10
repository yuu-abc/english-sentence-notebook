const textFields = [
  { key: 'sentence', label: '英語', aliases: ['英文', '英語訳', 'English', 'English sentence'] },
  { key: 'pronunciation', label: '発音記号', aliases: ['IPA', 'Pronunciation'] },
  { key: 'translation', label: '日本語訳', aliases: ['日本語', '和訳', '訳', 'Japanese', 'Translation'] },
  { key: 'words', label: '単語・表現', aliases: ['単語', '表現', '重要表現', '語彙', 'Vocabulary', 'Expressions'], multiline: true },
  { key: 'grammar', label: '文法', aliases: ['文法解説', '文法ポイント', '解説', 'Grammar'], multiline: true },
  { key: 'title', label: 'タイトル', aliases: [] },
  { key: 'originalJapanese', label: '元の日本語', aliases: ['日本語原文'] },
  { key: 'tag', label: 'タグ', aliases: [] },
  { key: 'source', label: '出典', aliases: [] },
  { key: 'note', label: 'メモ', aliases: ['学習ポイント', '補足'], multiline: true }
];
const textLabels = new Map(textFields.flatMap(field =>
  [field.label, ...field.aliases].map(label => [label.toLowerCase(), field])
));
const headingNames = [...textLabels.keys()].sort((a, b) => b.length - a.length).join('|');
const textHeadingPattern = new RegExp(
  '「[^」]*」|『[^』]*』|“[^”]*”|"[^"]*"'
  + '|【(' + headingNames + ')】\\s*[:：]?'
  + '|(' + headingNames + ')(?:\\s*[（(][^）)]+[）)])?\\s*[:：]',
  'giu'
);

function cleanTextLine(line) {
  return line.trim()
    .replace(/^(?:>\s*)+/, '')
    .replace(/^#{1,6}\s+/, '')
    .replace(/^(?:[-*+]\s+|[•●▪◦‣・･]\s*|[0-9０-９]+[.)、．）]\s*)/, '')
    .replace(/\*\*([^*]+)\*\*|__([^_]+)__|\x60([^\x60]+)\x60/g, (_, bold, underline, code) => bold ?? underline ?? code)
    .trim();
}

function readTextLine(line, pendingField) {
  // Copying a rendered answer can put several labeled fields on one line.
  const headings = [];
  for (const match of line.matchAll(textHeadingPattern)) {
    const label = (match[1] ?? match[2])?.toLowerCase();
    if (!label) continue; // Quoted text belongs to the surrounding field.
    const field = textLabels.get(label);
    if (!headings.length && match.index !== 0) {
      if (!pendingField) break;
      headings.push({ field: pendingField, start: 0, end: 0 });
    }
    const previous = headings.at(-1);
    if (previous) {
      const before = line.slice(previous.end, match.index);
      const cardSeparator = /(?:-{3,}|—{2,}|_{3,})\s*$/.test(before);
      if (field.key === 'sentence' && previous.field.key === 'sentence' && !match[1] && !cardSeparator) continue;
      const separated = match[1] || /[\s。！？.!?](?:[-*•・][ \t　]*)?$/.test(before);
      const followsWordList = previous.field.key === 'words' && field.key === 'grammar';
      if (!separated && (label === '訳' || (previous.field.multiline && !followsWordList && field.key !== 'sentence'))) {
        continue;
      }
    }
    headings.push({ field, start: match.index, end: match.index + match[0].length });
  }

  if (!headings.length) {
    const field = textLabels.get(line.toLowerCase());
    return [{ field, value: field ? '' : line }];
  }
  return headings.map(({ field, end }, index) => {
    const next = headings[index + 1];
    let value = line.slice(end, next?.start).trim();
    if (next) value = value.replace(/\s+[-*•・]$/, '').trimEnd();
    if (next?.field.key === 'sentence') value = value.replace(/(?:-{3,}|—{2,}|_{3,})$/, '').trimEnd();
    return { field, value };
  });
}

function parseText(raw) {
  const lines = raw.split(/\r\n|[\r\n\u2028\u2029]/).map(line => {
    const stripped = line.trim().replace(/^(?:>\s*)+/, '');
    return /^(?:(?:[*_]\s+){2,}[*_]|(?:-\s+){2,}-|\*{3,})$/.test(stripped) ? '---' : cleanTextLine(line);
  });
  const drafts = [];
  let draft = {};
  let activeField;
  let sawHeading = false;
  function finishDraft() {
    if (Object.values(draft).some(Boolean)) drafts.push(draft);
    draft = {};
    activeField = undefined;
  }

  for (const line of lines) {
    if (/^(?:-{3,}|—{2,}|_{3,})$/.test(line)) {
      if (draft.sentence) finishDraft();
      continue;
    }
    if (/^(?:\x60{3,}|~{3,})/.test(line)) continue;
    if (!line) {
      // Blank lines are common between pasted vocabulary and grammar rows.
      if (activeField && !['words', 'grammar'].includes(activeField.key) && draft[activeField.key]) activeField = undefined;
      continue;
    }
    const pendingField = activeField && !draft[activeField.key] ? activeField : undefined;
    for (const { field, value } of readTextLine(line, pendingField)) {
      if (field) {
        sawHeading = true;
        if (field.key === 'sentence' && draft.sentence) finishDraft();
        activeField = field;
      } else if (!activeField || (!activeField.multiline && draft[activeField.key])) {
        continue;
      }
      const key = activeField.key;
      if (!activeField.multiline || !draft[key]) draft[key] = value;
      else if (value) draft[key] += '\n' + value;
    }
  }
  finishDraft();

  if (sawHeading && drafts.length) return drafts;
  const plainLines = lines.filter(line => line && !/^(?:\x60{3,}|~{3,})/.test(line));
  if (plainLines.length === 1 && /\p{Script=Latin}/u.test(plainLines[0])
    && !/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}{}\[\]<>]/u.test(plainLines[0])) {
    return [{ sentence: plainLines[0] }];
  }
  throw new Error('「英語：…」などの見出しが付いた回答か、英語だけの1行を貼り付けてください。');
}

function parseWords(value) {
  return value.split(/\n|[、；;]\s*(?=[\p{Script=Latin}][\p{Script=Latin}'’ -]*\s*[（(=＝])/u)
    .map(cleanTextLine).filter(Boolean).map(line => {
      if (/[|｜]/.test(line)) {
        const [word, pronunciation, meaning, partOfSpeech, note] = line.split(/[|｜]/).map(part => part.trim());
        return { word, pronunciation, meaning, partOfSpeech, note };
      }
      const match = line.match(/^(.+?)(?:[（(]([^）)]+)[）)])?\s*[=＝:：]\s*(.+)$/);
      return match ? { word: match[1].trim(), pronunciation: match[2], meaning: match[3] } : { word: line };
    });
}

function parseGrammar(value) {
  return value.split('\n').map(cleanTextLine).filter(Boolean).map(line => {
    const parts = line.split(/[|｜]/).map(part => part.trim());
    if (parts.length >= 3) {
      const [target, name, ...explanation] = parts;
      return { target, name, explanation: explanation.join('｜') };
    }
    if (parts.length === 2) return { name: parts[0], explanation: parts[1] };
    return { explanation: line };
  });
}


export { parseText, parseWords, parseGrammar };
