function main(inputs) {
  function hash(str) {
    let h = 0;
    for (let i = 0; i < str.length; i++) {
      h = ((h << 5) - h + str.charCodeAt(i)) | 0;
    }
    return Math.abs(h).toString(36).toUpperCase().padStart(7, "0").slice(0, 7);
  }

  function clean(value) {
    if (value === null || value === undefined) return "";
    const s = Array.isArray(value) ? value.join(", ") : String(value);
    const t = s.trim();
    const lower = t.toLowerCase();
    if (t === "" || lower === "null" || lower === "undefined") return "";
    return t;
  }

  const applicantEmail = clean(inputs.applicantEmail);
  const scholarshipId = clean(inputs.scholarshipId);

  const application = {
    applicationId: `SCH-${hash([applicantEmail, scholarshipId].join("|"))}`,
    applicantName: clean(inputs.applicantName),
    applicantEmail: applicantEmail,
    scholarshipId: scholarshipId,
    graduationYear: Number(inputs.graduationYear)
  };

  const specs = [
    {
      field: "transcript",
      requirementId: "REQ-01",
      fileName: clean(inputs.transcriptName),
      fileUrl: clean(inputs.transcriptUrl)
    },
    {
      field: "projectProposal",
      requirementId: "REQ-02",
      fileName: clean(inputs.projectProposalName),
      fileUrl: clean(inputs.projectProposalUrl)
    },
    {
      field: "referenceLetter",
      requirementId: "REQ-03",
      fileName: clean(inputs.referenceLetterName),
      fileUrl: clean(inputs.referenceLetterUrl)
    }
  ];

  const fileManifest = [];
  const missingUploads = [];

  for (const spec of specs) {
    if (!spec.fileName && !spec.fileUrl) {
      missingUploads.push({
        field: spec.field,
        requirementId: spec.requirementId
      });
      continue;
    }

    const rawId = spec.fileUrl || spec.fileName || spec.field;
    const fileId = rawId.length > 64 ? `file_${hash(rawId)}` : rawId;

    fileManifest.push({
      fileRef: `FILE-${spec.field.toUpperCase()}`,
      fileId: fileId,
      field: spec.field,
      requirementId: spec.requirementId,
      fileName: spec.fileName || spec.field,
      fileUrl: spec.fileUrl
    });
  }

  const formEvidence = [
    {
      evidenceId: "EV-001",
      requirementId: "REQ-01",
      fileRef: "FORM-01",
      fileId: "form_submission",
      location: { type: "form_field", field: "graduationYear" },
      excerpt: String(inputs.graduationYear),
      supports: "candidate",
      verified: true
    }
  ];

  const payload = {
    application,
    fileManifest,
    formEvidence,
    missingUploads
  };

  return {
    application,
    fileManifest,
    formEvidence,
    missingUploads,
    payloadJson: JSON.stringify(payload)
  };
}