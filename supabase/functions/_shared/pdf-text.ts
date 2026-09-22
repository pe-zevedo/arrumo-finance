const oneByteDecoder = new TextDecoder('windows-1252');

export async function extractPdfText(bytes: Uint8Array): Promise<string> {
  const chunks: string[] = [];

  for (const stream of findPdfStreams(bytes)) {
    const contentBytes = stream.flateEncoded ? await inflateBytes(stream.bytes) : stream.bytes;
    if (!contentBytes) continue;

    const content = oneByteDecoder.decode(contentBytes);
    chunks.push(...extractTextBlocks(content));
  }

  return normalizeText(chunks.join('\n')).slice(0, 100_000);
}

interface PdfStream {
  bytes: Uint8Array;
  flateEncoded: boolean;
}

function findPdfStreams(bytes: Uint8Array): PdfStream[] {
  const source = oneByteDecoder.decode(bytes);
  const streams: PdfStream[] = [];
  let cursor = 0;

  while (streams.length < 100) {
    const streamIndex = source.indexOf('stream', cursor);
    if (streamIndex < 0) break;

    const dictionaryStart = source.lastIndexOf('<<', streamIndex);
    const dictionaryEnd = source.lastIndexOf('>>', streamIndex);
    const endStreamIndex = source.indexOf('endstream', streamIndex + 6);
    if (dictionaryStart < 0 || dictionaryEnd < dictionaryStart || dictionaryEnd > streamIndex || endStreamIndex < 0) {
      cursor = streamIndex + 6;
      continue;
    }

    const dictionary = source.slice(dictionaryStart, dictionaryEnd + 2);
    cursor = endStreamIndex + 9;
    if (/\/Subtype\s*\/Image\b/i.test(dictionary)) continue;

    let dataStart = streamIndex + 6;
    if (source[dataStart] === '\r' && source[dataStart + 1] === '\n') dataStart += 2;
    else if (source[dataStart] === '\r' || source[dataStart] === '\n') dataStart += 1;

    const declaredLength = Number(/\/Length\s+(\d+)/i.exec(dictionary)?.[1]);
    let dataEnd = Number.isInteger(declaredLength) && declaredLength >= 0
      ? Math.min(dataStart + declaredLength, bytes.byteLength)
      : endStreamIndex;
    if (!Number.isInteger(declaredLength)) {
      while (dataEnd > dataStart && (source[dataEnd - 1] === '\r' || source[dataEnd - 1] === '\n')) dataEnd -= 1;
    }

    const filterText = /\/Filter\s*(?:\/([A-Za-z0-9]+)|\[[^\]]*\/([A-Za-z0-9]+)[^\]]*\])/i.exec(dictionary);
    const filter = (filterText?.[1] ?? filterText?.[2] ?? '').toLowerCase();
    if (filter && filter !== 'flatedecode' && filter !== 'fl') continue;

    streams.push({
      bytes: bytes.slice(dataStart, dataEnd),
      flateEncoded: filter === 'flatedecode' || filter === 'fl',
    });
  }

  return streams;
}

async function inflateBytes(bytes: Uint8Array): Promise<Uint8Array | null> {
  for (const format of ['deflate', 'deflate-raw'] as const) {
    try {
      const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream(format));
      return new Uint8Array(await new Response(stream).arrayBuffer());
    } catch {
      // Try the alternate PDF deflate framing.
    }
  }
  return null;
}

function extractTextBlocks(content: string): string[] {
  const blocks: string[] = [];
  const textBlockPattern = /BT\b([\s\S]*?)\bET/g;

  for (const match of content.matchAll(textBlockPattern)) {
    const block = match[1] ?? '';
    const strings = extractPdfStrings(block);
    if (strings.length) blocks.push(strings.join('\n'));
  }

  if (!blocks.length) {
    const strings = extractPdfStrings(content);
    if (strings.length) blocks.push(strings.join('\n'));
  }

  return blocks;
}

function extractPdfStrings(content: string): string[] {
  const strings: string[] = [];

  for (let index = 0; index < content.length; index += 1) {
    const character = content[index];
    if (character === '(') {
      const parsed = parseLiteralString(content, index);
      if (!parsed) continue;
      strings.push(parsed.value);
      index = parsed.endIndex;
    } else if (character === '<' && content[index + 1] !== '<') {
      const parsed = parseHexString(content, index);
      if (!parsed) continue;
      strings.push(parsed.value);
      index = parsed.endIndex;
    }
  }

  return strings.filter((value) => /[A-Za-zÀ-ÿ0-9€]/.test(value));
}

function parseLiteralString(content: string, startIndex: number): { value: string; endIndex: number } | null {
  const bytes: number[] = [];
  let depth = 1;
  let index = startIndex + 1;

  while (index < content.length) {
    const character = content[index] ?? '';
    const code = content.charCodeAt(index) & 0xff;

    if (character === '\\') {
      const next = content[index + 1] ?? '';
      if (next === '\r' || next === '\n') {
        index += next === '\r' && content[index + 2] === '\n' ? 3 : 2;
        continue;
      }
      if (/[0-7]/.test(next)) {
        const octal = (content.slice(index + 1).match(/^[0-7]{1,3}/)?.[0]) ?? '';
        bytes.push(Number.parseInt(octal, 8) & 0xff);
        index += 1 + octal.length;
        continue;
      }

      bytes.push(escapedByte(next));
      index += 2;
      continue;
    }

    if (character === '(') {
      depth += 1;
      bytes.push(code);
      index += 1;
      continue;
    }

    if (character === ')') {
      depth -= 1;
      if (depth === 0) return { value: decodePdfStringBytes(bytes), endIndex: index };
      bytes.push(code);
      index += 1;
      continue;
    }

    bytes.push(code);
    index += 1;
  }

  return null;
}

function parseHexString(content: string, startIndex: number): { value: string; endIndex: number } | null {
  const endIndex = content.indexOf('>', startIndex + 1);
  if (endIndex < 0) return null;

  const hex = content.slice(startIndex + 1, endIndex).replace(/\s+/g, '');
  if (!hex || !/^[0-9A-F]+$/i.test(hex)) return null;

  const padded = hex.length % 2 === 0 ? hex : `${hex}0`;
  const bytes = padded.match(/.{2}/g)?.map((pair) => Number.parseInt(pair, 16)) ?? [];
  return { value: decodePdfStringBytes(bytes), endIndex };
}

function escapedByte(character: string): number {
  switch (character) {
    case 'n':
      return 0x0a;
    case 'r':
      return 0x0d;
    case 't':
      return 0x09;
    case 'b':
      return 0x08;
    case 'f':
      return 0x0c;
    default:
      return character.charCodeAt(0) & 0xff;
  }
}

function decodePdfStringBytes(bytes: number[]): string {
  const data = Uint8Array.from(bytes);
  if (data[0] === 0xfe && data[1] === 0xff) return new TextDecoder('utf-16be').decode(data.slice(2));
  if (data[0] === 0xff && data[1] === 0xfe) return new TextDecoder('utf-16le').decode(data.slice(2));
  return oneByteDecoder.decode(data);
}

function normalizeText(value: string): string {
  return value
    .replace(/\r/g, '')
    .replace(/[\t\f\v]+/g, ' ')
    .replace(/ {2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
