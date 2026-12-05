---
name: Project work model
description: User's product definition for shared project phases, proposal documents, and task notes.
---

Project and proposal phases are the same thing. They are associated with fees, but fees are not their only purpose. Proposals are documents, and the customer does not want multiple entries of the same data. Almost everything saved for the project should be available to proposal templates, and the user documentation must include the required tag names.

**Why:** The user corrected a plan that separated execution phases from proposal phases and required copying them. They later explicitly requested automatic reuse in proposal content, including a phase's weeks, rather than maintaining a second manual field.

**How to apply:** Plan shared project information and phases reused by tasks and proposal preparation, not separate lists or manual copy/re-entry workflows.

Users should be able to add ad-hoc phases as well.

**Why:** The user explicitly requested ad-hoc phases.

**How to apply:** Support custom project phases without requiring predefined names, a fee, or an existing proposal; reuse the same phase for tasks and any later proposal inclusion.

Proposals should be lightweight project document records, not a separate
project-management area. Keep records of decisions, especially when Additional
Services is added.

**Why:** The user agreed to simplifying the proposal experience but explicitly
confirmed that decision records are still needed for Additional Services.

**How to apply:** Enter project phases and fees once. Prepare documents from
the project, retaining approval history, prior generated links and the accepted
financial basis. Do not interpret removing a separate proposal interface as
permission to delete the underlying records or merge additional charges into an
already-approved base offer.

Phases may or may not have a timeline, such as “5 weeks” or “8–10 weeks.”

**Why:** The user explicitly described phase timelines as optional and gave both single-duration and range examples.

**How to apply:** Support optional phase durations and ranges without requiring fixed calendar dates.

Proposal contacts need explicit first and last names plus separate office/direct
and mobile numbers, while the company's main number stays independent.

**Why:** During proposal-template review, the user approved these fields so
formal contact blocks and personalized greetings can use the same saved person.

**How to apply:** Preserve the existing full-name and phone meanings for old
records/templates. Do not guess name components or assume the company number
is an individual's office line; missing parts require explicit entry.

Contact and company records should be edited inline, not in a popup.
For contacts, do not expose a separate saved-full-name/legacy input or its
explanatory copy.

**Why:** The user rejected that input and asked for the same inline update
approach used for other records. They then requested inline company editing
as well, saying “I'm trying to get away from pop-ups.”

**How to apply:** Keep any compatibility full name internal, preserve it on
unrelated edits, and use first/last inputs for explicit name changes. Use
in-page or embedded editors for routine company/contact creation and updates;
retain necessary destructive-action and unsaved-change confirmations.

The user did not need the retired standalone project notes saved.

**Why:** The user explicitly rejected retaining the existing notes as history.

**How to apply:** Do not add a legacy-notes archive or restore retired notes. This does not prohibit new general notes in the running project log.

The desired flow is: start a project; pick the team and collaborating companies; pick phases, fees and an optional general timeline; then maintain Work in motion. The page order is Project Details → Phases → Work in motion → Documents & billing. Phases has its own collapsible section, independent of Project Details. The team has Project Admin, Project Manager and Designer roles. Each role can have one or many people.

**Why:** The user showed the customer the task-first implementation and reported that it was still clunky, with too many pop-ups; they later explicitly specified this section order and a separate Phases disclosure.

**How to apply:** Plan around this setup-to-daily-work sequence, inline interaction and a streamlined project page without tabs. Keep existing project statuses. Do not present a separate “shared project phases” section: phase reuse is inherent, not something users should have to manage.

“Work in motion” is a running project log filled in by users and potentially partially filled from known project information. It includes tasks, reminders, meetings and general notes, not only tasks with attached discussion.

**Why:** The customer liked the name but rejected the task-only interface.

**How to apply:** Preserve the name and broaden the work model. Do not force every entry to have task fields or attach general notes to a task.

Avoid redundant indicators and generic explanatory sayings throughout the app, such as setup “Ready,” log count/sort badges, or reminders that details stay editable/shared. Keep the actual project status. Use titles alone when a section's contents are self-evident. Collapsed sections can still show a compact summary of their actual contents.

**Why:** The user found these indicators confusing, said explanatory subtitles are unnecessary when contents are inherent, and explicitly said “we don't need these types of sayings anywhere.” They later explicitly liked the useful information in collapsed Project details and Work in motion headers and requested the same for Phases.

**How to apply:** Keep screens focused on actual information and actions, not slogans, redundant subtitles, readiness or display-mode labels. Summarize saved contents in collapsed sections rather than explaining what each section is for. Retain necessary validation, permission, financial, conflict and discard warnings.

Use a single place to view and edit project information, rather than separate view-only and editing modes.

**Why:** The user found the two project-detail/setup buttons awkward and chose one toggle for the existing inline fields, keeping save controls and unsaved-change warnings. They later asked for consistent expand/collapse controls across Project details, Phases and Work in motion, using the Work in motion approach.

**How to apply:** Keep the project-details interaction unified; do not reintroduce a parallel read-only overview with a second editing entry point. Use a title-adjacent chevron and summary beneath for these three sections; keep actions such as Add update separate from their disclosure control.
