import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, renameSync, rmSync, symlinkSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const MODULES = join(dirname(fileURLToPath(import.meta.url)), "node_modules");
export const REPO = process.env.NLR_REPO || join(homedir(), "nycluxride-site");
export const BASES = process.env.NLR_BASES || join(homedir(), "nycluxride-work", "bases");

export const TREES = {
  "12c7800": { commit: "12c7800af5562f7d3dbf6069a4e1b7910e002cfe", what: "2026-12-04, the site the patches are made on", paths: ["."], modules: true },
  "0eb500f": { commit: "0eb500f0b17b2b65a2d84f067b9aa21ea3cbaff3", what: "2026-12-05, before the six Sprinters", paths: ["api"] },
  "288e3c8": { commit: "288e3c8b072fa2d829c67f0d2a020c82d00d6486", what: "2026-12-06, before the owner set every price", paths: ["api", "scripts"] },
  "1f0773e": { commit: "1f0773ee5614371d6d64e6edbdbf92a69d1d0388", what: "release 3", paths: ["api"] },
  "3a6ea5b": { commit: "3a6ea5b9abb1c76e8cc4872e9e8a9ba6f0d93962", what: "release 29", paths: ["api"] },
  "7be51c4": { commit: "7be51c46b1bea98db392de175010e4b9a1fd6f3a", what: "release 30 with the child seat receipts", paths: ["api"] },
  "a54f318": { commit: "a54f318100eaf4b7a71223810936c45a104b7fcd", what: "release 32", paths: ["api"] },
  "7db8d02": { commit: "7db8d02084d11178765bdad0ad9b736ce564728c", what: "release 34", paths: ["api"] },
  "8e6dfb8": { commit: "8e6dfb86ce111eb114ebe725fd5649bd3c582f63", what: "release 36", paths: ["api"] },
};

const git = (...args) => execFileSync("git", ["-C", REPO, ...args], { stdio: ["ignore", "pipe", "pipe"], maxBuffer: 1 << 28 });

function make(name, { commit, paths }) {
  mkdirSync(BASES, { recursive: true });
  const work = mkdtempSync(join(BASES, `.${name}-`));
  try {
    const tree = join(work, "tree");
    const tar = join(work, "tree.tar");
    mkdirSync(tree);
    git("archive", "--format=tar", "-o", tar, commit, "--", ...paths);
    execFileSync("tar", ["-xf", tar, "-C", tree]);
    try {
      renameSync(tree, join(BASES, name));
    } catch (error) {
      if (!existsSync(join(BASES, name))) throw error;
    }
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

function link(dir) {
  const at = join(dir, "test", "node_modules");
  if (existsSync(at) || !existsSync(MODULES)) return;
  rmSync(at, { force: true });
  try {
    symlinkSync(MODULES, at);
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
  }
}

export function baseTree(name) {
  if (!Object.hasOwn(TREES, name)) throw new Error(`${name} is not in TREES of site/test/bases.mjs`);
  const dir = join(BASES, name);
  if (!existsSync(dir)) make(name, TREES[name]);
  if (TREES[name].modules) link(dir);
  return dir;
}
