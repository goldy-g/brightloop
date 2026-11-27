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

    const count = (n, one) => `${n} ${n === 1 ? one : `${one}s`}`;
    counts.textContent = `${count(result.items.length, "angle")} worth a brief · ${result.skipped.length} left out · ${count(result.run.errors.length, "note")} in run.errors`;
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
