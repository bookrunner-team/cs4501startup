// @vitest-environment node

import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

it("[manual] name scan finds a planted blocked name", () => {
  const repo = mkdtempSync(join(tmpdir(), "scan-names-"));
  try {
    const appDirectory = join(repo, "bookrunner-web");
    mkdirSync(appDirectory);
    const git = (...args: string[]) => execFileSync("git", args, { cwd: repo });
    git("init");
    git("config", "user.name", "Fixture Author");
    git("config", "user.email", "fixture@example.test");

    const blockedName = ["Velora", "Quenwick"].join(" ");
    writeFileSync(join(repo, "sample.txt"), blockedName);
    git("add", "sample.txt");
    git("commit", "-m", "Add fixture");
    git("rm", "sample.txt");
    git("commit", "-m", "Remove fixture");

    const scanner = fileURLToPath(new URL("./scan-names.mjs", import.meta.url));
    const result = spawnSync(process.execPath, [scanner, "--repo", appDirectory], {
      env: { ...process.env, SCAN_NAMES_BLOCKLIST: blockedName },
      encoding: "utf8",
    });

    expect(result.status).toBe(1);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

function withRepo(run: (repo: string, git: (...args: string[]) => Buffer) => void) {
  const repo = mkdtempSync(join(tmpdir(), "scan-names-"));
  const git = (...args: string[]) => execFileSync("git", args, { cwd: repo, stdio: "pipe" });
  try {
    git("init");
    git("config", "user.name", "Fixture Author");
    git("config", "user.email", "fixture@example.test");
    writeFileSync(join(repo, ".gitignore"), "ignored.txt\n");
    writeFileSync(join(repo, "tracked.txt"), "Ordinary fixture text");
    git("add", ".");
    git("commit", "-m", "Add clean fixture");
    run(repo, git);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
}

function scan(repo: string, name: string, domains = "", useDefaultDirectory = false) {
  const scanner = fileURLToPath(new URL("./scan-names.mjs", import.meta.url));
  const args = useDefaultDirectory ? [scanner] : [scanner, "--repo", repo];
  const result = spawnSync(process.execPath, args, {
    cwd: useDefaultDirectory ? repo : undefined,
    env: {
      ...process.env,
      SCAN_NAMES_BLOCKLIST: name,
      SCAN_NAMES_EMAIL_DOMAINS: domains,
    },
    encoding: "utf8",
  });
  expect(result.error).toBeUndefined();
  return result;
}

it("returns clean for a repository without findings and reports missing domain configuration", () => {
  withRepo((repo) => {
    const name = ["Mivora", "Trenwick"].join(" ");
    writeFileSync(join(repo, "ignored.txt"), name);
    const result = scan(repo, name, "", true);
    expect(result.status).toBe(0);
    expect(result.stderr).toContain("configure SCAN_NAMES_EMAIL_DOMAINS");
  });
});

it("finds literal blocked names in modified tracked and non-ignored untracked files", () => {
  withRepo((repo) => {
    const name = ["Zelora", "Nimwick+"].join(" ");
    for (const file of ["tracked.txt", "untracked.txt"]) {
      const line = `Private sample: ${name}`;
      writeFileSync(join(repo, file), line);
      const result = scan(repo, name);
      expect(result.status).toBe(1);
      expect(result.stderr).toContain("working tree");
      expect(result.stdout + result.stderr).not.toContain(name);
      expect(result.stdout + result.stderr).not.toContain(line);
      writeFileSync(join(repo, file), "Clean fixture");
    }
  });
});

it("finds a configured synthetic email domain without exposing the address", () => {
  withRepo((repo) => {
    const domain = ["quenwick", "test"].join(".");
    const address = `vela@dept.${domain.toUpperCase()}`;
    writeFileSync(join(repo, "address.txt"), `Private sample: ${address}`);
    const result = scan(repo, "", domain);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("working tree");
    expect(result.stdout + result.stderr).not.toContain(address);
    expect(result.stdout + result.stderr).not.toContain("Private sample:");
  });
});

it("reports an incomplete scan for shallow checkouts and failed Git commands", () => {
  withRepo((repo, git) => {
    const shallow = join(repo, "shallow");
    git("clone", "--depth", "1", "--no-local", repo, shallow);
    const result = scan(shallow, "", "quenwick.test");
    expect(result.status).toBe(2);
    expect(result.stderr).toContain("full Git checkout");

    const invalid = scan(join(repo, "missing"), "", "quenwick.test");
    expect(invalid.status).toBe(2);
    expect(invalid.stderr).toContain("incomplete");
  });
});
