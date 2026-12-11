/**
 * TOTP（RFC 6238）生成与解析：纯 JS 实现的 SHA-1 + HMAC + Base32 解码，
 * 不依赖 WebCrypto（WKWebView 中 crypto.subtle 在非安全上下文可能不可用）。
 */

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

/** 归一化 Base32 密钥：去除空格/连字符与尾部填充大写；不合法返回 null */
export function normalizeBase32(raw: string): string | null {
  const clean = raw.replace(/[\s-]/g, '').replace(/=+$/, '').toUpperCase();
  return /^[A-Z2-7]+$/.test(clean) ? clean : null;
}

function base32Decode(secret: string): Uint8Array | null {
  const clean = normalizeBase32(secret);
  if (!clean) return null;
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx < 0) return null;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return new Uint8Array(out);
}

function sha1(input: Uint8Array): Uint8Array {
  const bitLen = input.length * 8;
  const paddedLen = Math.ceil((input.length + 9) / 64) * 64;
  const msg = new Uint8Array(paddedLen);
  msg.set(input);
  msg[input.length] = 0x80;
  const view = new DataView(msg.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 4294967296));
  view.setUint32(paddedLen - 4, bitLen >>> 0);

  let h0 = 0x67452301;
  let h1 = 0xefcdab89;
  let h2 = 0x98badcfe;
  let h3 = 0x10325476;
  let h4 = 0xc3d2e1f0;
  const w = new Uint32Array(80);

  for (let chunk = 0; chunk < paddedLen; chunk += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = view.getUint32(chunk + i * 4);
    }
    for (let i = 16; i < 80; i++) {
      const x = w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16];
      w[i] = (x << 1) | (x >>> 31);
    }
    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    for (let i = 0; i < 80; i++) {
      let f: number;
      let k: number;
      if (i < 20) {
        f = (b & c) | (~b & d);
        k = 0x5a827999;
      } else if (i < 40) {
        f = b ^ c ^ d;
        k = 0x6ed9eba1;
      } else if (i < 60) {
        f = (b & c) | (b & d) | (c & d);
        k = 0x8f1bbcdc;
      } else {
        f = b ^ c ^ d;
        k = 0xca62c1d6;
      }
      const temp = (((a << 5) | (a >>> 27)) + f + e + k + w[i]) >>> 0;
      e = d;
      d = c;
      c = (b << 30) | (b >>> 2);
      b = a;
      a = temp;
    }
    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
  }

  const out = new Uint8Array(20);
  const outView = new DataView(out.buffer);
  outView.setUint32(0, h0);
  outView.setUint32(4, h1);
  outView.setUint32(8, h2);
  outView.setUint32(12, h3);
  outView.setUint32(16, h4);
  return out;
}

function hmacSha1(key: Uint8Array, message: Uint8Array): Uint8Array {
  const k = key.length > 64 ? sha1(key) : key;
  const block = new Uint8Array(64);
  block.set(k);
  const ipad = block.map((b) => b ^ 0x36);
  const opad = block.map((b) => b ^ 0x5c);
  const inner = new Uint8Array(64 + message.length);
  inner.set(ipad);
  inner.set(message, 64);
  const innerHash = sha1(inner);
  const outer = new Uint8Array(64 + innerHash.length);
  outer.set(opad);
  outer.set(innerHash, 64);
  return sha1(outer);
}

export interface TotpResult {
  /** 6 位动态码 */
  code: string;
  /** 距离下次刷新剩余秒数 */
  secondsLeft: number;
  /** 本周期剩余比例 0~1（进度条用） */
  progress: number;
}

/** 按 RFC 6238 生成当前 TOTP 码；密钥无效时返回 null */
export function generateTotp(
  secret: string,
  timeMs: number = Date.now(),
  periodSeconds = 30
): TotpResult | null {
  const key = base32Decode(secret);
  if (!key || key.length === 0) return null;

  const seconds = Math.floor(timeMs / 1000);
  const counter = Math.floor(seconds / periodSeconds);
  const msg = new Uint8Array(8);
  new DataView(msg.buffer).setUint32(0, Math.floor(counter / 4294967296));
  new DataView(msg.buffer).setUint32(4, counter >>> 0);

  const hash = hmacSha1(key, msg);
  const offset = hash[19] & 0x0f;
  const binary =
    ((hash[offset] & 0x7f) << 24) |
    ((hash[offset + 1] & 0xff) << 16) |
    ((hash[offset + 2] & 0xff) << 8) |
    (hash[offset + 3] & 0xff);
  const code = String(binary % 1000000).padStart(6, '0');
  const secondsLeft = periodSeconds - (seconds % periodSeconds);
  return { code, secondsLeft, progress: secondsLeft / periodSeconds };
}

export interface ParsedTotpInput {
  /** 归一化后的 Base32 密钥 */
  secret: string;
  issuer?: string;
  account?: string;
}

/**
 * 解析用户输入：支持 otpauth://totp/Issuer:account?secret=...&issuer=... 链接
 * 或裸 Base32 密钥；解析失败返回 null。
 */
export function parseTotpInput(raw: string): ParsedTotpInput | null {
  const input = raw.trim();
  if (!input) return null;

  if (input.toLowerCase().startsWith('otpauth://')) {
    try {
      const url = new URL(input);
      const secret = normalizeBase32(url.searchParams.get('secret') || '');
      if (!secret) return null;
      let issuer = url.searchParams.get('issuer') || undefined;
      let label = '';
      try {
        label = decodeURIComponent(url.pathname.replace(/^\//, ''));
      } catch {
        label = url.pathname.replace(/^\//, '');
      }
      let account: string | undefined = label || undefined;
      if (label.includes(':')) {
        const [head, ...rest] = label.split(':');
        issuer = issuer || head;
        account = rest.join(':');
      }
      return { secret, issuer, account };
    } catch {
      return null;
    }
  }

  const secret = normalizeBase32(input);
  return secret ? { secret } : null;
}
