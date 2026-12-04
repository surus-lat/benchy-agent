### Validate the judge, not just the keys

A review that agrees with the expert answer is one data point: the judge can
agree for the wrong reason. Before trusting a rubric across a whole exam:

1. Take an answer that passed and make controlled variants of it: a paraphrase
   that changes no meaning, the same answer with the support for one claim
   removed, one with a factual error inserted, one padded with length that adds
   nothing. Run them against the same rubric. Only the criterion whose evidence
   you changed should move: if padding lifts the score, or the factual error
   passes, the criterion is worded wrong — fix the criterion, not the answer.
2. Label every disagreement before fixing it: **question wording**, **answer
   key**, **rubric**, or **grader application**. Each has a different repair;
   arguing the score without the label just moves the same problem somewhere
   else.
3. Two readers scoring the same pilot answers is the test that a criterion is
   specific enough. If they point at different evidence in the same text, the
   description does not name the concrete claim, term or attribution yet —
   rewrite it until both can point at the same thing.
4. The rubric wording and the judge model travel with the review (the app only
   counts a review made for the exact rubric it holds). After a material change
   to either, review again before comparing anything with what came before.

**Release gate.** Decide what result would sustain the conclusion — `decision`
in `design.json` — before looking at any run. If the pilot cannot tell the
capability apart from a shortcut the design names, or if graders disagree on
the decisions that matter, revise the items or narrow the claim: adding more of
the same items solves neither. Say which of the two you did.

**Pilot first, with more than one system.** A small run across two different
systems is what shows whether the items separate anything: items every system
passes and items every system fails separate nothing — keep one only when its
role is clear (a baseline check, a known failure mode you want visible). Report
the slices `coverage` declares, not just the average: a failure mode that only
shows up in one slice is still the benchmark's finding, and a score nobody can
break down is a score nobody can interpret.
