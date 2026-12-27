export interface ZipEntryInput {
  readonly name: string;
  readonly bytes: Uint8Array;
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

/** Compute standard IEEE 802.3 CRC-32 checksum over a byte array. */
export function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    const byte = bytes[i] ?? 0;
    crc = (CRC_TABLE[(crc ^ byte) & 0xff] ?? 0) ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/** Deduplicate archive entry filenames case-insensitively while preserving extensions. */
export function dedupeZipEntryNames(names: readonly string[]): string[] {
  const seen = new Set<string>();
  return names.map((rawName) => {
    const cleaned = rawName.trim().replaceAll(/[\\/:*?"<>|]/g, "_") || "image";
    const lower = cleaned.toLowerCase();
    if (!seen.has(lower)) {
      seen.add(lower);
      return cleaned;
    }

    const dotIdx = cleaned.lastIndexOf(".");
    const base = dotIdx > 0 ? cleaned.slice(0, dotIdx) : cleaned;
    const ext = dotIdx > 0 ? cleaned.slice(dotIdx) : "";
    let suffix = 2;
    while (seen.has(`${base} (${suffix})${ext}`.toLowerCase())) {
      suffix += 1;
    }
    const unique = `${base} (${suffix})${ext}`;
    seen.add(unique.toLowerCase());
    return unique;
  });
}

function getDosTimestamp(date: Date): { dosTime: number; dosDate: number } {
  const year = Math.min(2107, Math.max(1980, date.getFullYear()));
  const month = date.getMonth() + 1;
  const day = date.getDate();
  const hours = date.getHours();
  const minutes = date.getMinutes();
  const seconds = Math.floor(date.getSeconds() / 2);

  const dosTime = ((hours & 0x1f) << 11) | ((minutes & 0x3f) << 5) | (seconds & 0x1f);
  const dosDate = (((year - 1980) & 0x7f) << 9) | ((month & 0x0f) << 5) | (day & 0x1f);
  return { dosTime, dosDate };
}

/**
 * Assemble a standard PKZIP archive using STORE (method 0, zero re-compression overhead for
 * already-compressed WebP/JPEG/PNG assets) with UTF-8 filenames and valid CRC-32 checksums.
 */
export function buildZipBytes(
  entries: readonly ZipEntryInput[],
  timestamp = new Date(),
): Uint8Array {
  const encoder = new TextEncoder();
  const uniqueNames = dedupeZipEntryNames(entries.map((entry) => entry.name));
  const { dosTime, dosDate } = getDosTimestamp(timestamp);

  const prepared = entries.map((entry, idx) => {
    const nameBytes = encoder.encode(uniqueNames[idx] ?? "image");
    const checksum = crc32(entry.bytes);
    return {
      nameBytes,
      bytes: entry.bytes,
      crc: checksum,
      offset: 0,
    };
  });

  let localTotal = 0;
  let centralTotal = 0;
  for (const item of prepared) {
    item.offset = localTotal;
    localTotal += 30 + item.nameBytes.length + item.bytes.length;
    centralTotal += 46 + item.nameBytes.length;
  }

  const totalBytes = localTotal + centralTotal + 22;
  const out = new Uint8Array(totalBytes);
  const view = new DataView(out.buffer);

  // Local file headers + payloads
  let pos = 0;
  for (const item of prepared) {
    view.setUint32(pos, 0x04034b50, true); // Local file header signature
    view.setUint16(pos + 4, 20, true); // Version needed to extract (2.0)
    view.setUint16(pos + 6, 0x0800, true); // General purpose flag: UTF-8 filename
    view.setUint16(pos + 8, 0, true); // Compression method: 0 (STORE)
    view.setUint16(pos + 10, dosTime, true);
    view.setUint16(pos + 12, dosDate, true);
    view.setUint32(pos + 14, item.crc, true);
    view.setUint32(pos + 18, item.bytes.length, true); // Compressed size
    view.setUint32(pos + 22, item.bytes.length, true); // Uncompressed size
    view.setUint16(pos + 26, item.nameBytes.length, true);
    view.setUint16(pos + 28, 0, true); // Extra field length
    out.set(item.nameBytes, pos + 30);
    pos += 30 + item.nameBytes.length;
    out.set(item.bytes, pos);
    pos += item.bytes.length;
  }

  // Central directory headers
  const centralOffset = pos;
  for (const item of prepared) {
    view.setUint32(pos, 0x02014b50, true); // Central directory signature
    view.setUint16(pos + 4, 20, true); // Version made by
    view.setUint16(pos + 6, 20, true); // Version needed
    view.setUint16(pos + 8, 0x0800, true); // UTF-8 filename flag
    view.setUint16(pos + 10, 0, true); // STORE
    view.setUint16(pos + 12, dosTime, true);
    view.setUint16(pos + 14, dosDate, true);
    view.setUint32(pos + 16, item.crc, true);
    view.setUint32(pos + 20, item.bytes.length, true);
    view.setUint32(pos + 24, item.bytes.length, true);
    view.setUint16(pos + 28, item.nameBytes.length, true);
    view.setUint16(pos + 30, 0, true); // Extra length
    view.setUint16(pos + 32, 0, true); // Comment length
    view.setUint16(pos + 34, 0, true); // Disk number start
    view.setUint16(pos + 36, 0, true); // Internal attrs
    view.setUint32(pos + 38, 0, true); // External attrs
    view.setUint32(pos + 42, item.offset, true); // Relative offset of local header
    out.set(item.nameBytes, pos + 46);
    pos += 46 + item.nameBytes.length;
  }

  // End of Central Directory record
  view.setUint32(pos, 0x06054b50, true);
  view.setUint16(pos + 4, 0, true);
  view.setUint16(pos + 6, 0, true);
  view.setUint16(pos + 8, prepared.length, true);
  view.setUint16(pos + 10, prepared.length, true);
  view.setUint32(pos + 12, centralTotal, true);
  view.setUint32(pos + 16, centralOffset, true);
  view.setUint16(pos + 20, 0, true);

  return out;
}

/** Package encoded image blobs into a downloadable `application/zip` Blob. */
export async function createZipFromBlobs(
  entries: readonly { readonly name: string; readonly blob: Blob }[],
): Promise<Blob> {
  const loaded: ZipEntryInput[] = await Promise.all(
    entries.map(async (entry) => ({
      name: entry.name,
      bytes: new Uint8Array(await entry.blob.arrayBuffer()),
    })),
  );
  const zipBytes = buildZipBytes(loaded);
  const copy = new Uint8Array(zipBytes.byteLength);
  copy.set(zipBytes);
  return new Blob([copy.buffer], { type: "application/zip" });
}
