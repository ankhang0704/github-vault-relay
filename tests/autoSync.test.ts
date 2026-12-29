/**
 * Automatic sync: when it runs, and what it must never do without the user.
 *
 * "Two devices" are two in-memory vaults that share one in-memory GitHub branch.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App, MarkdownView, PluginManifest, TFile } from "obsidian";
import { GitHubOfflineError } from "../src/github/githubClient";
import VaultRelayPlugin from "../src/main";
import { DEFAULT_SETTINGS, VaultRelaySettings, VaultRelaySettingTab } from "../src/settings";
import { AUTO_SYNC_QUIET_MS, AutoSync } from "../src/sync/autoSync";
import { acquireMutationLease, releaseMutationLease } from "../src/sync/mutationCoordinator";
import { StorageManager } from "../src/sync/storageManager";
import { UnifiedSyncEngine, UnifiedSyncResult } from "../src/sync/unifiedSyncEngine";
import { MockElement, MockWorkspace } from "./__mocks__/obsidian";
import { FakeGitHub, settings } from "./helpers/fakeGitHub";

const workspaceOf = (app: App): MockWorkspace => app.workspace as unknown as MockWorkspace;

class Device {
  public readonly app = new App();
  public readonly notices: string[] = [];
  public settings: VaultRelaySettings = { ...settings, autoSync: true };
  public readonly autoSync: AutoSync;

  constructor(private readonly github: FakeGitHub) {
    this.autoSync = new AutoSync({
      app: this.app,
      getSettings: () => this.settings,
      createEngine: async () => new UnifiedSyncEngine(this.app, this.settings, this.github.client()),
      notify: (message) => this.notices.push(message),
    });
  }

  public manualSync(): Promise<UnifiedSyncResult> {
    return new UnifiedSyncEngine(this.app, this.settings, this.github.client()).executeSync();
  }

  public write(path: string, text: string): Promise<void> {
    return this.app.vault.adapter.write(path, text);
  }

  public async notes(): Promise<Record<string, string>> {
    const notes: Record<string, string> = {};
    for (const file of this.app.vault.getFiles()) notes[file.path] = await this.app.vault.read(file);
    return notes;
  }

  public openNote(path: string, text: string): MarkdownView {
    const file = this.app.vault.getAbstractFileByPath(path) as TFile;
    const View = MarkdownView as unknown as new (file: TFile, text: string) => MarkdownView;
    const view = new View(file, text);
    workspaceOf(this.app).leaves = [{ view }];
    return view;
  }
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Automatic sync: when it runs", () => {
  let app: App;
  let current: VaultRelaySettings;
  let executeSync: ReturnType<typeof vi.fn>;
  let notices: string[];
  let autoSync: AutoSync;

  const done = { status: "PASS", conflictCount: 0, summaryMessage: "", finalReport: { items: [] } };

  beforeEach(async () => {
    vi.useFakeTimers();
    app = new App();
    current = { ...settings, autoSync: true };
    executeSync = vi.fn(async () => done);
    notices = [];
    autoSync = new AutoSync({
      app,
      getSettings: () => current,
      createEngine: async () => ({ executeSync }) as unknown as UnifiedSyncEngine,
      notify: (message) => notices.push(message),
    });
    await StorageManager.saveState(app, { version: 1, manualSyncTarget: "octocat/notes@main", files: {} });
  });

  it("AUTO-001: is off by default and does nothing while off", async () => {
    expect(DEFAULT_SETTINGS.autoSync).toBeUndefined();
    current = { ...settings };

    await autoSync.run();
    autoSync.scheduleAfterChange();
    await vi.advanceTimersByTimeAsync(AUTO_SYNC_QUIET_MS * 2);

    expect(executeSync).not.toHaveBeenCalled();
    expect(notices).toEqual([]);
  });

  it("AUTO-002: many edits become one run, 30 seconds after the last one", async () => {
    for (let i = 0; i < 10; i++) {
      autoSync.scheduleAfterChange();
      await vi.advanceTimersByTimeAsync(5_000);
    }
    await vi.advanceTimersByTimeAsync(AUTO_SYNC_QUIET_MS - 5_001);
    expect(executeSync).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    expect(executeSync).toHaveBeenCalledTimes(1);
    expect(executeSync).toHaveBeenCalledWith(undefined, { automatic: true });
  });

  it("AUTO-003: nothing runs after it is stopped", async () => {
    autoSync.scheduleAfterChange();
    autoSync.stop();
    autoSync.scheduleAfterChange();
    await autoSync.run();
    await vi.advanceTimersByTimeAsync(AUTO_SYNC_QUIET_MS * 2);
    expect(executeSync).not.toHaveBeenCalled();
  });

  it("AUTO-004: waits for another operation to finish, then runs", async () => {
    const lease = acquireMutationLease(app, "Safe Pull");
    await autoSync.run();
    await vi.advanceTimersByTimeAsync(AUTO_SYNC_QUIET_MS);
    expect(executeSync).not.toHaveBeenCalled();

    if (lease) releaseMutationLease(lease);
    await vi.advanceTimersByTimeAsync(AUTO_SYNC_QUIET_MS);
    expect(executeSync).toHaveBeenCalledTimes(1);
    expect(notices).toEqual([]);
  });

  it("AUTO-005: needs one manual sync for the current repository and branch", async () => {
    for (const change of [{ repo: "other" }, { branch: "draft" }]) {
      current = { ...settings, autoSync: true, ...change };
      await autoSync.run();
      await autoSync.run();
    }
    expect(executeSync).not.toHaveBeenCalled();
    expect(notices).toEqual([expect.stringContaining("Run one manual sync")]);
  });

  it("AUTO-006: stays silent while offline", async () => {
    vi.stubGlobal("navigator", { onLine: false });
    await autoSync.run();
    expect(executeSync).not.toHaveBeenCalled();
    expect(notices).toEqual([]);
  });

  it("AUTO-007: reports a repeated failure once, without the token, and again after a success", async () => {
    const token = `github_pat_${"a".repeat(40)}`;
    executeSync.mockRejectedValue(new Error(`Bad credentials for ${token}`));
    await autoSync.run();
    await autoSync.run();
    expect(notices).toHaveLength(1);
    expect(notices[0]).toContain("Automatic sync failed");
    expect(notices[0]).not.toContain(token);

    executeSync.mockResolvedValueOnce(done);
    await autoSync.run();
    await autoSync.run();
    expect(notices).toHaveLength(2);
  });
});

describe("Automatic sync: two devices", () => {
  let github: FakeGitHub;
  let phone: Device;
  let desktop: Device;

  beforeEach(async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    // Skip the short waits between retries, but keep the long request timeouts
    const realSetTimeout = globalThis.setTimeout;
    vi.stubGlobal("setTimeout", (callback: () => void, ms = 0) => realSetTimeout(callback, ms <= 5_000 ? 0 : ms));
    github = new FakeGitHub();
    phone = new Device(github);
    desktop = new Device(github);
    await phone.write("a.md", "first note");
    await phone.write("b.md", "second note, longer");
    await phone.manualSync();
    await desktop.manualSync();
  });

  it("AUTO-101: new and edited notes reach the other device in one commit", async () => {
    const commitsBefore = github.commitCount();
    await phone.write("a.md", "first note, edited on the phone");
    await phone.write("new.md", "created on the phone");

    await phone.autoSync.run();
    await desktop.autoSync.run();

    expect(github.commitCount()).toBe(commitsBefore + 1);
    expect(await desktop.notes()).toEqual(await phone.notes());
    expect((await desktop.notes())["new.md"]).toBe("created on the phone");
    expect([...phone.notices, ...desktop.notices]).toEqual([]);
  });

  it("AUTO-102: a run with nothing to do changes nothing on either side", async () => {
    const mutations = github.mutations.length;
    const before = await phone.notes();
    await phone.autoSync.run();
    await phone.autoSync.run();
    expect(github.mutations).toHaveLength(mutations);
    expect(await phone.notes()).toEqual(before);
  });

  it("AUTO-103: a note deleted here stays on GitHub until a manual sync", async () => {
    await phone.app.vault.adapter.remove("a.md");
    await phone.write("b.md", "second note, edited while a.md waits");

    await phone.autoSync.run();
    await phone.autoSync.run();
    expect(github.texts()).toEqual({ "a.md": "first note", "b.md": "second note, edited while a.md waits" });
    expect(phone.notices).toEqual([expect.stringContaining("1 deletion(s) to confirm")]);

    await phone.manualSync();
    expect(github.files.has("a.md")).toBe(false);
  });

  it("AUTO-104: a note deleted on GitHub stays here until a manual sync", async () => {
    await phone.app.vault.adapter.remove("a.md");
    await phone.manualSync();
    await github.commit("c.md", "added on GitHub");

    await desktop.autoSync.run();
    await desktop.autoSync.run();
    expect(Object.keys(await desktop.notes()).sort()).toEqual(["a.md", "b.md", "c.md"]);
    expect(desktop.notices).toHaveLength(1);

    await desktop.manualSync();
    expect(Object.keys(await desktop.notes()).sort()).toEqual(["b.md", "c.md"]);
  });

  it("AUTO-105: a renamed note is renamed on the other device, not duplicated", async () => {
    await phone.app.vault.adapter.rename("a.md", "renamed.md");
    await phone.autoSync.run();
    await desktop.autoSync.run();

    const expected = { "renamed.md": "first note", "b.md": "second note, longer" };
    expect(github.texts()).toEqual(expected);
    expect(await desktop.notes()).toEqual(expected);
  });

  it("AUTO-106: the old name stays on GitHub when the new name cannot be uploaded", async () => {
    await phone.app.vault.adapter.rename("a.md", "B.md"); // collides with b.md on Windows and iPhone
    await phone.autoSync.run();
    expect(github.texts()["a.md"]).toBe("first note");
  });

  it("AUTO-107: a conflict pauses automatic sync and both versions survive", async () => {
    await phone.write("a.md", "edited on the phone");
    await desktop.write("a.md", "edited on the desktop!");
    await phone.autoSync.run();
    await github.commit("c.md", "added on GitHub");
    await desktop.write("d.md", "added on the desktop");
    const mutations = github.mutations.length;

    await desktop.autoSync.run();
    await desktop.autoSync.run();

    expect(github.texts()["a.md"]).toBe("edited on the phone");
    expect((await desktop.notes())["a.md"]).toBe("edited on the desktop!");
    expect(github.mutations).toHaveLength(mutations);
    expect(desktop.notices).toEqual([expect.stringContaining("1 conflict(s) to review")]);
    expect(await desktop.app.vault.adapter.exists(StorageManager.getConflictsDirPath(desktop.app))).toBe(false);
    expect(Object.keys(await desktop.notes())).not.toContain("c.md");
  });

  it("AUTO-108: a note with unsaved text is not overwritten", async () => {
    await phone.write("a.md", "newer version from the phone");
    await phone.autoSync.run();
    const view = desktop.openNote("a.md", "first note, still typing");

    await desktop.autoSync.run();
    expect((await desktop.notes())["a.md"]).toBe("first note");
    expect(view.getViewData()).toBe("first note, still typing");

    // Obsidian saves the text, which now differs from GitHub: a conflict, not an overwrite
    await desktop.write("a.md", "first note, still typing");
    await desktop.autoSync.run();
    expect((await desktop.notes())["a.md"]).toBe("first note, still typing");
    expect(github.texts()["a.md"]).toBe("newer version from the phone");
  });

  it("AUTO-109: an open note without unsaved text is updated, even with Windows line endings", async () => {
    await desktop.write("lines.md", "one\r\ntwo");
    await desktop.autoSync.run();
    await phone.autoSync.run();
    await phone.write("lines.md", "one\ntwo\nthree");
    await phone.autoSync.run();

    desktop.openNote("lines.md", "one\ntwo");
    await desktop.autoSync.run();
    expect((await desktop.notes())["lines.md"]).toContain("three");
  });

  it("AUTO-110: a remote commit made during the run is kept", async () => {
    await phone.write("a.md", "edited on the phone");
    let isMoved = false;
    github.beforeRequest = (method, url) => {
      if (method === "POST" && url.endsWith("/git/commits") && !isMoved) {
        isMoved = true;
        void github.commit("c.md", "added on GitHub meanwhile");
      }
    };
    await phone.autoSync.run();
    await phone.autoSync.run();

    expect(isMoved).toBe(true);
    expect(github.texts()).toMatchObject({ "a.md": "edited on the phone", "c.md": "added on GitHub meanwhile" });
    expect(await phone.notes()).toEqual(github.texts());
  });

  const seeds = Array.from({ length: 30 }, (_, i) => i + 1);
  it.each(seeds)("AUTO-111: random edits, renames, deletions and lost connections lose nothing (seed %i)", async (seed) => {
    let state = seed * 7919;
    const random = (max: number): number => {
      state = (state * 1103515245 + 12345) % 2147483648;
      return Math.floor((state / 2147483648) * max);
    };
    const devices = [phone, desktop];
    const seenBy = new Map(devices.map((d) => [d, new Set(Object.values(github.texts()))]));
    const onGitHub = new Set(Object.values(github.texts()));
    let texts = 0;

    const checkedRun = async (device: Device): Promise<void> => {
      const localBefore = await device.notes();
      const remoteBefore = github.texts();
      for (const text of Object.values(localBefore)) seenBy.get(device)?.add(text);

      await device.autoSync.run();

      const localAfter = await device.notes();
      const remoteAfter = github.texts();
      for (const [path, text] of Object.entries(localBefore)) {
        if (localAfter[path] === text) continue;
        expect(onGitHub, `${path} was replaced here before it reached GitHub`).toContain(text);
        if (localAfter[path] === undefined) expect(Object.values(localAfter), `${path} was deleted here`).toContain(text);
      }
      for (const [path, text] of Object.entries(remoteBefore)) {
        if (remoteAfter[path] === text) continue;
        expect(seenBy.get(device), `${path} was replaced on GitHub unseen`).toContain(text);
        if (remoteAfter[path] === undefined) {
          expect(Object.values(remoteAfter), `${path} was deleted on GitHub`).toContain(text);
        }
      }
      for (const text of Object.values(localAfter)) seenBy.get(device)?.add(text);
      for (const text of Object.values(remoteAfter)) onGitHub.add(text);
    };

    for (let step = 0; step < 14; step++) {
      const device = devices[random(2)];
      const paths = Object.keys(await device.notes());
      const path = paths[random(paths.length)];
      // Every text has its own length, because the hash cache compares size and modified time
      const text = `text ${++texts} ${"x".repeat(texts)}`;
      switch (random(6)) {
        case 0:
          await device.write(`note-${texts}.md`, text);
          break;
        case 1:
          if (path) await device.write(path, text);
          break;
        case 2:
          if (path) await device.app.vault.adapter.rename(path, `moved-${texts}.md`);
          break;
        case 3:
          if (path && random(3) === 0) await device.app.vault.adapter.remove(path);
          break;
        case 4: {
          let requestsLeft = random(12);
          github.beforeRequest = () => {
            if (requestsLeft-- <= 0) throw new GitHubOfflineError();
          };
          await checkedRun(device);
          github.beforeRequest = () => undefined;
          break;
        }
        default:
          await checkedRun(device);
      }
    }

    for (const device of [phone, desktop, phone, desktop]) await checkedRun(device);

    // With nothing left for the user to decide, both devices and GitHub hold the same notes
    const previews = await Promise.all(
      devices.map(async (d) => new UnifiedSyncEngine(d.app, d.settings, github.client()).executeSync(undefined, { automatic: true }))
    );
    if (previews.every((r) => r.finalReport.items.every((it) => it.category === "UNCHANGED"))) {
      expect(await phone.notes()).toEqual(github.texts());
      expect(await desktop.notes()).toEqual(github.texts());
    }
  });
});

describe("Automatic sync: plugin wiring", () => {
  const manifest: PluginManifest = {
    id: "github-vault-relay",
    name: "GitHub Vault Relay",
    version: "0.0.0",
    minAppVersion: "1.11.4",
    description: "",
    author: "",
  };

  it("AUTO-201: runs on open, on return to the foreground and after a change, and stops on unload", async () => {
    const app = new App();
    const plugin = new VaultRelayPlugin(app, manifest);
    const vaultEvents = new Map<string, () => void>();
    let onVisibility: () => void = () => undefined;
    const page = { visibilityState: "visible" };
    vi.stubGlobal("document", page);
    vi.spyOn(app.vault, "on").mockImplementation(((name: string, callback: () => void) => {
      vaultEvents.set(name, callback);
      return {};
    }) as never);
    vi.spyOn(plugin, "registerDomEvent").mockImplementation(((_el: unknown, _type: string, callback: () => void) => {
      onVisibility = callback;
    }) as never);
    const run = vi.spyOn(AutoSync.prototype, "run").mockResolvedValue();
    const schedule = vi.spyOn(AutoSync.prototype, "scheduleAfterChange").mockReturnValue();
    const stop = vi.spyOn(AutoSync.prototype, "stop");

    await plugin.onload();
    expect(vaultEvents.size).toBe(0);
    workspaceOf(app).layoutReadyCallbacks.forEach((callback) => callback());
    expect(run).toHaveBeenCalledTimes(1);

    onVisibility();
    expect(run).toHaveBeenCalledTimes(2);
    page.visibilityState = "hidden";
    onVisibility();
    expect(run).toHaveBeenCalledTimes(2);

    expect([...vaultEvents.keys()].sort()).toEqual(["create", "delete", "modify", "rename"]);
    vaultEvents.forEach((callback) => callback());
    expect(schedule).toHaveBeenCalledTimes(4);

    plugin.onunload();
    expect(stop).toHaveBeenCalledTimes(1);
  });

  it("AUTO-202: the settings toggle saves the choice and starts a run", async () => {
    const app = new App();
    const plugin = new VaultRelayPlugin(app, manifest);
    const saveData = vi.spyOn(plugin, "saveData");
    const run = vi.spyOn(plugin, "runAutoSync").mockResolvedValue();
    const tab = new VaultRelaySettingTab(app, plugin);
    tab.display();

    const container = tab.containerEl as unknown as MockElement;
    const toggle = container.findAll((el) => el.attributes["type"] === "checkbox")[0];
    toggle.onchange?.();

    await vi.waitFor(() => expect(run).toHaveBeenCalledTimes(1));
    expect(plugin.settings.autoSync).toBe(true);
    expect(saveData).toHaveBeenCalledWith(expect.objectContaining({ autoSync: true }));
  });
});
