/**
 * @file framing.js
 * @description 4 字节小端长度前缀帧编解码器，与 fssentry C++ 端 protocol/framing.h 完全一致
 */

export const MAX_RPC_FRAME_BYTES = 16 * 1024 * 1024; // 16 MiB

/**
 * 将 UTF-8 字符串或 Buffer 编码为 [4B LE length][payload] 帧
 * @param {string | Buffer} payload
 * @returns {Buffer}
 */
export function encodeFrame(payload) {
  const body = Buffer.isBuffer(payload) ? payload : Buffer.from(payload, 'utf8');
  if (body.length > MAX_RPC_FRAME_BYTES) {
    throw new RangeError(`RPC frame payload exceeds ${MAX_RPC_FRAME_BYTES} bytes`);
  }
  const frame = Buffer.allocUnsafe(4 + body.length);
  frame.writeUInt32LE(body.length, 0);
  body.copy(frame, 4);
  return frame;
}

/**
 * 流式长度前缀帧解码器（处理 Named Pipe 分片与粘包）
 */
export class FrameDecoder {
  constructor() {
    /** @type {Buffer} */
    this._buf = Buffer.alloc(0);
  }

  /**
   * 喂入一块原始字节，返回本次解析出的全部完整 UTF-8 帧数组
   * @param {Buffer} chunk
   * @returns {string[]}
   */
  push(chunk) {
    if (!chunk || chunk.length === 0) return [];
    this._buf = this._buf.length === 0 ? Buffer.from(chunk) : Buffer.concat([this._buf, chunk]);

    /** @type {string[]} */
    const frames = [];
    while (this._buf.length >= 4) {
      const len = this._buf.readUInt32LE(0);
      if (len > MAX_RPC_FRAME_BYTES) {
        this._buf = Buffer.alloc(0);
        throw new RangeError(`Incoming RPC frame length ${len} exceeds limit ${MAX_RPC_FRAME_BYTES}`);
      }
      if (this._buf.length < 4 + len) {
        break;
      }
      const payload = this._buf.subarray(4, 4 + len).toString('utf8');
      this._buf = this._buf.subarray(4 + len);
      frames.push(payload);
    }
    return frames;
  }

  reset() {
    this._buf = Buffer.alloc(0);
  }
}
