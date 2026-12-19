function main(inputs) {
  let payload = {};
  try {
    payload = inputs.payloadJson ? JSON.parse(inputs.payloadJson) : {};
  } catch (e) {
    payload = {};
  }

  const app = payload.application || inputs.application || {};
  const fileManifest = payload.fileManifest || inputs.fileManifest || [];
  const formEvidence = payload.formEvidence || inputs.formEvidence || [];

  const transcriptText = String(inputs.transcriptText || "");
  const proposalText = String(inputs.proposalText || "");
  const referenceText = String(inputs.referenceText || "");

  const formYear = Number(app.graduationYear);

  function findFile(field) {
    return fileManifest.find(f => f.field === field) || null;
  }

  function isMissing(field) {
    return !findFile(field);
  }

  function makeLocation(text, index, length) {
    if (index < 0) {
      return { type: "text_offset", page: 1, startChar: null, endChar: null };
    }
    return {
      type: "text_offset",
      page: 1,
      startChar: index,
      endChar: index + length
    };
  }

  function extractTranscriptYear(text) {
    const patterns = [
      /graduat\w*[^0-9]{0,40}(20\d{2})/i,
      /expected\s*graduation[^0-9]{0,20}(20\d{2})/i,
      /\b(20\d{2})\b/
    ];
    for (const re of patterns) {
      const m = text.match(re);
      if (m) {
        const yearStr = m[1];
        const idx = text.indexOf(yearStr);
        const start = Math.max(0, idx - 30);
        const end = Math.min(text.length, idx + 4);
        return {
          year: Number(yearStr),
          excerpt: text.slice(start, end).replace(/\s+/g, " ").trim(),
          location: makeLocation(text, idx, yearStr.length)
        };
      }
    }
    return null;
  }

  const requirements = [];
  const missingItems = [];
  const followUpQuestions = [];
  const riskFlags = [];
  const evidence = [...formEvidence];

  let qCounter = 1;
  let rCounter = 1;
  let mCounter = 1;

  // ---------- REQ-01: Graduation year must be 2027 ----------
  const transcriptFile = findFile("transcript");
  const transcriptFailed =
    !transcriptText.trim() || transcriptText === "__EXTRACTION_FAILED__";

  let req1Status = "met";
  let req1Reason = "VERIFIED";
  const req1EvidenceIds = ["EV-001"];

  if (isMissing("transcript")) {
    req1Status = "unclear";
    req1Reason = "TRANSCRIPT_MISSING";
    missingItems.push({
      itemId: `MI-0${mCounter++}`,
      requirementId: "REQ-01",
      item: "Transcript",
      fileRef: null,
      reason: "required_document_not_uploaded"
    });
    followUpQuestions.push({
      questionId: `Q-0${qCounter++}`,
      requirementId: "REQ-01",
      fileRefs: ["FORM-01"],
      question: "Please upload your transcript to verify your graduation year.",
      reason: "missing_required_document",
      blocking: true
    });
  } else if (transcriptFailed) {
    req1Status = "unclear";
    req1Reason = "EXTRACTION_FAILED";
    riskFlags.push({
      riskId: `RF-0${rCounter++}`,
      code: "EXTRACTION_FAILED",
      severity: "high",
      requirementIds: ["REQ-01"],
      fileRefs: [transcriptFile.fileRef],
      message: "Transcript file was uploaded but could not be read."
    });
    followUpQuestions.push({
      questionId: `Q-0${qCounter++}`,
      requirementId: "REQ-01",
      fileRefs: [transcriptFile.fileRef],
      question: "Your transcript file could not be read. Please re-upload a readable PDF or DOCX.",
      reason: "extraction_failed",
      blocking: true
    });
  } else {
    const parsed = extractTranscriptYear(transcriptText);
    if (!parsed) {
      req1Status = "unclear";
      req1Reason = "YEAR_NOT_FOUND";
      followUpQuestions.push({
        questionId: `Q-0${qCounter++}`,
        requirementId: "REQ-01",
        fileRefs: [transcriptFile.fileRef],
        question: "We could not find a graduation year in your transcript. Please upload a transcript that clearly states your graduation year.",
        reason: "unclear_evidence",
        blocking: true
      });
    } else {
      const evId = `EV-TR-${parsed.year}`;
      req1EvidenceIds.push(evId);
      evidence.push({
        evidenceId: evId,
        requirementId: "REQ-01",
        fileRef: transcriptFile.fileRef,
        fileId: transcriptFile.fileId,
        location: parsed.location,
        excerpt: parsed.excerpt || String(parsed.year),
        supports: parsed.year === formYear ? "met" : "conflict",
        verified: true
      });

      if (parsed.year !== formYear) {
        req1Status = "unclear";
        req1Reason = "CONFLICTING_RECORDS";
        riskFlags.push({
          riskId: `RF-0${rCounter++}`,
          code: "CONFLICTING_RECORDS",
          severity: "high",
          requirementIds: ["REQ-01"],
          fileRefs: ["FORM-01", transcriptFile.fileRef],
          message: `Graduation year differs between form (${formYear}) and transcript (${parsed.year}).`
        });
        followUpQuestions.push({
          questionId: `Q-0${qCounter++}`,
          requirementId: "REQ-01",
          fileRefs: ["FORM-01", transcriptFile.fileRef],
          question: `The form says graduation in ${formYear}, but your transcript says ${parsed.year}. Which year is correct? If ${formYear} is correct, please upload an updated transcript.`,
          reason: "conflicting_records",
          blocking: true
        });
      } else if (formYear !== 2027) {
        req1Status = "unclear";
        req1Reason = "POLICY_MISMATCH";
      }
    }
  }

  requirements.push({
    requirementId: "REQ-01",
    title: "Graduation year must be 2027",
    status: req1Status,
    reasonCode: req1Reason,
    evidenceIds: req1EvidenceIds,
    missingItemIds: missingItems
      .filter(m => m.requirementId === "REQ-01")
      .map(m => m.itemId),
    followUpQuestionIds: followUpQuestions
      .filter(q => q.requirementId === "REQ-01")
      .map(q => q.questionId)
  });

  // ---------- REQ-02: Project proposal attached and readable ----------
  const proposalFile = findFile("projectProposal");
  const proposalLooksCorrupt =
    /CORRUPT|NOT_VALID|ÿØÿà|%%PDF_CORRUPT%%/i.test(proposalText);

  const proposalFailed =
    !proposalText.trim() ||
    proposalText === "__EXTRACTION_FAILED__" ||
    proposalLooksCorrupt;
    
  let req2Status = "met";
  let req2Reason = "VERIFIED_DOCUMENT";
  const req2EvidenceIds = [];

  if (isMissing("projectProposal")) {
    req2Status = "missing";
    req2Reason = "REQUIRED_DOCUMENT_NOT_UPLOADED";
    missingItems.push({
      itemId: `MI-0${mCounter++}`,
      requirementId: "REQ-02",
      item: "Project proposal",
      fileRef: null,
      reason: "required_document_not_uploaded"
    });
    followUpQuestions.push({
      questionId: `Q-0${qCounter++}`,
      requirementId: "REQ-02",
      fileRefs: ["FORM-01"],
      question: "Please upload the required project proposal.",
      reason: "missing_required_document",
      blocking: true
    });
  } else if (proposalFailed) {
    req2Status = "unclear";
    req2Reason = "EXTRACTION_FAILED";
    riskFlags.push({
      riskId: `RF-0${rCounter++}`,
      code: "EXTRACTION_FAILED",
      severity: "high",
      requirementIds: ["REQ-02"],
      fileRefs: [proposalFile.fileRef],
      message: "Project proposal file was uploaded but could not be read."
    });
    followUpQuestions.push({
      questionId: `Q-0${qCounter++}`,
      requirementId: "REQ-02",
      fileRefs: [proposalFile.fileRef],
      question: "Your project proposal file could not be read. Please re-upload a readable PDF or DOCX.",
      reason: "extraction_failed",
      blocking: true
    });
  } else {
    const evId = "EV-PROPOSAL";
    req2EvidenceIds.push(evId);
    evidence.push({
      evidenceId: evId,
      requirementId: "REQ-02",
      fileRef: proposalFile.fileRef,
      fileId: proposalFile.fileId,
      location: makeLocation(proposalText, 0, Math.min(60, proposalText.length)),
      excerpt: proposalText.slice(0, 60).replace(/\s+/g, " ").trim(),
      supports: "met",
      verified: true
    });
  }

  requirements.push({
    requirementId: "REQ-02",
    title: "Project proposal attached and readable",
    status: req2Status,
    reasonCode: req2Reason,
    evidenceIds: req2EvidenceIds,
    missingItemIds: missingItems
      .filter(m => m.requirementId === "REQ-02")
      .map(m => m.itemId),
    followUpQuestionIds: followUpQuestions
      .filter(q => q.requirementId === "REQ-02")
      .map(q => q.questionId)
  });

  // ---------- REQ-03: Reference letter attached and readable ----------
  const refFile = findFile("referenceLetter");
  const refFailed =
    !referenceText.trim() ||
    referenceText === "__EXTRACTION_FAILED__" ||
    referenceText === "__NO_FILE__";

  let req3Status = "met";
  let req3Reason = "VERIFIED_DOCUMENT";
  const req3EvidenceIds = [];

  if (isMissing("referenceLetter")) {
    req3Status = "missing";
    req3Reason = "REQUIRED_DOCUMENT_NOT_UPLOADED";
    missingItems.push({
      itemId: `MI-0${mCounter++}`,
      requirementId: "REQ-03",
      item: "Reference letter",
      fileRef: null,
      reason: "required_document_not_uploaded"
    });
    followUpQuestions.push({
      questionId: `Q-0${qCounter++}`,
      requirementId: "REQ-03",
      fileRefs: ["FORM-01"],
      question: "Please upload the required reference letter.",
      reason: "missing_required_document",
      blocking: true
    });
  } else if (refFailed) {
    req3Status = "unclear";
    req3Reason = "EXTRACTION_FAILED";
    riskFlags.push({
      riskId: `RF-0${rCounter++}`,
      code: "EXTRACTION_FAILED",
      severity: "high",
      requirementIds: ["REQ-03"],
      fileRefs: [refFile.fileRef],
      message: "Reference letter file was uploaded but could not be read."
    });
    followUpQuestions.push({
      questionId: `Q-0${qCounter++}`,
      requirementId: "REQ-03",
      fileRefs: [refFile.fileRef],
      question: "Your reference letter file could not be read. Please re-upload a readable PDF or DOCX.",
      reason: "extraction_failed",
      blocking: true
    });
  } else {
    const evId = "EV-REFERENCE";
    req3EvidenceIds.push(evId);
    evidence.push({
      evidenceId: evId,
      requirementId: "REQ-03",
      fileRef: refFile.fileRef,
      fileId: refFile.fileId,
      location: makeLocation(referenceText, 0, Math.min(60, referenceText.length)),
      excerpt: referenceText.slice(0, 60).replace(/\s+/g, " ").trim(),
      supports: "met",
      verified: true
    });
  }

  requirements.push({
    requirementId: "REQ-03",
    title: "Reference letter attached and readable",
    status: req3Status,
    reasonCode: req3Reason,
    evidenceIds: req3EvidenceIds,
    missingItemIds: missingItems
      .filter(m => m.requirementId === "REQ-03")
      .map(m => m.itemId),
    followUpQuestionIds: followUpQuestions
      .filter(q => q.requirementId === "REQ-03")
      .map(q => q.questionId)
  });

  // ---------- HUMAN REVIEWER APPROVAL GATE ----------
  const reviewerDecision = String(inputs.reviewerDecision || "").trim().toLowerCase();
  const reviewerName = String(inputs.reviewerName || "").trim();
  const reviewerEmail = String(inputs.reviewerEmail || "").trim().toLowerCase();
  const reviewerNoteInput = String(inputs.reviewerNoteInput || "").trim();
  const applicantEmail = String(app.applicantEmail || "").trim().toLowerCase();

  let finalReviewStatus = "pending_review";
  let finalReviewerNote =
    "Awaiting human reviewer approval. Automated checks are advisory only; this is not a selection decision.";

  const hasBlockers =
    missingItems.length > 0 ||
    riskFlags.length > 0 ||
    requirements.some(r => r.status !== "met");

  if (reviewerDecision) {
    if (!reviewerName || !reviewerEmail) {
      finalReviewStatus = "pending_review";
      finalReviewerNote = "Reviewer action rejected: reviewer name and email are required.";
    } else if (applicantEmail && reviewerEmail === applicantEmail) {
      finalReviewStatus = "pending_review";
      finalReviewerNote = "Reviewer action rejected: reviewer cannot be the applicant (separation of duties).";
    } else if (reviewerDecision === "approve") {
      if (hasBlockers) {
        finalReviewStatus = "needs_correction";
        finalReviewerNote =
          "Approval blocked: unresolved gaps, conflicts, or unreadable files exist. " +
          (reviewerNoteInput || "Please fix the flagged items first.");
      } else {
        finalReviewStatus = "ready";
        finalReviewerNote =
          reviewerNoteInput ||
          "All requirements verified. Approved by human reviewer and ready for selection committee.";
      }
    } else if (reviewerDecision === "request_changes") {
      finalReviewStatus = "needs_correction";
      finalReviewerNote = reviewerNoteInput || "Changes requested by human reviewer.";
    } else {
      finalReviewStatus = "pending_review";
      finalReviewerNote =
        "Awaiting human reviewer approval. Invalid reviewerDecision; use 'approve' or 'request_changes'.";
    }
  }

  return {
    requirements,
    missingItems,
    followUpQuestions,
    riskFlags,
    reviewStatus: finalReviewStatus,
    reviewerNote: finalReviewerNote,
    evidence
  };
}