import React from 'react';

// Render a small Markdown subset as React text, without interpreting HTML.
function inline(text) {
  return text.split(/(`[^`\n]+`|\*\*[^*\n]+\*\*|__[^_\n]+__|\*[^*\n]+\*)/g).map((part, i) => {
    if (/^`[^`]+`$/.test(part)) return <code key={i}>{part.slice(1,-1)}</code>;
    if (/^(\*\*|__)/.test(part)) return <strong key={i}>{part.slice(2,-2)}</strong>;
    if (/^\*[^*]+\*$/.test(part)) return <em key={i}>{part.slice(1,-1)}</em>;
    return part;
  });
}

export default function ChatAnswer({text}) {
  const lines = String(text || '').replace(/\r\n/g,'\n').split('\n');
  const blocks = [];
  for (let i = 0; i < lines.length;) {
    const start = i;
    const line = lines[i++];
    if (!line.trim()) continue;
    if (/^\s*```/.test(line)) {
      const code = [];
      while (i < lines.length && !/^\s*```/.test(lines[i])) code.push(lines[i++]);
      if (i < lines.length) i++;
      blocks.push(<pre key={start}><code>{code.join('\n')}</code></pre>);
    } else if (/^#{1,6}\s/.test(line)) {
      blocks.push(<h4 key={start}>{inline(line.replace(/^#{1,6}\s+/,''))}</h4>);
    } else if (/^\s*([-+*]|\d+[.)])\s+/.test(line)) {
      const ordered = /^\s*\d/.test(line);
      const pattern = ordered ? /^\s*\d+[.)]\s+/ : /^\s*[-+*]\s+/;
      const items = [line.replace(pattern,'')];
      while (i < lines.length && pattern.test(lines[i])) items.push(lines[i++].replace(pattern,''));
      const Tag = ordered ? 'ol' : 'ul';
      blocks.push(<Tag key={start}>{items.map((item,n)=><li key={n}>{inline(item)}</li>)}</Tag>);
    } else if (line.includes('|') && i < lines.length && /^\s*\|?\s*:?-{3,}/.test(lines[i]) && lines[i].includes('|')) {
      const cells = value => value.trim().replace(/^\||\|$/g,'').split('|').map(x=>x.trim());
      const headings = cells(line);
      i++;
      const rows = [];
      while (i < lines.length && lines[i].includes('|') && lines[i].trim()) rows.push(cells(lines[i++]));
      blocks.push(<div key={start} className="chat-table"><table><thead><tr>{headings.map((h,n)=><th key={n}>{inline(h)}</th>)}</tr></thead><tbody>{rows.map((row,n)=><tr key={n}>{row.map((cell,j)=><td key={j}>{inline(cell)}</td>)}</tr>)}</tbody></table></div>);
    } else if (!/^\s*(---+|\*\*\*+)\s*$/.test(line)) {
      blocks.push(<p key={start}>{inline(line)}</p>);
    }
  }
  return <div className="chat-answer">{blocks}</div>;
}
