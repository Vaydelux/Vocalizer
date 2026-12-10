import { describe, it, expect } from "bun:test";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { ProjectFileStore } from "../../electron/main/services/project-file";
const json = (id: string, title: string) => JSON.stringify({schema:"vocalizer-project-v1",version:2,id,title});
describe("native project revision publication", () => {
  it("saves, updates the owned revision, rejects collisions and preserves external edits", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "vocalizer-project-"));
    try {
      const store = new ProjectFileStore();
      const file = path.join(root, "mix.vocalizer");
      expect(store.saveKnown("a", json("a","first"))).toBeNull();
      store.saveNew(file, json("a","first"));
      expect(() => store.saveNew(file, json("b","collision"))).toThrow();
      expect(store.saveKnown("a", json("a","second"))).toBe(fs.realpathSync(file));
      expect(fs.readFileSync(file,"utf8")).toBe(json("a","second"));
      expect(store.saveKnown("b", json("b","different"))).toBeNull();
      fs.writeFileSync(file, json("a","external"));
      expect(() => store.saveKnown("a", json("a","third"))).toThrow();
      expect(fs.readFileSync(file,"utf8")).toBe(json("a","external"));
      expect(fs.readdirSync(root)).toEqual(["mix.vocalizer"]);
      expect(() => store.saveNew(path.join(root,"bad.txt"), json("a","x"))).toThrow();
      expect(() => store.saveNew(path.join(root,"bad.vocalizer"), "{}")).toThrow();
    } finally { fs.rmSync(root,{recursive:true,force:true}); }
  });
});
