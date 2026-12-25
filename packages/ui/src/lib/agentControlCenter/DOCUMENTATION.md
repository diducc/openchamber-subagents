# Agent Center data

## Ownership

This module scopes the hierarchy and derives the execution timeline and file impact. OpenCode and the existing sync stores own session records, usage, transcripts, and live status. The panel loads regular transcript windows using the shared message loader.

## Invariants

- Current session follows recorded parent IDs and explicit OpenChamber operator or workflow links, within the same directory. Labels, workspace membership, historical status and Git commits cannot establish a relationship. A missing ancestor stops traversal.
- Done and Errors in Current session exclude outcomes preceding the latest loaded root prompt or the recorded start when that prompt is unavailable. A missing outcome, an interrupted turn and usage alone do not mark a worker Done. Workspace shows the last known state in that folder.
- A file change comes from a completed edit, patch or write call. Attribution uses the assistant's agent and the session and tool-call IDs. Prompt association follows the transcript's admitted user prompts and stops at idle boundaries. A missing prompt remains unknown. File paths are resolved inside the session directory.
- The timeline describes loaded activity and current pending permissions and forms. Resolved requests have no historical row unless the transcript supplies one. Unknown times and missing metrics remain unavailable.
- Analytics uses OpenCode's session totals for tokens and cost. Tool and file counts describe loaded history and may be partial. Task state comes from live status, recorded outcomes and echoed pending prompts.

## Decisions

### Why file evidence comes from tool results

OpenCode 2.5.1 records per-file patch metadata for `edit` and `patch`. `write` reports creation or overwrite without recording a before/after diff. Shell and unstructured tool calls may change files without any reliable per-file evidence. The turn diff and working-tree diff can include changes from a concurrent agent or the user, so neither substitutes for a tool's missing patch.

### Why shared files and matching lines are separate signals

A shared file has multiple recorded writers. Matching lines require two consecutive, time-ordered recorded patches and a line whose text and position match across the first patch's additions and the next patch's removals. Neither signal proves a conflict. Diff coordinates for unrelated versions cannot be compared safely.

### Why history loads in batches

Opening the panel reads a bounded batch of session transcripts. Show more loads the next batch; selecting an agent in the execution timeline can load that agent immediately. Workspace mode can have many independent sessions, so it does not start a transcript request for every session when the panel opens. No separate polling or patch persistence is needed.
