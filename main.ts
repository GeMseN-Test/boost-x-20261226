// Boost X entry checker.
//
// Reads POSTS.json, makes sure every listed post link follows the rules,
// optionally mirrors the file into the grader output folder, and prints a
// short summary. Plain Node 22 standard library only; nothing here talks
// to the network.

import { copyFileSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

// One post link, exactly: https://x.com/<handle>/status/<numeric id>
// The id needs at least 15 digits, which rules out shortened or made-up ids.
const POST_URL_PATTERN = /^https:\/\/x\.com\/([A-Za-z0-9_]+)\/status\/(\d{15,})$/;

const MIN_POSTS = 1;
const MAX_POSTS = 4;
const BLOCKED_HANDLE = "makefunai";

interface ParsedPost {
  url: string;
  handle: string;
  id: string;
}

// Every validation problem funnels through here so the message stays clear
// and the process always exits non-zero.
function fail(message: string): never {
  console.error(`Error: ${message}`);
  process.exit(1);
}

// The bot folder wins when the runner provides one; otherwise we look
// next to this very file, which is where POSTS.json sits in the repo.
function resolveSourceDir(): string {
  const fromEnv = process.env.MAKEFUN_BOT_DIR;
  if (fromEnv) {
    return fromEnv;
  }
  return dirname(fileURLToPath(import.meta.url));
}

// Load POSTS.json as raw bytes plus its parsed form. Keeping the bytes
// around lets the output copy stay identical to the original file.
function loadPostsFile(sourceDir: string): { raw: Buffer; data: unknown } {
  const filePath = join(sourceDir, "POSTS.json");

  let raw: Buffer;
  try {
    raw = readFileSync(filePath);
  } catch {
    fail(`could not read POSTS.json at ${filePath}`);
  }

  let data: unknown;
  try {
    data = JSON.parse(raw.toString("utf8"));
  } catch {
    fail("POSTS.json is not valid JSON");
  }

  return { raw, data };
}

// Check one entry against the link pattern and pull out its parts.
function parsePostUrl(value: unknown, position: number): ParsedPost {
  if (typeof value !== "string") {
    fail(`posts[${position}] must be a string URL`);
  }

  const match = POST_URL_PATTERN.exec(value);
  if (!match) {
    fail(
      `posts[${position}] must look exactly like ` +
        `https://x.com/<handle>/status/<id> with an id of at least 15 digits, got: ${value}`,
    );
  }

  // Real X status ids never start with 0; a leading zero means the id was
  // padded or mistyped, so reject it instead of silently accepting it.
  if (match[2].startsWith("0")) {
    fail(`posts[${position}] status id must not start with 0, got: ${match[2]}`);
  }

  return { url: value, handle: match[1], id: match[2] };
}

// Full rule set for the posts list: size, shape, uniqueness, one author.
function validatePosts(data: unknown): ParsedPost[] {
  if (typeof data !== "object" || data === null || Array.isArray(data)) {
    fail("POSTS.json must contain a JSON object");
  }

  const posts = (data as { posts?: unknown }).posts;
  if (!Array.isArray(posts)) {
    fail('POSTS.json must have a "posts" array');
  }
  if (posts.length < MIN_POSTS || posts.length > MAX_POSTS) {
    fail(
      `"posts" must contain between ${MIN_POSTS} and ${MAX_POSTS} items, got ${posts.length}`,
    );
  }

  const parsed = posts.map((value, index) => parsePostUrl(value, index));

  const seenUrls = new Set<string>();
  const seenIds = new Set<string>();
  for (const post of parsed) {
    if (seenUrls.has(post.url)) {
      fail(`duplicate post URL: ${post.url}`);
    }
    seenUrls.add(post.url);

    if (seenIds.has(post.id)) {
      fail(`duplicate post id: ${post.id}`);
    }
    seenIds.add(post.id);
  }

  // All posts must come from the same account; casing does not matter.
  const firstHandle = parsed[0].handle.toLowerCase();
  for (const post of parsed) {
    if (post.handle.toLowerCase() !== firstHandle) {
      fail(
        `all posts must share one handle, found both ` +
          `${parsed[0].handle} and ${post.handle}`,
      );
    }
  }

  if (firstHandle === BLOCKED_HANDLE) {
    fail(`posts from @${BLOCKED_HANDLE} are not allowed`);
  }

  return parsed;
}

// When the runner names an output folder, mirror POSTS.json into it.
// copyFileSync keeps the bytes exactly as they were.
function copyToOutputDir(sourceDir: string): void {
  const outputDir = process.env.MAKEFUN_OUTPUT_DIR;
  if (!outputDir) {
    return;
  }
  mkdirSync(outputDir, { recursive: true });
  copyFileSync(join(sourceDir, "POSTS.json"), join(outputDir, "POSTS.json"));
}

// Human-friendly recap: how many posts, whose they are, and the links.
function printSummary(posts: ParsedPost[]): void {
  console.log(`Posts: ${posts.length}`);
  console.log(`Handle: @${posts[0].handle}`);
  console.log("URLs:");
  for (const post of posts) {
    console.log(`- ${post.url}`);
  }
}

function main(): void {
  const sourceDir = resolveSourceDir();
  const { data } = loadPostsFile(sourceDir);
  const posts = validatePosts(data);
  copyToOutputDir(sourceDir);
  printSummary(posts);
}

main();
