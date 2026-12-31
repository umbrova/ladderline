import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import AdmZip from "adm-zip";
import { importZip, IMPORT_MAX_BYTES, IMPORT_MAX_FILES } from "../../src/core/import.js";
import { LadderlineError } from "../../src/core/errors.js";

// These write many files, which can be slow on a busy machine.
vi.setConfig({ testTimeout: 30_000 });

let dir: string;
let target: string;
let zipPath: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "ladderline-test-"));
  target = join(dir, "target");
  mkdirSync(target);
  zipPath = join(dir, "in.zip");
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function zipBytes(files: Record<string, Buffer>): Buffer {
  const zip = new AdmZip();
  zip.addFile("ladderline/config.yaml", Buffer.from("version: 1\n"));
  for (const [name, content] of Object.entries(files)) zip.addFile(`ladderline/${name}`, content);
  return zip.toBuffer();
}

/** Rewrites every "unpacked size" in the zip's headers, as a zip that lies about its size would. */
function claimSize(zip: Buffer, size: number): Buffer {
  for (let i = 0; i + 4 <= zip.length; i++) {
    const signature = zip.readUInt32LE(i);
    if (signature === 0x04034b50) zip.writeUInt32LE(size, i + 22);
    if (signature === 0x02014b50) zip.writeUInt32LE(size, i + 24);
  }
  return zip;
}

const refused = (pattern: RegExp) => {
  expect(() => importZip(target, zipPath, {})).toThrow(LadderlineError);
  expect(() => importZip(target, zipPath, {})).toThrow(pattern);
  expect(existsSync(join(target, "ladderline"))).toBe(false);
};

describe("4. import limits", () => {
  it("are 20,000 files and 200 MB", () => {
    expect([IMPORT_MAX_FILES, IMPORT_MAX_BYTES]).toEqual([20_000, 200 * 1024 * 1024]);
  });

  it("refuses more than 20,000 files", () => {
    const files: Record<string, Buffer> = {};
    for (let i = 0; i < 20_000; i++) files[`p/${i}.md`] = Buffer.alloc(0); // plus config.yaml
    writeFileSync(zipPath, zipBytes(files));
    refused(/20,000 files/);
  }, 60_000);

  it.each([0, 1, 100])("counts the real unpacked size when the headers claim %i bytes", (claimed) => {
    const half = Buffer.alloc(IMPORT_MAX_BYTES / 2 + 1);
    writeFileSync(zipPath, claimSize(zipBytes({ "p/a.md": half, "p/b.md": half }), claimed));
    refused(/200 MB/);
  }, 60_000);

  it("isn't fooled by headers that claim a huge size for a small file", () => {
    writeFileSync(zipPath, claimSize(zipBytes({ "p/a.md": Buffer.from("small") }), 0xf0000000));
    importZip(target, zipPath, {});
    expect(readFileSync(join(target, "ladderline", "p", "a.md"), "utf8")).toBe("small");
  });
});

describe("4. everything is checked before anything is written", () => {
  it("a damaged file at the end of the zip", () => {
    const zip = zipBytes({ "aaa/x.md": Buffer.from("fine"), "zzz/y.md": Buffer.from("y".repeat(5000)) });
    const at = zip.indexOf("ladderline/zzz/y.md") + "ladderline/zzz/y.md".length;
    zip[at + 3] ^= 0xff;
    writeFileSync(zipPath, zip);
    refused(/damaged/);
  });

  it("a file that isn't a zip, or isn't there", () => {
    writeFileSync(zipPath, "not a zip");
    refused(/can't be read as a zip/);
    zipPath = join(dir, "missing.zip");
    refused(/can't be read as a zip/);
  });

  it("a zip with no config.yaml, which wouldn't give a workspace", () => {
    const zip = new AdmZip();
    zip.addFile("ladderline/sarah/person.yaml", Buffer.from("name: Sarah\n"));
    zip.writeZip(zipPath);
    refused(/config\.yaml/);
  });

  it("a name used as both a file and a folder", () => {
    writeFileSync(zipPath, zipBytes({ "aaa.md": Buffer.from("x"), "aaa.md/b.md": Buffer.from("y") }));
    refused(/aaa\.md/);
  });

  it("a folder in the way of a file in the existing workspace", () => {
    mkdirSync(join(target, "ladderline", "zzz", "y.md"), { recursive: true });
    writeFileSync(join(target, "ladderline", "config.yaml"), "version: 1\n");
    writeFileSync(zipPath, zipBytes({ "aaa/x.md": Buffer.from("x"), "zzz/y.md": Buffer.from("y") }));
    expect(() => importZip(target, zipPath, {})).toThrow(/zzz\/y\.md/);
    expect(existsSync(join(target, "ladderline", "aaa"))).toBe(false);
  });

  it("never overwrites files in a ladderline/ folder that isn't a workspace yet", () => {
    mkdirSync(join(target, "ladderline", "aaa"), { recursive: true });
    writeFileSync(join(target, "ladderline", "aaa", "x.md"), "mine");
    writeFileSync(zipPath, zipBytes({ "aaa/x.md": Buffer.from("theirs") }));
    expect(importZip(target, zipPath, {}).skippedConflicts).toEqual(["ladderline/aaa/x.md"]);
    expect(readFileSync(join(target, "ladderline", "aaa", "x.md"), "utf8")).toBe("mine");
  });
});
