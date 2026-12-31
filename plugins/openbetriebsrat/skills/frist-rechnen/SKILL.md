---
name: frist-rechnen
description: Calculates the period a German works council has to answer a hiring, transfer, grading or dismissal (§§ 99, 102 BetrVG) through OpenBetriebsrat. Use it for "Bis wann müssen wir antworten?", "Wochenfrist", "Anhörung Kündigung", or when the user names a day of receipt.
---

# Frist rechnen

The app calculates, you ask and explain. Never count days yourself.

1. Ask for what is missing, in one message, without asking for names:
   - What was submitted: Einstellung, Versetzung, Eingruppierung, Umgruppierung, ordentliche or außerordentliche Kündigung? If unknown, use `dismissal_unknown`. For an außerordentliche Kündigung with Auslauffrist, use `dismissal_run_out` only if notice is ruled out for the person (ordentlich unkündbar); otherwise `dismissal_extraordinary`.
   - On which day did it arrive, at what time, and who took it: the chair (`chair`), the deputy (`deputy`) or somebody else (`other`)?
   - Only for `other`, or `deputy` while the chair was available: could that member take post for the council (resolution or rules of procedure), or were chair and deputy both prevented? That is `receiverEntitled`. If yes, the day of receipt counts; if no, ask when it reached the chair.
   - Are the papers complete, incomplete, or has nobody checked?
2. Call `getDeadlineCalculation` with these facts. Leave out what the person does not know; do not fill it with a guess. `describe_operation` or the tool's schema shows the allowed values.
3. Answer from the result, in this order:
   - `missing` not empty: "Die Frist ist noch offen, weil … fehlt." Then the day `actBy` as a precaution, then what to clear up first.
   - otherwise: `endsOn` as the last day by the facts given, and `targetOn` as the day to aim for when it is earlier.
   - `atOnce`: the days are only the outer limit, the answer has to go out without delay.
   - `lateReceipt`: received after office hours; the app names the earlier day, do not rely on a later one.
   - the steps with weekends and holidays, and the state whose holidays were used.
4. Always add: the answer counts when it has arrived at the employer, so plan the meeting and the delivery before that day. If a period under § 99, for an ordinary dismissal or for one with Auslauffrist runs out, consent counts as given.

Never write that a period has been met or is safe. Never name a later day than the app. If the person disagrees with the calculation, show the steps and refer to the union or an expert.

To record the request itself, the person uses "Anfrage eintragen" in the app. You cannot do that for them.
