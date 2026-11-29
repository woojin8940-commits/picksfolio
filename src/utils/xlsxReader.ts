/**
 * 아주 작은 .xlsx 읽기 — 첫 시트의 칸들을 글자 표로 돌려준다.
 *
 * 내려받은 배송 정보 엑셀에 송장번호를 적어 다시 올리는 데만 쓴다. 엑셀이 다시 저장하면
 * zip 이 deflate 로 압축되고 글자가 공유 문자열표(sharedStrings)로 옮겨 가므로 둘 다 읽는다.
 * 압축 풀기는 브라우저 내장 DecompressionStream('deflate-raw') 을 쓴다 — 라이브러리를 들이지 않는다.
 */

type Entry = { name: string; method: number; compSize: number; offset: number };

const dec = new TextDecoder();

function entries(buf: Uint8Array): Entry[] {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  // 끝에서 중앙 디렉터리 끝 표시(0x06054b50)를 찾는다.
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('not a zip');
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const out: Entry[] = [];
  for (let n = 0; n < count; n++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const method = dv.getUint16(p + 10, true);
    const compSize = dv.getUint32(p + 20, true);
    const nameLen = dv.getUint16(p + 28, true);
    const extraLen = dv.getUint16(p + 30, true);
    const commentLen = dv.getUint16(p + 32, true);
    const offset = dv.getUint32(p + 42, true);
    const name = dec.decode(buf.subarray(p + 46, p + 46 + nameLen));
    out.push({ name, method, compSize, offset });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

async function readEntry(buf: Uint8Array, e: Entry): Promise<string> {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const nameLen = dv.getUint16(e.offset + 26, true);
  const extraLen = dv.getUint16(e.offset + 28, true);
  const start = e.offset + 30 + nameLen + extraLen;
  const data = buf.subarray(start, start + e.compSize);
  if (e.method === 0) return dec.decode(data);
  if (e.method !== 8) throw new Error('unsupported compression');
  const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw' as CompressionFormat));
  return await new Response(stream).text();
}

const colIndex = (ref: string) => {
  const letters = (ref.match(/^[A-Z]+/) || [''])[0];
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
};

const textOf = (el: Element) =>
  Array.from(el.getElementsByTagName('t')).map((t) => t.textContent || '').join('');

/** 첫 시트를 글자 표로. 빈 칸은 ''. */
export async function readXlsxRows(file: File): Promise<string[][]> {
  const buf = new Uint8Array(await file.arrayBuffer());
  const list = entries(buf);
  const find = (name: string) => list.find((e) => e.name.replace(/^\//, '') === name);

  // 첫 시트 경로: workbook 의 첫 sheet → rels 의 대상. 못 찾으면 sheet1.xml.
  let sheetPath = 'xl/worksheets/sheet1.xml';
  try {
    const wb = find('xl/workbook.xml');
    const rels = find('xl/_rels/workbook.xml.rels');
    if (wb && rels) {
      const parser = new DOMParser();
      const wbDoc = parser.parseFromString(await readEntry(buf, wb), 'application/xml');
      const first = wbDoc.getElementsByTagName('sheet')[0];
      const rid = first?.getAttribute('r:id') || first?.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
      const relDoc = parser.parseFromString(await readEntry(buf, rels), 'application/xml');
      const rel = Array.from(relDoc.getElementsByTagName('Relationship')).find((r) => r.getAttribute('Id') === rid);
      const target = rel?.getAttribute('Target') || '';
      if (target) sheetPath = target.startsWith('/') ? target.slice(1) : `xl/${target.replace(/^\.\//, '')}`;
    }
  } catch {
    /* 기본 경로로 */
  }

  const sheet = find(sheetPath) || list.find((e) => /^xl\/worksheets\/sheet\d+\.xml$/.test(e.name));
  if (!sheet) throw new Error('no sheet');

  const parser = new DOMParser();
  const shared: string[] = [];
  const ss = find('xl/sharedStrings.xml');
  if (ss) {
    const doc = parser.parseFromString(await readEntry(buf, ss), 'application/xml');
    for (const si of Array.from(doc.getElementsByTagName('si'))) shared.push(textOf(si));
  }

  const doc = parser.parseFromString(await readEntry(buf, sheet), 'application/xml');
  const rows: string[][] = [];
  for (const row of Array.from(doc.getElementsByTagName('row'))) {
    const r = Number(row.getAttribute('r') || rows.length + 1) - 1;
    const cells: string[] = [];
    let auto = 0;
    for (const c of Array.from(row.getElementsByTagName('c'))) {
      const ref = c.getAttribute('r');
      const ci = ref ? colIndex(ref) : auto;
      auto = ci + 1;
      const t = c.getAttribute('t');
      let v = '';
      if (t === 'inlineStr') v = textOf(c);
      else {
        const raw = c.getElementsByTagName('v')[0]?.textContent || '';
        v = t === 's' ? shared[Number(raw)] || '' : raw;
      }
      cells[ci] = v.trim();
    }
    for (let i = 0; i < cells.length; i++) if (cells[i] === undefined) cells[i] = '';
    rows[r] = cells;
  }
  for (let i = 0; i < rows.length; i++) if (!rows[i]) rows[i] = [];
  return rows;
}
