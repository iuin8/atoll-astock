// Optional PNG artifact storage. Tests only write files when an explicit directory is supplied.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
export const DEFAULT_ARTIFACT_DIR = join(HERE, "..", ".artifacts");

export function artifactDirFromEnv() {
  const value = process.env.ATOLL_TEST_ARTIFACTS;
  if (!value || value === "0" || value === "false") return null;
  return value === "1" || value === "true" ? DEFAULT_ARTIFACT_DIR : value;
}

export function saveScreenshot(dir, name, buffer) {
  if (!dir) return null;
  mkdirSync(dir, { recursive: true });
  const target = join(dir, name.endsWith(".png") ? name : name + ".png");
  writeFileSync(target, buffer);
  return target;
}

export function pngSize(buffer) {
  const signature = "89504e470d0a1a0a";
  if (!Buffer.isBuffer(buffer) || buffer.length < 24 || buffer.subarray(0, 8).toString("hex") !== signature) {
    throw new Error("not a PNG buffer");
  }
  if (buffer.subarray(12, 16).toString("ascii") !== "IHDR") throw new Error("PNG without IHDR");
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}
