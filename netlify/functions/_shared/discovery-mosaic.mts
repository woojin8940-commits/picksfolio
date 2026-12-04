import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";
import jpeg from "jpeg-js";

/**
 * 멤버십이 없는 브랜드에게 보여 주는 모자이크 썸네일 · 프로필 사진.
 *
 *   - 화면에는 게시물 코드 · 아이디 대신 암호화한 토큰만 보낸다(주소로 원본을 알아내지 못하게).
 *   - 이미지는 서버에서 아주 작게(가로 MOSAIC_W 칸) 줄여 보낸다. 화면이 픽셀 그대로 키워서 모자이크로 보인다.
 *     원본 해상도는 브라우저에 오지 않으므로 개발자 도구로도 되돌릴 수 없다.
 * 키: AFFILIATE_PII_KEY 에서 HKDF 로 이 용도 전용 키를 뽑는다(그 키 자체는 바꾸지 않는다).
 */
let cached: Buffer | null = null;
const key = () => {
  if (cached) return cached;
  const raw = String(process.env.AFFILIATE_PII_KEY || "").trim();
  if (!raw) throw new Error("no key");
  cached = Buffer.from(hkdfSync("sha256", Buffer.from(raw, "utf8"), Buffer.alloc(0), Buffer.from("discovery-mosaic-v1"), 32));
  return cached;
};

export type MosaicKind = "c" | "u";

/** 게시물(c: 코드) · 프로필(u: 아이디)을 토큰으로. 키가 없으면 빈 문자열(화면은 자물쇠 자리로). */
export function mosaicToken(kind: MosaicKind, value: string): string {
  try {
    const iv = randomBytes(12);
    const c = createCipheriv("aes-256-gcm", key(), iv);
    const ct = Buffer.concat([c.update(`${kind}:${value}`, "utf8"), c.final()]);
    return Buffer.concat([iv, c.getAuthTag(), ct]).toString("base64url");
  } catch {
    return "";
  }
}

export function readMosaicToken(token: string): { kind: MosaicKind; value: string } | null {
  try {
    const b = Buffer.from(token, "base64url");
    if (b.length < 30) return null;
    const d = createDecipheriv("aes-256-gcm", key(), b.subarray(0, 12));
    d.setAuthTag(b.subarray(12, 28));
    const plain = Buffer.concat([d.update(b.subarray(28)), d.final()]).toString("utf8");
    const m = plain.match(/^([cu]):(.+)$/);
    return m ? { kind: m[1] as MosaicKind, value: m[2] } : null;
  } catch {
    return null;
  }
}

/** JPEG 를 cols 칸(세로는 비율대로)으로 평균 내서 작은 JPEG 로. JPEG 가 아니면 null. */
export function pixelate(buf: ArrayBuffer | Uint8Array, cols: number): Uint8Array | null {
  try {
    const img = jpeg.decode(buf instanceof Uint8Array ? buf : new Uint8Array(buf), { useTArray: true, maxMemoryUsageInMB: 64 });
    const rows = Math.max(1, Math.round((img.height / img.width) * cols));
    const out = new Uint8Array(cols * rows * 4);
    for (let by = 0; by < rows; by++) {
      for (let bx = 0; bx < cols; bx++) {
        const x0 = Math.floor((bx * img.width) / cols), x1 = Math.floor(((bx + 1) * img.width) / cols);
        const y0 = Math.floor((by * img.height) / rows), y1 = Math.floor(((by + 1) * img.height) / rows);
        let r = 0, g = 0, b = 0, n = 0;
        for (let y = y0; y < y1; y += 2) {
          for (let x = x0; x < x1; x += 2) {
            const i = (y * img.width + x) * 4;
            r += img.data[i]; g += img.data[i + 1]; b += img.data[i + 2]; n++;
          }
        }
        const o = (by * cols + bx) * 4;
        out[o] = n ? r / n : 200; out[o + 1] = n ? g / n : 200; out[o + 2] = n ? b / n : 200; out[o + 3] = 255;
      }
    }
    return jpeg.encode({ data: out, width: cols, height: rows }, 85).data;
  } catch {
    return null;
  }
}
