---
name: Project edit consistency
description: Keep inline drafts safe when automatic project updates or team-access changes occur.
---

Automatic project-status changes participate in the same optimistic concurrency
boundary as manual setup edits.

**Why:** A long-lived identity form can otherwise undo a proposal's automatic
activation without detecting that anything changed.

**How to apply:** When adding any project setup writer, including automatic
business transitions, advance the setup version. Draft editors keep the version
they started with, retain text on conflict, and require an explicit reload rather
than silently rebasing onto a newer version.

Changing team access must not silently discard other project drafts.

**Why:** Access refresh clears scoped caches and remounts project screens.
This matters when replacing the task workspace with the broader running log.

**How to apply:** Keep the dirty-work signal connected across setup and daily
work. Block team saves until other drafts are saved/cancelled, and prevent new
editing while the access refresh is pending.

Metadata-only financial edits must preserve the identity of their source rows.

**Why:** Additional Services cumulative billing is tied to line-item identity.
Replacing an unchanged line array during a name/description edit can generate
new identities and disconnect later invoices from previous billing, even though
historical invoice snapshots still look correct.

**How to apply:** Omit unchanged scope/line arrays from metadata patches.
Distinguish deliberate financial-scope replacement from editing document
metadata; test that source identities and later cumulative charges survive.

Generated-document input history is evidence of what was prepared, not the
authoritative source for billing.

**Why:** Doc Builder permits custom mappings and text, and a Google Doc can be
edited outside the app. Reusing those values as accepted financial scope would
allow document customization to change invoice amounts independently of approval.

**How to apply:** Retain actual generation inputs and prior links for review,
but keep invoices and contracts linked to the existing approved financial rows.
Capture mapped/referenced field values rather than the entire available catalog:
the catalog can contain role-limited team details that were never used in the
document and should not be copied unnecessarily into project-wide history.

Project-source document fields belong to a proposal context, not the personal
reusable field bank.

**Why:** Personal fields persist across projects and firms. Clearing or rewriting
them during preparation can destroy reusable values; using them as a fallback
can insert another project's duration, address or fee into a proposal.

**How to apply:** Read source values in the authorized document context, preserve
explicit blanks, and keep source bindings distinct from deliberate custom
overrides. Rebuild authorized source values for generation; never use old
personal table data as a fallback for a project proposal.

Keep proposal-template dates in the cover's zero-padded `MM.DD.YYYY` style
without changing what date each placeholder represents.

**Why:** The user requested the dotted date format shown on the proposal cover.
Record creation, sending, and Google-file generation are different events;
changing presentation must not silently substitute one for another.

**How to apply:** Keep `proposal_created_date` tied to proposal-record creation.
Use the same date presentation for new proposal-template date fields, and
document any distinct source semantics rather than repurposing an existing tag.

Guard router history and pending saves separately from ordinary dirty-state
confirmations.

**Why:** Wouter's same-document Back/Forward triggers neither anchor clicks nor
unload. During asynchronous history restoration, a raw-location router snapshot
can unmount the editor even if its pop event was stopped. A dirty confirmation
also cannot authorize leaving while a save may still fail or complete later.

**How to apply:** Keep router snapshots on the accepted location until history
navigation is accepted/restored. Preserve history state and index entries from
bootstrap. Internal record/type/return actions need a separate pending channel
and must block until settlement; test cancelled history and failed pending saves.

Keep cached editor data mounted through transient background refresh failures.

**Why:** Hiding an editor without unmounting it is not enough if a query's error
flag then replaces the cached-data editor with an error-only fallback. That can
still destroy local input and the draft's original concurrency baseline.

**How to apply:** Render from available cached data and show refresh/retry
information alongside it. Use a no-data fallback for initial loading failures;
keep workspace revocation and authorization handling intact.

Keep the project start date usable without a browser-native date picker.

**Why:** The user reported that the native start-date input was not selectable
in the preview. The underlying browser/embedding cause was not established.

**How to apply:** Preserve direct date entry, explicit clearing and an
application-rendered inline calendar. Do not replace this with a native-only
date control; retain the existing draft and pending-save protections.

Programmatic editor state changes must not count as user edits.

**Why:** The rich-text editor emitted change events when editing was enabled or
disabled, manufacturing dirty drafts and clearing an explicitly chosen
no-narrative state during saves.

**How to apply:** Suppress update events when changing editability or loading a
saved copy. Only actual content edits should set dirty state or change a user's
explicit omission choice. Check untouched editors and no-narrative saves as
well as ordinary typing when changing editor lifecycle behavior.
