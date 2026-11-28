// Starts the command-line run. Written in plain old JavaScript on purpose, so that an
// outdated Node.js prints a clear message instead of a syntax error.
"use strict";

var parts = process.versions.node.split(".");
var major = Number(parts[0]);
var minor = Number(parts[1]);
if (major < 22 || (major === 22 && minor < 18)) {
  console.error("This needs Node.js 22.18 or newer. Found " + process.version + ".");
  process.exit(2);
}

var path = require("node:path");
var url = require("node:url");
var entry = url.pathToFileURL(path.join(__dirname, "..", "src", "cli.ts")).href;

import(entry).then(
  (cli) => {
    return Promise.resolve(cli.main(process.argv.slice(2))).then(
      function (code) {
        process.exitCode = code;
      },
      function (error) {
        // Only the kind of error is printed: its message can quote the input or a request.
        console.error("The run stopped (" + ((error && error.name) || "error") + ").");
        process.exitCode = 2;
      },
    );
  },
  (error) => {
    if (error && error.code === "ERR_MODULE_NOT_FOUND") {
      console.error("A dependency is missing. Run `npm ci` in the repository folder first.");
    } else {
      console.error("The run could not start (" + ((error && error.name) || "error") + ").");
    }
    process.exitCode = 2;
  },
);
