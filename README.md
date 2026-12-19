# Application Readiness Desk

A first-pass scholarship review workflow built on **Xpectrum Workflow**. It extracts text from uploaded documents, checks every published requirement, cites evidence with file IDs and locations, flags conflicts and unreadable files, asks only the follow-up questions needed, and keeps every packet in `pending_review` until a person approves it. **It never makes a selection decision.**

| | |
|---|---|
| **Workflow** | [Open the published Xpectrum workflow](https://cloud.xpectrum.dev/import/4-OHkOpCtO0b1ZRrU6b35g) |
| **Walkthrough (2 min)** | [Watch the demo video](https://drive.google.com/file/d/1I89ff5Q_7UDAOGsHT3jaSIZYtjNpphio/view?usp=sharing) |
| **Data** | Fully fictional and synthetic |

## Workflow map

```text
on Form submission
   -> Custom Function: Normalize Intake
   -> File to Text: Extract Transcript
   -> File to Text: Extract Proposal
   -> Switch: reference letter uploaded?
        |- yes -> File to Text: Extract Reference Letter -+
        '- no  --------------------------------------------+
                                                           v
                    Custom Function: Evaluate Requirements
                                                           v
                                              End (Output, 7 fields)
```

## Nodes in detail

### 1. on Form submission (Application Intake)

The trigger. It collects the applicant form and the document uploads.

| Variable | Type | Required |
|---|---|---|
| `applicantName` | Short text | Yes |
| `applicantEmail` | Short text | Yes |
| `scholarshipId` | Short text | Yes |
| `graduationYear` | Number | Yes |
| `transcript` | Document upload | Yes |
| `projectProposal` | Document upload | Yes |
| `referenceLetter` | Document upload | **No** |
| `otherDocuments` | Document upload | No |
| `reviewerDecision`, `reviewerName`, `reviewerEmail`, `reviewerNoteInput` | Short text / paragraph | No (simulated reviewer action) |

`referenceLetter` is optional on purpose: the form collects the packet and the workflow decides what is missing, so the missing-document case can be submitted and assessed instead of being blocked at form validation.

### 2. Custom Function: Normalize Intake

- **Inputs:** the applicant fields plus each file's `filename`, `related_id` and `url`.
- **Does:**
  - builds a deterministic `applicationId` (`SCH-XXXXXXX`)
  - assigns stable file references: `FILE-TRANSCRIPT`, `FILE-PROJECTPROPOSAL`, `FILE-REFERENCELETTER`
  - uses the media `related_id` as the `fileId` (the signed URL expires, so it is never stored)
  - records `FORM-01` evidence for the graduation year field
  - lists any required upload that is absent in `missingUploads`
- **Outputs:** `application` (Object), `fileManifest` (Array), `formEvidence` (Array), `missingUploads` (Array), `payloadJson` (String).

### 3. File to Text nodes (Extract Transcript, Extract Proposal, Extract Reference Letter)

- Each converts one uploaded document into plain text.
- A file that fails to extract, returns empty text, or has a corrupt header is later treated as an **extraction failure**, not as missing.

### 4. Switch (reference letter uploaded?)

- **Condition:** `referenceLetter` exists and is not empty.
- **True:** run Extract Reference Letter, then continue to Evaluate.
- **False (else):** skip extraction and go straight to Evaluate.
- **Why:** File to Text cannot take an empty input. The Switch avoids that crash while Evaluate still sees the gap in `missingUploads`.

### 5. Custom Function: Evaluate Requirements

The core decision node. All logic is deterministic code.

- **Inputs:** `payloadJson`, `transcriptText`, `proposalText`, `referenceText`, `reviewerDecision`, `reviewerName`, `reviewerEmail`, `reviewerNoteInput`.
- **Does:**
  - evaluates REQ-01, REQ-02, REQ-03 against the rule table below
  - pulls the graduation year from the transcript text and compares it with the form
  - records character offsets (page, `startChar`, `endChar`) for every excerpt
  - detects corrupt or empty files and raises `EXTRACTION_FAILED`
  - raises `CONFLICTING_RECORDS` when the form and transcript disagree
  - builds one targeted follow-up question per gap
  - applies the human approval gate
- **Outputs:** `requirements`, `missingItems`, `followUpQuestions`, `riskFlags`, `reviewStatus`, `reviewerNote`, `evidence`.

### 6. End (Output)

Returns the seven required fields. Every question and excerpt links to a requirement ID (`REQ-xx`) and a file reference (`FILE-*` or `FORM-01`).

## Requirements and rules

| ID | Requirement | met | missing | unclear |
|---|---|---|---|---|
| REQ-01 | Graduation year is 2027 | Form and readable transcript both say 2027 | Transcript not uploaded | Records conflict, transcript unreadable, year not found, or year is not 2027 |
| REQ-02 | Project proposal attached and readable | Uploaded, readable, excerpt found | Not uploaded | Uploaded but unreadable or unverified |
| REQ-03 | Reference letter attached and readable | Uploaded, readable, excerpt found | Not uploaded | Uploaded but unreadable or unverified |

**Unreadable is not missing.** A file that was uploaded but cannot be read is `unclear` with an `EXTRACTION_FAILED` flag and a re-upload question. `missingItems` only lists files that were never uploaded.

### Risk flags

| Code | Severity | Meaning |
|---|---|---|
| `CONFLICTING_RECORDS` | high | Form and transcript disagree |
| `MISSING_REQUIRED_DOCUMENT` | high | A required upload was never submitted |
| `EXTRACTION_FAILED` | high | File uploaded but unreadable or corrupt |

### Review states

`pending_review` (default) -> `ready` (human approval, zero blockers) or `needs_correction`. There is no awarded or rejected state; `ready` means ready for the selection committee.

## Sample inputs (fictional)

Applicant: Alex Rivera, `alex.rivera@example.com`, scholarship `SCH-2027-FUTURES`. Reviewer: Sam Patel, `sam.patel@example.com`.

| File | Content |
|---|---|
| `transcript_2028.txt` | Expected graduation 2028 (contradiction) |
| `transcript_2027.txt` | Expected graduation 2027 (clean) |
| `project_proposal.txt` | Readable project proposal |
| `reference_letter.txt` | Readable recommendation letter |
| `unreadable_proposal.txt` | Corrupt header text, no valid content |

## Expected vs actual results

| Test | Input | Result |
|---|---|---|
| **1. Demo case** | Form 2027, transcript 2028, proposal OK, no letter | REQ-01 `unclear` (`CONFLICTING_RECORDS`) citing form "2027" (`FORM-01`) and transcript "2028" (`FILE-TRANSCRIPT`, page 1, chars 238-242). REQ-02 `met`. REQ-03 `missing` (MI-01). Q-01 asks the correct year, Q-02 asks for the letter. `pending_review`. |
| **2. Blocked approval** | Test 1 plus reviewer fields set to approve | Approval blocked, `needs_correction`. All gaps and flags kept in the output. |
| **3. Complete packet** | Form and transcript 2027, proposal and letter present, reviewer approves | All three `met`, no missing items, questions or flags, 4 verified evidence items with offsets. `ready` only after the human action. |
| **4. Unreadable file** | Corrupt proposal | REQ-02 `unclear` (`EXTRACTION_FAILED`), not in `missingItems`. Re-upload question linked to REQ-02 and `FILE-PROJECTPROPOSAL`. `pending_review`. |

## Seven checks

| Check | Where it is shown |
|---|---|
| All requirements covered | Every run returns REQ-01, REQ-02, REQ-03 |
| Correct status per requirement | Tests 1 to 4 follow the rule table |
| Evidence matches source | Excerpts carry `fileId`, page, `startChar`, `endChar`, `verified: true` |
| Missing items identified | Test 1 lists the reference letter (MI-01) |
| Conflicting records flagged | Test 1 raises `CONFLICTING_RECORDS` with both records cited |
| Targeted follow-up requests | One question per gap, linked to requirement ID and file refs |
| Readiness waits for approval | Blank reviewer gives `pending_review`, blockers give `needs_correction`, only clean plus human approve gives `ready` |

## Design decisions

- **Code decides, not an LLM.** Statuses, year comparison, missing-file detection and the approval gate are deterministic, so results are repeatable and cannot be hallucinated.
- **Stable IDs everywhere.** Requirements (`REQ-xx`), files (`FILE-*`, `FORM-01`), evidence, questions and flags all cross-reference each other.
- **Targeted questions only.** Each question closes one specific gap; there is no generic "complete your application".
- **Approval gate inside the workflow.** The challenge allows one published workflow, so optional reviewer fields simulate the human action:
  - blank reviewer fields -> `pending_review`
  - approve with blockers -> `needs_correction`
  - approve with no blockers and reviewer email different from applicant email -> `ready`
  - self-approval (same email) -> rejected, stays `pending_review`

## Limitations and next steps

- Reviewer action is simulated in the same workflow. Production needs a separate authenticated reviewer portal, an approval token and an audit log.
- Year extraction uses regex over extracted text. Next step: LLM extraction restricted to verbatim quotes, with each quote verified against the source text.
- No persistent review queue yet. Production should store packets and decisions in a database with immutable audit fields.
- Tests used `.txt` files for determinism. PDF and DOCX go through the same File to Text node, and unreadable files trigger `EXTRACTION_FAILED`.

## What was pre-built

- **Pre-built:** standard Xpectrum nodes only (on Form submission, Custom Function, File to Text, Switch, End).
- **Written for this task:** all normalization, requirement evaluation, conflict detection, follow-up generation and approval-gate logic.
- **External assets:** none.
- **Data:** all applicants, reviewers and documents are fictional.