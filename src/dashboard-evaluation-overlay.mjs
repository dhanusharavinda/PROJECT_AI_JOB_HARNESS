// Keep the upstream evaluator, gates, section picker, SSE, and persistence.
// Codex's existing stdin transport can carry the source text without file tools.
export function installDashboardEvaluation(source) {
  const lineBreak = source.includes('\r\n') ? '\r\n' : '\n';
  let route = source.replaceAll('\r\n', '\n');
  const edit = (before, after) => {
    if (route.split(after).length === 2) return;
    if (route.split(before).length !== 2) throw new Error('Career Ops evaluation route changed. Check its input and CLI launch before rebuilding.');
    route = route.replace(before, () => after);
  };
  edit('import { spillOversizedPrompt } from "@/lib/oversized-prompt.mjs";',
    'import { spillOversizedPrompt } from "@/lib/oversized-prompt.mjs";\nimport { evaluationPromptWithSources, findCapturedEvaluationJd, canonicalEvaluationInput, lockDashboardEvaluation } from "@/lib/harness-evaluation-input.mjs";\nimport { evaluationLockName } from "@/lib/evaluation-lock-key.mjs";\nimport { withJdArchiveSection } from "@/lib/native-jd-archive.mjs";\nimport { canonicalJobKey } from "@/lib/core/url-key.mjs";');
  edit('const { kind = "evaluate", input, cliId: requestedCliId, brief } = body;',
    'const { kind = "evaluate", cliId: requestedCliId, brief } = body;\n  const input = kind === "evaluate" ? canonicalEvaluationInput(body.input, canonicalJobKey) : body.input;');
  edit('import { capabilitiesFor } from "@/lib/worker-capabilities.mjs";', 'import { capabilitiesFor, CAPS } from "@/lib/worker-capabilities.mjs";');
  edit('const capabilities = capabilitiesFor(kind);', 'let capabilities = capabilitiesFor(kind);');
  edit('const closedEvidence = prefetch?.closedEvidence ?? null;', [
    'const closedEvidence = prefetch?.closedEvidence ?? null;',
    '    if (cliId === "codex" && evaluation?.ok && !evaluation.full && evaluation.sections && !evaluation.sections.includes("research") && (verifiedJd || closedEvidence)) {',
    '      capabilities = CAPS.localReadOnly;',
    '    }',
  ].join('\n'));
  edit('const prefetchedJd = prefetch?.text ?? null;', [
    'const capturedJd = kind === "evaluate" && !prefetch?.text && !prefetch?.closedEvidence',
    '      ? findCapturedEvaluationJd(input, process.env.CAREER_OPS_HARNESS_STATE_DIR, canonicalJobKey) : null;',
    '    const prefetchedJd = prefetch?.text ?? capturedJd;',
    '    verifiedJd = prefetchedJd;',
  ].join('\n'));
  edit('let instructionFile:', 'let verifiedJd: string | null = null;\n  let instructionFile:');
  edit('const writeToken = kind === "evaluate" || kind === "pdf" ? acquireTrackerWrite() : null;', [
    'const evaluationGuard = kind === "evaluate" && canonicalJobKey(input) ? await lockDashboardEvaluation(userData, codeRoot, evaluationLockName(input)) : null;',
    '  if (evaluationGuard?.busy) return Response.json({ error: "This job is already being evaluated. Its report will appear in Pipeline when ready." }, { status: 409 });',
    '  const writeToken = kind === "evaluate" || kind === "pdf" ? acquireTrackerWrite() : null;',
  ].join('\n'));
  const release = 'if (writeToken !== null) releaseTrackerWrite(writeToken);';
  const protectedRelease = 'evaluationGuard?.release(); ' + release;
  if (!route.includes(protectedRelease)) {
    if (route.split(release).length !== 5) throw new Error('Review evaluator release paths before rebuilding Career Ops.');
    route = route.replaceAll(release, protectedRelease);
  }
  edit('if (evaluationInstructions) {\n      instructionFile', 'if (evaluationInstructions && cliId !== "codex") {\n      instructionFile');
  edit('evaluationInstructions: instructionFile?.reference,', 'evaluationInstructions: cliId === "codex" ? evaluationInstructions : instructionFile?.reference,');
  edit('spill = spillOversizedPrompt({\n      prompt,', [
    'spill = cliId === "codex" && kind === "evaluate"',
    '      ? { spilled: false, args: buildArgs(evaluationPromptWithSources({ prompt, userData, codeRoot,',
    '          profilePath: getProfilePath(userData), lang, focused: Boolean(evaluationInstructions), captured: Boolean(capturedJd), archive: Boolean(verifiedJd) })) }',
    '      : spillOversizedPrompt({\n      prompt,',
  ].join('\n'));
  edit('            markdown,\n            url: input,', '            markdown: withJdArchiveSection(markdown, verifiedJd),\n            url: input,');
  return route.replaceAll('\n', lineBreak);
}
