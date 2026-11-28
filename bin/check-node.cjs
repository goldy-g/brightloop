// Stops with a clear message on an outdated Node.js. Written in plain old JavaScript on
// purpose, so that the check itself runs on any version instead of failing on syntax.
"use strict";

function isSupported(version) {
  var parts = version.split(".");
  var major = Number(parts[0]);
  var minor = Number(parts[1]);
  return major > 22 || (major === 22 && minor >= 18);
}

module.exports = { isSupported: isSupported };

if (!isSupported(process.versions.node)) {
  console.error("This needs Node.js 22.18 or newer. Found " + process.version + ".");
  process.exit(2);
}
