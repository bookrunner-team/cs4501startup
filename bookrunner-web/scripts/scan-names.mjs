import { spawnSync } from "node:child_process";
import { lstatSync, readFileSync, readlinkSync } from "node:fs";
import { resolve } from "node:path";

const maxBuffer = 64 * 1024 * 1024;
const entries = (value = "") => value.split(/\r?\n/).map((entry) => entry.trim().toLowerCase()).filter(Boolean);
const domainPattern = /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/;
const emailPattern = /[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@([a-z0-9-]+(?:\.[a-z0-9-]+)+)/g;

function git(directory, args, input) {
  const result = spawnSync("git", ["--no-replace-objects", ...args], {
    cwd: directory,
    input,
    encoding: "utf8",
    maxBuffer,
  });
  if (result.status !== 0 || result.error) throw new Error("git");
  return result.stdout;
}

function matches(text, names, domains) {
  const normalized = text.toLowerCase();
  if (names.some((name) => normalized.includes(name))) return true;
  if (!domains.length) return false;
  for (const [, host] of normalized.matchAll(emailPattern)) {
    if (domains.some((domain) => host === domain || host.endsWith(`.${domain}`))) return true;
  }
  return false;
}

function workingTreeFinding(root, names, domains) {
  const paths = git(root, ["ls-files", "-z", "--cached", "--others", "--exclude-standard"]);
  let found = false;
  for (const path of new Set(paths.split("\0").filter(Boolean))) {
    const file = resolve(root, path);
    let info;
    try {
      info = lstatSync(file);
    } catch (error) {
      if (error.code === "ENOENT" || error.code === "ENOTDIR") continue;
      throw error;
    }
    // Git stores symlink targets as text and submodules as commit pointers.
    if (!info.isFile() && !info.isSymbolicLink()) continue;
    const text = info.isSymbolicLink() ? readlinkSync(file) : readFileSync(file, "utf8");
    if (matches(text, names, domains)) found = true;
  }
  return found;
}

function historyFinding(root, names, domains) {
  const objects = git(root, ["rev-list", "--objects", "--all", "--no-object-names"]);
  if (!objects) return false;
  const types = git(root, ["cat-file", "--batch-check=%(objectname) %(objecttype)"], objects);
  let found = false;
  for (const line of types.trimEnd().split("\n")) {
    const [id, type] = line.split(" ");
    if (!["blob", "tree", "commit", "tag"].includes(type)) throw new Error("object");
    if (type === "blob" && matches(git(root, ["cat-file", "blob", id]), names, domains)) found = true;
  }
  return found;
}

function run(args) {
  if (args.length && (args.length !== 2 || args[0] !== "--repo" || !args[1])) {
    console.error("Usage: node scripts/scan-names.mjs [--repo <path>]");
    return 2;
  }

  const names = entries(process.env.SCAN_NAMES_BLOCKLIST);
  const domains = entries(process.env.SCAN_NAMES_EMAIL_DOMAINS);
  if (!domains.length) {
    console.error("Email-domain scan skipped: configure SCAN_NAMES_EMAIL_DOMAINS with newline-separated domains.");
  } else if (domains.some((domain) => !domainPattern.test(domain))) {
    console.error("Invalid SCAN_NAMES_EMAIL_DOMAINS configuration. Supply domain names only.");
    return 2;
  }

  try {
    const root = git(args[1] ?? process.cwd(), ["rev-parse", "--show-toplevel"]).trimEnd();
    if (git(root, ["rev-parse", "--is-shallow-repository"]).trim() !== "false") {
      console.error("Name scan incomplete: a full Git checkout is required.");
      return 2;
    }
    const current = workingTreeFinding(root, names, domains);
    const history = historyFinding(root, names, domains);
    if (current) console.error("Name scan found blocked content in the working tree.");
    if (history) console.error("Name scan found blocked content in Git history.");
    return current || history ? 1 : 0;
  } catch {
    // Git errors and filesystem errors can contain private paths or content.
    console.error("Name scan incomplete: unable to read the working tree or Git history.");
    return 2;
  }
}

process.exitCode = run(process.argv.slice(2));
