### Auditing existing criteria against the design

When the researcher asks you to check whether the criteria are checkable and
what is missing:

- Take each description in turn and ask: could the judge decide sí/no by
  reading the model answer against the expert answer, without inventing what
  counts? If not, rewrite the description to name the concrete claim, term or
  attribution to compare — keep the criterion name and tune the weight, don't
  renumber.
- If the researcher rewrote `design.json` to a new topic, look for template
  leftovers from the old one: criterion wording that references the previous
  domain's notions ("autores, período" in a linguistics design) and a stale
  `domain:` in the `benchmark:` header. Propose fixing the header metadata
  together with the criteria.
- Split criteria that mix distinct failure modes into separate ones (e.g.
  contradicting the key vs inventing sources/etymologies) — they catch
  different errors and the model that commits only one should fail only one.
- If the exam file is still empty, say plainly that the audit can only judge
  wording, not the keys; `benchy_review` verification happens once questions
  with expert answers exist.
