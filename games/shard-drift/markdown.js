/*
 * Shard Drift — minimal Markdown renderer for the in-game rules panel.
 *
 * Covers what README.md uses: headings (with GitHub-style ids), paragraphs,
 * nested ordered and unordered lists, tables, fenced code, block quotes,
 * horizontal rules, and inline code, links, bold and italics. All text is
 * HTML-escaped, and only http(s), relative and #anchor links are kept.
 *
 * Works in the browser (window.ShardDriftMarkdown) and under Node.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ShardDriftMarkdown = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function esc(s) {
    return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  // GitHub-style heading anchor: "2.12 Shields" → "212-shields".
  function slug(text) {
    return text.toLowerCase()
      .replace(/[`*_\[\]()]/g, '')
      .replace(/[^\p{L}\p{N}\s-]/gu, '')
      .trim()
      .replace(/\s/g, '-');
  }

  var RE_FENCE = /^\s*```/;
  var RE_HEADING = /^(#{1,6})\s+(.*?)\s*#*\s*$/;
  var RE_HR = /^\s*([-*_])(\s*\1){2,}\s*$/;
  var RE_ITEM = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;
  var RE_TABLE_SEP = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;
  var RE_QUOTE = /^\s*>\s?/;

  function indentOf(line) { return line.match(/^ */)[0].length; }
  function isBlank(line) { return !line || /^\s*$/.test(line); }

  function startsBlock(lines, i) {
    var l = lines[i];
    return RE_FENCE.test(l) || RE_HEADING.test(l) || RE_HR.test(l) || RE_ITEM.test(l) ||
      RE_QUOTE.test(l) || (/^\s*\|/.test(l) && i + 1 < lines.length && RE_TABLE_SEP.test(lines[i + 1]));
  }

  function Renderer(opts) {
    this.link = (opts && opts.link) || function (href) { return { href: href }; };
    this.idPrefix = (opts && opts.idPrefix) || '';
  }

  Renderer.prototype.inline = function (text) {
    var codes = [];
    var self = this;
    // Protect code spans first so nothing inside them is formatted.
    text = text.replace(/`([^`]+)`/g, function (m, c) {
      codes.push('<code>' + esc(c) + '</code>');
      return '\u0000' + (codes.length - 1) + '\u0000';
    });
    text = esc(text);
    text = text.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, function (m, label, href) {
      var raw = href.replace(/&amp;/g, '&');
      if (!/^(https?:|#|\/|\.{0,2}\/?[\w-])/i.test(raw) || /^\s*(javascript|data|vbscript):/i.test(raw)) return label;
      var l = self.link(raw);
      return '<a href="' + esc(l.href) + '"' + (l.external ? ' target="_blank" rel="noopener"' : '') + '>' + label + '</a>';
    });
    text = text.replace(/\*\*([^*]+?)\*\*/g, '<strong>$1</strong>');
    text = text.replace(/(^|[^\w*])\*([^*\s](?:[^*]*?[^*\s])?)\*(?![\w*])/g, '$1<em>$2</em>');
    text = text.replace(/(^|[^\w])_([^_\s](?:[^_]*?[^_\s])?)_(?!\w)/g, '$1<em>$2</em>');
    return text.replace(/\u0000(\d+)\u0000/g, function (m, n) { return codes[+n]; });
  };

  Renderer.prototype.blocks = function (lines, tight) {
    var out = [];
    var i = 0;
    while (i < lines.length) {
      var line = lines[i];
      if (isBlank(line)) { i++; continue; }

      if (RE_FENCE.test(line)) {
        var lang = line.replace(/^\s*```/, '').trim();
        var code = [];
        i++;
        while (i < lines.length && !RE_FENCE.test(lines[i])) code.push(lines[i++]);
        i++; // closing fence
        out.push('<pre' + (lang ? ' data-lang="' + esc(lang) + '"' : '') + '><code>' + esc(code.join('\n')) + '</code></pre>');
        continue;
      }

      var h = line.match(RE_HEADING);
      if (h) {
        var level = h[1].length;
        out.push('<h' + level + ' id="' + esc(this.idPrefix + slug(h[2])) + '">' + this.inline(h[2]) + '</h' + level + '>');
        i++;
        continue;
      }

      if (RE_HR.test(line)) { out.push('<hr>'); i++; continue; }

      if (/^\s*\|/.test(line) && i + 1 < lines.length && RE_TABLE_SEP.test(lines[i + 1])) {
        var rows = [line];
        i += 2;
        while (i < lines.length && /^\s*\|/.test(lines[i])) rows.push(lines[i++]);
        out.push(this.table(rows));
        continue;
      }

      if (RE_QUOTE.test(line)) {
        var q = [];
        while (i < lines.length && !isBlank(lines[i]) && RE_QUOTE.test(lines[i])) q.push(lines[i++].replace(RE_QUOTE, ''));
        out.push('<blockquote>' + this.blocks(q) + '</blockquote>');
        continue;
      }

      if (RE_ITEM.test(line)) {
        var base = indentOf(line);
        var listLines = [];
        while (i < lines.length) {
          var l = lines[i];
          if (isBlank(l)) {
            // A blank line continues the list only if indented content follows.
            var j = i + 1;
            while (j < lines.length && isBlank(lines[j])) j++;
            if (j < lines.length && (indentOf(lines[j]) > base || (indentOf(lines[j]) === base && RE_ITEM.test(lines[j])))) {
              for (; i < j; i++) listLines.push('');
              continue;
            }
            break;
          }
          if (indentOf(l) < base) break;
          if (indentOf(l) === base && !RE_ITEM.test(l) && startsBlock(lines, i)) break;
          listLines.push(l.slice(base));
          i++;
        }
        out.push(this.list(listLines));
        continue;
      }

      var para = [];
      while (i < lines.length && !isBlank(lines[i]) && !(para.length && startsBlock(lines, i))) para.push(lines[i++].trim());
      var html = this.inline(para.join(' '));
      out.push(tight ? html : '<p>' + html + '</p>');
    }
    return out.join('\n');
  };

  Renderer.prototype.list = function (lines) {
    var first = lines[0].match(RE_ITEM);
    var ordered = /\d/.test(first[2]);
    var items = [];
    var cur = null;
    for (var i = 0; i < lines.length; i++) {
      var m = indentOf(lines[i]) === 0 ? lines[i].match(RE_ITEM) : null;
      if (m) {
        cur = { width: m[2].length + 1, lines: [m[3]], loose: false };
        items.push(cur);
      } else {
        if (isBlank(lines[i])) {
          // Blank line followed by a continuation paragraph makes the item loose.
          var next = lines[i + 1];
          if (next && !RE_ITEM.test(next.slice(Math.min(indentOf(next), cur.width)))) cur.loose = true;
          cur.lines.push('');
        } else {
          cur.lines.push(lines[i].slice(Math.min(indentOf(lines[i]), cur.width)));
        }
      }
    }
    var self = this;
    var start = ordered ? parseInt(first[2], 10) : 1;
    var tag = ordered ? 'ol' : 'ul';
    return '<' + tag + (ordered && start !== 1 ? ' start="' + start + '"' : '') + '>' +
      items.map(function (it) { return '<li>' + self.blocks(it.lines, !it.loose) + '</li>'; }).join('') +
      '</' + tag + '>';
  };

  Renderer.prototype.table = function (rows) {
    var self = this;
    function cells(row) {
      row = row.trim().replace(/^\|/, '').replace(/\|$/, '').replace(/\\\|/g, '\u0001');
      // Pipes inside code spans are part of the cell.
      var parts = [], buf = '', inCode = false;
      for (var k = 0; k < row.length; k++) {
        var ch = row[k];
        if (ch === '`') inCode = !inCode;
        if (ch === '|' && !inCode) { parts.push(buf); buf = ''; } else buf += ch;
      }
      parts.push(buf);
      return parts.map(function (c) { return c.trim().replace(/\u0001/g, '|'); });
    }
    var head = cells(rows[0]);
    var html = '<div class="md-table"><table><thead><tr>' +
      head.map(function (c) { return '<th>' + self.inline(c) + '</th>'; }).join('') + '</tr></thead><tbody>';
    for (var r = 1; r < rows.length; r++) {
      html += '<tr>' + cells(rows[r]).map(function (c) { return '<td>' + self.inline(c) + '</td>'; }).join('') + '</tr>';
    }
    return html + '</tbody></table></div>';
  };

  function render(md, opts) {
    var lines = String(md).replace(/\r\n?/g, '\n').replace(/\t/g, '    ').split('\n');
    return new Renderer(opts).blocks(lines);
  }

  return { render: render, slug: slug };
});
