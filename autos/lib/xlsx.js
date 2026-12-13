// Minimaler Excel-Schreiber (.xlsx) ohne Abhängigkeiten.
// Ein oder mehrere Tabellenblätter mit fetter, fixierter Kopfzeile, Filter, Spaltenbreiten, Zahlenformaten und echten Links.
import { deflateRawSync } from 'node:zlib';

// ---------- ZIP (xlsx ist ein ZIP-Archiv mit XML-Dateien) ----------
const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
export function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export function zip(files) {
  const local = [];
  const central = [];
  let offset = 0;
  for (const [name, content] of files) {
    const data = Buffer.from(content, 'utf8');
    const packed = deflateRawSync(data);
    const nameBuf = Buffer.from(name, 'utf8');
    const crc = crc32(data);
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(20, 4); head.writeUInt16LE(0x0800, 6); head.writeUInt16LE(8, 8);
    head.writeUInt32LE(0, 10); head.writeUInt32LE(crc, 14); head.writeUInt32LE(packed.length, 18); head.writeUInt32LE(data.length, 22);
    head.writeUInt16LE(nameBuf.length, 26); head.writeUInt16LE(0, 28);
    local.push(head, nameBuf, packed);
    const dir = Buffer.alloc(46);
    dir.writeUInt32LE(0x02014b50, 0); dir.writeUInt16LE(20, 4); dir.writeUInt16LE(20, 6); dir.writeUInt16LE(0x0800, 8); dir.writeUInt16LE(8, 10);
    dir.writeUInt32LE(0, 12); dir.writeUInt32LE(crc, 16); dir.writeUInt32LE(packed.length, 20); dir.writeUInt32LE(data.length, 24);
    dir.writeUInt16LE(nameBuf.length, 28); dir.writeUInt32LE(offset, 42);
    central.push(dir, nameBuf);
    offset += head.length + nameBuf.length + packed.length;
  }
  const centralBuf = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(centralBuf.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, centralBuf, end]);
}

// ---------- Tabelle ----------
const xml = (s) => String(s)
  .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]/g, '') // in XML verbotene Zeichen
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function colName(i) {
  let s = '';
  for (i += 1; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s;
  return s;
}

/** Excel-Datum (Tage seit 30.12.1899) */
export function excelDate(d) {
  return (d.getTime() - Date.UTC(1899, 11, 30)) / 864e5;
}

// Zellformate (Index in cellXfs): 0 normal, 1 Kopf, 2 Euro, 3 Euro mit Cent, 4 Zahl (Standard), 5 Datum, 6 Link, 7 Text umbrechen
const FORMATS = { text: 0, head: 1, eur: 2, eur2: 3, num: 4, date: 5, link: 6, wrap: 7 };

const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="3"><numFmt numFmtId="164" formatCode="#,##0 &quot;€&quot;"/><numFmt numFmtId="165" formatCode="#,##0.00 &quot;€&quot;"/><numFmt numFmtId="166" formatCode="dd.mm.yyyy hh:mm"/></numFmts>
<fonts count="4"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font><font><u/><sz val="11"/><color rgb="FF0563C1"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>
<fills count="5"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF007AFF"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFC6EFCE"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFFC7CE"/></patternFill></fill></fills>
<borders count="1"><border/></borders>
<cellStyleXfs count="1"><xf/></cellStyleXfs>
<cellXfs count="13">
<xf/>
<xf fontId="1" fillId="2" applyFont="1" applyFill="1"><alignment vertical="center"/></xf>
<xf numFmtId="164" applyNumberFormat="1"/>
<xf numFmtId="165" applyNumberFormat="1"/>
<xf numFmtId="0"/>
<xf numFmtId="166" applyNumberFormat="1"/>
<xf fontId="2" applyFont="1"/>
<xf applyAlignment="1"><alignment wrapText="1" vertical="top"/></xf>
<xf fontId="3" applyFont="1" applyAlignment="1"><alignment vertical="top"/></xf>
<xf fillId="3" applyFill="1" applyAlignment="1"><alignment wrapText="1" vertical="top"/></xf>
<xf fillId="4" applyFill="1" applyAlignment="1"><alignment wrapText="1" vertical="top"/></xf>
<xf numFmtId="164" fillId="3" applyNumberFormat="1" applyFill="1"/>
<xf numFmtId="164" fillId="4" applyNumberFormat="1" applyFill="1"/>
</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;

// Zellformate (Index in cellXfs): 8 fett (erste Spalte im Vergleich), 9 grün (bester Wert), 10 rot (schlechtester Wert)
Object.assign(FORMATS, { bold: 8, best: 9, worst: 10 });

/**
 * Ein Tabellenblatt.
 * columns: [{ header, width, type: 'text'|'eur'|'eur2'|'num'|'date'|'link'|'wrap'|'bold' }]
 * rows: Arrays mit Werten (null/'' = leer; date = Date; link = URL).
 * Ein Wert darf auch { v, style } sein – z. B. { v: 12900, style: 'best' } für eine grüne Zelle.
 * filter: Kopfzeile mit Filter (Standard), freezeCol: erste Spalte fixieren (für den Vergleich)
 */
function sheetXml({ columns, rows, filter = true, freezeCol = false }) {
  const links = [];
  const cell = (ref, raw, type) => {
    const value = raw && typeof raw === 'object' && !(raw instanceof Date) ? raw.v : raw;
    const extra = raw && typeof raw === 'object' && !(raw instanceof Date) ? raw.style : null;
    if (value == null || value === '' || (typeof value === 'number' && !Number.isFinite(value))) return '';
    let s = FORMATS[type] ?? 0;
    if (extra === 'best' || extra === 'worst') s = type === 'eur' ? (extra === 'best' ? 11 : 12) : FORMATS[extra];
    if (type === 'date' && value instanceof Date && !Number.isNaN(+value)) return `<c r="${ref}" s="${s}"><v>${excelDate(value)}</v></c>`;
    if (typeof value === 'number') return `<c r="${ref}" s="${s}"><v>${value}</v></c>`;
    if (type === 'link' && /^https?:\/\//.test(value)) links.push({ ref, url: value });
    return `<c r="${ref}" t="inlineStr" s="${s}"><is><t xml:space="preserve">${xml(String(value).slice(0, 32000))}</t></is></c>`;
  };
  const header = `<row r="1" ht="22" customHeight="1">${columns.map((c, i) => cell(`${colName(i)}1`, c.header, 'head')).join('')}</row>`;
  const body = rows.map((row, r) => `<row r="${r + 2}">${columns.map((c, i) => cell(`${colName(i)}${r + 2}`, row[i], c.type)).join('')}</row>`).join('');
  const last = `${colName(columns.length - 1)}${rows.length + 1}`;
  const cols = columns.map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${c.width || 14}" customWidth="1"/>`).join('');
  const hyperlinks = links.length
    ? `<hyperlinks>${links.map((l, i) => `<hyperlink ref="${l.ref}" r:id="rId${i + 1}"/>`).join('')}</hyperlinks>` : '';
  const pane = freezeCol
    ? '<pane xSplit="1" ySplit="1" topLeftCell="B2" activePane="bottomRight" state="frozen"/>'
    : '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>';
  const sheet = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<dimension ref="A1:${last}"/>
<sheetViews><sheetView workbookViewId="0">${pane}</sheetView></sheetViews>
<sheetFormatPr defaultRowHeight="15"/>
<cols>${cols}</cols>
<sheetData>${header}${body}</sheetData>
${filter ? `<autoFilter ref="A1:${last}"/>` : ''}
${hyperlinks}
</worksheet>`;
  const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${links.map((l, i) =>
    `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="${xml(l.url)}" TargetMode="External"/>`).join('')}</Relationships>`;
  return { sheet, rels, last };
}

const sheetName = (n, i) => xml(String(n || `Tabelle${i + 1}`).replace(/[\\/?*[\]:]/g, ' ').slice(0, 31));

/** Arbeitsmappe mit einem oder mehreren Blättern: [{ name, columns, rows, filter, freezeCol }] */
export function buildWorkbook(sheets) {
  const built = sheets.map(sheetXml);
  const names = sheets.map((s, i) => sheetName(s.name, i));
  const defined = sheets.map((s, i) => (s.filter === false ? '' : `<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">'${names[i].replace(/'/g, "''")}'!$A$1:$${colName(s.columns.length - 1)}$${s.rows.length + 1}</definedName>`)).join('');
  return zip([
    ['[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
${built.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('\n')}
<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
</Types>`],
    ['_rels/.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ['xl/workbook.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<sheets>${names.map((n, i) => `<sheet name="${n}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets>
${defined ? `<definedNames>${defined}</definedNames>` : ''}
</workbook>`],
    ['xl/_rels/workbook.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
${built.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('\n')}
<Relationship Id="rId${built.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`],
    ['xl/styles.xml', STYLES],
    ...built.flatMap((b, i) => [[`xl/worksheets/sheet${i + 1}.xml`, b.sheet], [`xl/worksheets/_rels/sheet${i + 1}.xml.rels`, b.rels]]),
  ]);
}

/** Eine Tabelle (wie bisher) */
export function buildXlsx({ sheetName: name = 'Tabelle', columns, rows }) {
  return buildWorkbook([{ name, columns, rows }]);
}
