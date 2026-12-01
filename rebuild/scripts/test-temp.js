// Temp folders for tests. Every folder made here is deleted when the test process exits,
// whether the tests passed or failed. Build tests copy the whole site (~300 MB) per run, so
// leaving them behind filled the disk (Dec 2026: 570 folders, 107 GB in $TMPDIR).
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const made = new Set();

function tempDir(prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  made.add(dir);
  return dir;
}

function removeAll() {
  for (const dir of made) {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      // Best effort: a folder still in use is left for the OS to clear.
    }
  }
  made.clear();
}

process.on("exit", removeAll);
// A stopped run (Ctrl-C, or the test runner killing a file on timeout) skips "exit"; clean up there too.
for (const [signal, code] of [["SIGINT", 130], ["SIGTERM", 143]]) {
  process.once(signal, () => {
    removeAll();
    process.exit(code);
  });
}

module.exports = { tempDir };
