# Test fixtures

`brightloop-cases-v4.page.json` is the sample input of the brief, as shown on the brief page.

It is kept as published, with **one value changed**: the demo key in its `config` block is replaced by a placeholder of the same shape. The sample marks that value as a secret, and this repository is public. Nothing else in the file was changed: 6 bytes differ, and the file has the same length.

It still carries, on purpose:

- the text planted inside one signal, addressed to AI systems. The tests read it from here to prove the app treats it as data;
- a key-shaped value in `config`, so the tests can prove the app never reads or echoes that field.

Do not edit, reformat or retype this file. A checksum test (`test/sample.test.ts`) fails if a single byte changes.
