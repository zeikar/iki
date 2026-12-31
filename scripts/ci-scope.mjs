/**
 * Exits 0 when nothing between the commit given and HEAD can change a test's
 * result: Markdown, a package's version, the plugin's manifests. CI
 * (`.github/workflows/ci.yml`) then runs the version tests alone, a release's
 * commits being the code the commit before them was tested with. Any other
 * file exits 1, a name it does not know included.
 */

import { execFileSync } from "node:child_process";

const base = process.argv[2];
const git = (...args) => execFileSync("git", args, { encoding: "utf8" });

const LIGHT = [
  /\.md$/,
  /^plugin\/\.(claude|codex)-plugin\/plugin\.json$/,
  /^plugin\/\.mcp\.json$/,
];

/** The package.json at `commit` without its version. */
function manifest(commit, file) {
  const { version: _, ...rest } = JSON.parse(git("show", `${commit}:${file}`));
  // As text: the order of `exports` conditions counts.
  return JSON.stringify(rest);
}

const heavy = git("diff", "--name-status", "--no-renames", base, "HEAD")
  .split("\n")
  .filter(Boolean)
  .map((line) => line.split("\t"))
  .filter(([status, file]) => {
    if (LIGHT.some((name) => name.test(file))) return false;
    return !(
      status === "M" &&
      /^packages\/[^/]+\/package\.json$/.test(file) &&
      manifest(base, file) === manifest("HEAD", file)
    );
  })
  .map(([, file]) => file);

console.log(
  heavy.length === 0
    ? "versions and docs only"
    : `full run for ${heavy.length} file(s): ${heavy.slice(0, 5).join(", ")}`,
);
process.exit(heavy.length === 0 ? 0 : 1);
