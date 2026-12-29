import { RequestUrlParam, RequestUrlResponse } from "obsidian";
import { GitHubClient } from "../../src/github/githubClient";
import { calculateRawGitBlobSha } from "../../src/sync/hashUtils";

export const settings = {
  owner: "octocat",
  repo: "notes",
  branch: "main",
  excludedPaths: [".obsidian/", ".git/", "_fit/", ".trash/"],
};

export const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);
export const shaOf = (text: string): Promise<string> => calculateRawGitBlobSha(bytes(text));

type TreeEntry = { path: string; sha: string | null };

/** In-memory GitHub branch. A commit whose parent is not the current HEAD is rejected, as on GitHub. */
export class FakeGitHub {
  public readonly files = new Map<string, string>();
  public readonly mutations: string[] = [];
  /** Called before every request. Throw here to simulate a failure at that point. */
  public beforeRequest: (method: string, url: string) => void = () => undefined;
  private readonly blobs = new Map<string, Uint8Array>();
  private readonly trees = new Map<string, TreeEntry[]>();
  private readonly commits = new Map<string, { tree: string; parent?: string }>();
  private counter = 0;
  private head = "commit_0";

  public async put(path: string, text: string): Promise<string> {
    const sha = await shaOf(text);
    this.blobs.set(sha, bytes(text));
    this.files.set(path, sha);
    return sha;
  }

  /** A commit made outside Vault Relay. */
  public async commit(path: string, text: string): Promise<void> {
    await this.put(path, text);
    this.head = `commit_external_${++this.counter}`;
  }

  public texts(): Record<string, string> {
    const entries = Array.from(this.files, ([path, sha]) => [path, new TextDecoder().decode(this.blobs.get(sha))]);
    return Object.fromEntries(entries) as Record<string, string>;
  }

  public commitCount(): number {
    return this.mutations.filter((m) => m.startsWith("PATCH")).length;
  }

  public client(connection = settings): GitHubClient {
    return new GitHubClient({ token: "tok", ...connection, requestFn: (params) => this.handle(params) });
  }

  private async handle(params: RequestUrlParam): Promise<RequestUrlResponse> {
    const { url } = params;
    const method = params.method || "GET";
    this.beforeRequest(method, url);
    const reply = (json: unknown, status = 200): RequestUrlResponse => ({
      status,
      headers: {},
      text: JSON.stringify(json),
      arrayBuffer: new ArrayBuffer(0),
      json,
    });

    if (method !== "GET") {
      this.mutations.push(`${method} ${url.replace(/^.*\/git\//, "")}`);
      const payload = JSON.parse(String(params.body)) as {
        content?: string;
        tree?: TreeEntry[] | string;
        parents?: string[];
        sha?: string;
        force?: boolean;
      };
      if (url.endsWith("/git/blobs")) {
        const content = new Uint8Array(Buffer.from(payload.content || "", "base64"));
        const sha = await calculateRawGitBlobSha(content);
        this.blobs.set(sha, content);
        return reply({ sha });
      }
      if (url.endsWith("/git/trees")) {
        const sha = `tree_${++this.counter}`;
        this.trees.set(sha, payload.tree as TreeEntry[]);
        return reply({ sha });
      }
      if (url.endsWith("/git/commits")) {
        const sha = `commit_${++this.counter}`;
        this.commits.set(sha, { tree: payload.tree as string, parent: payload.parents?.[0] });
        return reply({ sha, tree: { sha: payload.tree } });
      }
      if (url.includes("/git/refs/heads/")) {
        if (payload.force) throw new Error("Forced ref update");
        const commit = this.commits.get(payload.sha || "");
        if (!commit || commit.parent !== this.head) return reply({ message: "Update is not a fast forward" }, 422);
        for (const entry of this.trees.get(commit.tree) || []) {
          if (entry.sha === null) this.files.delete(entry.path);
          else this.files.set(entry.path, entry.sha);
        }
        this.head = payload.sha || this.head;
        return reply({ ref: "refs/heads/main", object: { sha: this.head } });
      }
      throw new Error(`Unhandled mutation: ${method} ${url}`);
    }

    if (url.includes("/branches/")) {
      return reply({ name: "main", commit: { sha: this.head, commit: { tree: { sha: `tree_${this.head}` } } } });
    }
    if (url.includes("/git/ref/heads/")) return reply({ ref: "refs/heads/main", object: { sha: this.head } });
    if (url.includes("/git/commits/")) return reply({ sha: this.head, tree: { sha: `tree_${this.head}` } });
    if (url.includes("/git/trees/")) {
      return reply({
        sha: `tree_${this.head}`,
        truncated: false,
        tree: Array.from(this.files, ([path, sha]) => ({
          path,
          sha,
          type: "blob",
          mode: "100644",
          size: this.blobs.get(sha)?.byteLength ?? 0,
        })),
      });
    }
    if (url.includes("/git/blobs/")) {
      const content = this.blobs.get(url.split("/git/blobs/")[1].split("?")[0]);
      if (!content) throw new Error(`Unknown blob: ${url}`);
      return reply({ encoding: "base64", content: Buffer.from(content).toString("base64"), size: content.byteLength });
    }
    throw new Error(`Unhandled request: ${method} ${url}`);
  }
}
