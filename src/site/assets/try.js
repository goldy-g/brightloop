// Runs a chosen cases file through the engine, in the browser, and offers the result as a
// file. The file is never sent anywhere: this script makes no request.
(() => {
  const MAX_BYTES = 20 * 1024 * 1024;
  const input = document.getElementById("cases");
  const outcome = document.getElementById("outcome");
  const counts = document.getElementById("counts");
  const download = document.getElementById("download");
  const errors = document.getElementById("errors");
  const problem = document.getElementById("problem");
  if (!input || !outcome || !counts || !download || !errors || !problem) return;
  let lastUrl = null;

  const fail = (message) => {
    outcome.hidden = true;
    problem.textContent = message;
    problem.hidden = false;
  };

  input.addEventListener("change", async () => {
    problem.hidden = true;
    const file = input.files?.[0];
    if (!file) return;
    if (file.size > MAX_BYTES) return fail("The file is larger than 20 MB. Nothing was read.");
    if (typeof globalThis.BrightloopEngine?.run !== "function") {
      return fail("The engine did not load in this browser. Use the command line: it gives the same result.");
    }
    let resultText;
    try {
      // The engine never throws: a file it cannot read gives a result that says so.
      resultText = globalThis.BrightloopEngine.run(await file.text());
    } catch {
      return fail(
        "The file could not be read by this browser. Use the command line: it gives the same result.",
      );
    }
    const result = JSON.parse(resultText);

    // The same line the command prints.
    counts.textContent = `${result.items.length} item(s), ${result.skipped.length} skipped, ${result.run.errors.length} line(s) in run.errors.`;
    errors.replaceChildren(
      ...result.run.errors.map((line) => {
        const li = document.createElement("li");
        li.textContent = line; // text only: nothing from the file becomes markup
        return li;
      }),
    );
    if (lastUrl) URL.revokeObjectURL(lastUrl);
    lastUrl = URL.createObjectURL(new Blob([resultText], { type: "application/json" }));
    download.href = lastUrl;
    outcome.hidden = false;
  });
})();
