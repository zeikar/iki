import { spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const script = fileURLToPath(
  new URL(
    "../../../plugin/skills/iki-create-image/gen-images.sh",
    import.meta.url,
  ),
);

let root: string;
let work: string;
let marker: string;
let env: NodeJS.ProcessEnv;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "gen-images-"));
  work = join(root, "work");
  mkdirSync(work);
  marker = join(root, "exec-ran");
  const home = join(root, "codex-home");
  mkdirSync(join(home, "generated_images", "s1"), { recursive: true });
  writeFileSync(join(home, "generated_images", "s1", "img.png"), "png");
  const bin = join(root, "bin");
  mkdirSync(bin);
  // Stands in for codex: the preflight answers, and `exec` records that a job ran.
  const stub = join(bin, "codex");
  writeFileSync(
    stub,
    `#!/bin/sh
case "$1" in
  login) exit 0 ;;
  features) echo "image_generation  stable  true" ;;
  exec) echo ran >> "${marker}"; echo "session id: s1" ;;
esac
`,
  );
  chmodSync(stub, 0o755);
  env = {
    ...process.env,
    PATH: `${bin}:${process.env.PATH}`,
    CODEX_HOME: home,
  };
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

const run = (output: string) =>
  spawnSync("bash", [script, work, `p::${output}`], {
    env,
    encoding: "utf8",
  });

describe("gen-images.sh outputs", () => {
  it("refuses a project-relative output before any job", () => {
    const r = run("iki-char/x/out.png");
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain("iki-char/x/out.png");
    expect(r.stderr).toContain(join(work, "iki-char/x/out.png"));
    expect(r.stderr).toContain(work);
    expect(existsSync(marker)).toBe(false);
  });

  it("refuses an absolute output before any job", () => {
    const r = run(join(root, "out.png"));
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain(join(root, "out.png"));
    expect(existsSync(marker)).toBe(false);
  });

  it("refuses an output that climbs out of the work dir before any job", () => {
    const r = run("../x.png");
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain("../x.png");
    expect(r.stderr).toContain(`${work}/../x.png`);
    expect(r.stderr).toContain(work);
    expect(existsSync(marker)).toBe(false);
  });

  it("refuses an output whose sub-folder is a link leading out of the work dir", () => {
    const outside = join(root, "outside");
    mkdirSync(outside);
    symlinkSync(outside, join(work, "linked"));
    const r = run("linked/a.png");
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain("linked/a.png");
    expect(existsSync(marker)).toBe(false);
    expect(existsSync(join(outside, "a.png"))).toBe(false);
  });

  it("refuses an output that is a folder, or ends with a slash", () => {
    mkdirSync(join(work, "variants"));
    for (const output of ["variants", "variants/"]) {
      const r = run(output);
      expect(r.status).not.toBe(0);
      expect(r.stderr).toContain("variants");
      expect(existsSync(marker)).toBe(false);
    }
  });

  it("refuses two outputs that are one file through a link", () => {
    mkdirSync(join(work, "variants"));
    symlinkSync(join(work, "variants"), join(work, "same"));
    const r = spawnSync(
      "bash",
      [script, work, "p::variants/a.png", "p::same/a.png"],
      { env, encoding: "utf8" },
    );
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain("duplicate output filename: same/a.png");
    expect(existsSync(marker)).toBe(false);
  });

  it("refuses two outputs that differ only in case, one file on a case-insensitive filesystem", () => {
    const r = spawnSync("bash", [script, work, "p::face.png", "p::FACE.png"], {
      env,
      encoding: "utf8",
    });
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain("duplicate output filename: FACE.png");
    expect(existsSync(marker)).toBe(false);
  });

  it("collects an output in an existing sub-folder of the work dir", () => {
    mkdirSync(join(work, "variants"));
    const r = run("variants/a.png");
    expect(r.status).toBe(0);
    expect(existsSync(marker)).toBe(true);
    expect(readFileSync(join(work, "variants/a.png"), "utf8")).toBe("png");
  });
});
