// Says how old the result on the page is, and shows the "out of date" notice when a live
// result is older than a run should have replaced it. Only the reader's own clock can tell.
// Also turns on the Copy buttons, which stay hidden when scripts are off.
(() => {
  const root = document.documentElement;
  const collectedAt = Date.parse(root.dataset.collectedAt || "");
  if (Number.isNaN(collectedAt)) return;

  const hours = (Date.now() - collectedAt) / 3_600_000;
  if (hours < 0) return; // the reader's clock is behind the run's: say nothing
  const count = (n, one) => (n === 1 ? `1 ${one}` : `${n} ${one}s`);
  const age =
    hours < 48 ? count(Math.max(1, Math.round(hours)), "hour") : count(Math.floor(hours / 24), "day");

  const ageNote = document.getElementById("age");
  if (ageNote) ageNote.textContent = ` · ${age} ago`;

  // A replay shows old data on purpose and says so itself. Only a live result can go out of date.
  const staleAfter = Number(root.dataset.staleAfterHours || "26");
  const stale = document.getElementById("stale");
  const staleAge = document.getElementById("stale-age");
  if (root.dataset.mode === "live" && hours >= staleAfter && stale && staleAge) {
    staleAge.textContent = age;
    stale.hidden = false;
  }
})();

(() => {
  for (const button of document.querySelectorAll("button[data-copy]")) {
    const source = document.getElementById(button.dataset.copy);
    if (!source) continue;
    const label = button.textContent;
    const say = (words) => {
      button.textContent = words;
      setTimeout(() => {
        button.textContent = label;
      }, 2500);
    };
    // If the clipboard is not allowed, show and select the text so that it can be copied by hand.
    const select = () => {
      const fold = source.closest("details");
      if (fold) fold.open = true;
      window.getSelection()?.selectAllChildren(source);
      say("Selected: press Ctrl+C or ⌘C");
    };
    button.hidden = false;
    button.addEventListener("click", () => {
      if (!navigator.clipboard) return select();
      navigator.clipboard.writeText(source.textContent).then(() => say("Copied"), select);
    });
  }
})();
