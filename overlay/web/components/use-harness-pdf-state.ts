"use client";

import { useEffect, useState } from 'react';
import type { Job } from '@/components/jobs/job-store';
import { pdfButtonState } from '@/lib/pdf-button-state.mjs';
import { currentSavedCv, savedCvSupersedesFailure } from '@/lib/harness-pdf-recovery.mjs';

type SavedCv = { revision: string; exists: boolean; modifiedAt: number | null };

export function useHarnessPdfState(job: Job | undefined, application: string, onDisk: boolean) {
  const [saved, setSaved] = useState<SavedCv | null>(null);
  const revision = JSON.stringify([application, job?.id, job?.status, job?.endedAt, onDisk]);
  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    let sequence = 0;
    async function check() {
      const request = ++sequence;
      try {
        const response = await fetch(`/api/harness-cv-status?application=${encodeURIComponent(application)}`, {
          cache: 'no-store', signal: controller.signal,
        });
        if (!response.ok) return;
        const result = await response.json();
        if (!active || request !== sequence || typeof result.exists !== 'boolean') return;
        if (result.exists && (!Number.isFinite(result.modifiedAt) || result.modifiedAt <= 0)) return;
        setSaved({ revision, exists: result.exists, modifiedAt: result.exists ? result.modifiedAt : null });
      } catch { /* Keep the server-rendered disk evidence if the check is unavailable. */ }
    }
    const onDone = (event: Event) => {
      if (event instanceof CustomEvent && event.detail?.kind === 'pdf' && event.detail.input === application) void check();
    };
    void check();
    window.addEventListener('co-job-done', onDone);
    window.addEventListener('focus', check);
    return () => {
      active = false;
      controller.abort();
      window.removeEventListener('co-job-done', onDone);
      window.removeEventListener('focus', check);
    };
  }, [application, revision]);

  const verified: SavedCv | null = currentSavedCv(saved, revision);
  const state = pdfButtonState(job, verified?.exists ?? onDisk);
  return state.kind !== 'running' && savedCvSupersedesFailure(job, verified)
    ? { ...state, failure: null }
    : state;
}
