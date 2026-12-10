import * as fs from "node:fs";
import * as path from "node:path";
import { createHash, randomUUID } from "node:crypto";

const MAX_BYTES = 5 * 1024 * 1024;
const digest = (data: string | Buffer) => createHash("sha256").update(data).digest("hex");

export function readProjectIdentity(json: string): string {
  if (Buffer.byteLength(json, "utf8") > MAX_BYTES) throw new Error("Project exceeds 5 MiB.");
  const value = JSON.parse(json);
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      value.schema !== "vocalizer-project-v1" || value.version !== 2 ||
      typeof value.id !== "string" || value.id.length < 1 || value.id.length > 128) {
    throw new Error("Invalid Vocalizer project metadata.");
  }
  return value.id;
}

function stage(destination: string, json: string): string {
  const temporary = path.join(path.dirname(destination), ".vocalizer-project-" + randomUUID() + ".tmp");
  const fd = fs.openSync(temporary, "wx", 0o600);
  try {
    try { fs.writeFileSync(fd, json, "utf8"); fs.fsyncSync(fd); }
    finally { fs.closeSync(fd); }
    return temporary;
  } catch (error) {
    try { fs.unlinkSync(temporary); } catch { /* preserve original error */ }
    throw error;
  }
}

function cleanup(temporary: string): void {
  try { fs.unlinkSync(temporary); } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") console.error("Project staging cleanup failed:", error);
  }
}

/** Only a path selected by the main-owned dialog can become writable.
 * The renderer never sends a filesystem path. No project path survives restart.
 */
export class ProjectFileStore {
  private known: { id: string; file: string; hash: string } | null = null;

  saveNew(destination: string, json: string): string {
    const id = readProjectIdentity(json);
    if (!path.isAbsolute(destination) || path.extname(destination).toLowerCase() !== ".vocalizer") {
      throw new Error("Select a .vocalizer project destination.");
    }
    const file = path.join(fs.realpathSync(path.dirname(destination)), path.basename(destination));
    const temporary = stage(file, json);
    try {
      try { fs.linkSync(temporary, file); }
      catch (error) {
        if (!["EPERM", "EOPNOTSUPP", "ENOTSUP", "EXDEV", "ENOSYS"].includes((error as NodeJS.ErrnoException).code ?? "")) throw error;
        fs.copyFileSync(temporary, file, fs.constants.COPYFILE_EXCL);
      }
      this.known = { id, file, hash: digest(json) };
      return file;
    } finally { cleanup(temporary); }
  }

  saveKnown(id: string, json: string): string | null {
    if (readProjectIdentity(json) !== id) throw new Error("Project identity mismatch.");
    const previous = this.known;
    if (!previous || previous.id !== id) return null;
    const check = () => {
      const stat = fs.lstatSync(previous.file);
      if (!stat.isFile() || stat.isSymbolicLink() || stat.size > MAX_BYTES ||
          fs.realpathSync(previous.file) !== previous.file ||
          digest(fs.readFileSync(previous.file)) !== previous.hash) {
        throw new Error("Project changed outside Vocalizer. Use Save As to preserve both versions.");
      }
    };
    check();
    const temporary = stage(previous.file, json);
    try {
      check();
      // Same-directory rename publishes a complete revision, leaving the prior
      // file intact if the write/rename fails. External concurrent edits are
      // checked immediately before publication, not locked across processes.
      fs.renameSync(temporary, previous.file);
      this.known = { id, file: previous.file, hash: digest(json) };
      return previous.file;
    } finally { cleanup(temporary); }
  }
}
